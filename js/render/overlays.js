import * as THREE from 'three';
import { DIRS, R, dirVec, hexDist, hexToWorld, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, canAct, facingLocked } from '../core/state.js';
import { H, hexes, testKind, topY } from '../core/world.js';
import { computeReach, facingTurnCost, planRouteCut, plannedFinalFacing, routeFacingOptions, routeTotalCost } from '../rules/movement.js';
import { REACH_DIM, REACH_FILL, REACH_JUMP, REACH_RUN, REACH_WALK, RISK_STRIPE } from '../data/rules.js';
import { riskChance } from '../rules/falls.js';
import { remaining, turnSteps } from '../core/state.js';
import { computeRouteRisk } from '../rules/falls.js';
import { updateHud } from '../ui/hud.js';
import { textSprite } from './labels.js';

const COL = { walk: REACH_WALK, run: REACH_RUN, jump: REACH_JUMP, preview: 0xfff27a, hover: 0xffffff, wp: 0x7dff9a };

function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 7;
  for (let i = -64; i < 128; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.2, 2.2);
  return tex;
}
let STRIPES = null;

function ensureFx() {
  if (!STRIPES) STRIPES = stripeTexture();
  if (!rt.reachOutline) {
    rt.reachOutline = new THREE.Group();
    rt.scene.add(rt.reachOutline);
  }
  if (!rt.pulseRing) {
    rt.pulseRing = new THREE.Mesh(
      new THREE.TorusGeometry(R * 0.78, 0.07, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    rt.pulseRing.rotation.x = Math.PI / 2;
    rt.pulseRing.rotation.z = Math.PI / 6;
    rt.pulseRing.visible = false;
    rt.scene.add(rt.pulseRing);
  }
}

function hexIsRisky(h) {
  if (testKind(h)) return true;
  if (S.mode === 'walk') return false;
  const here = H(S.pos.q, S.pos.r);
  return riskChance(here, h, S.mode, S.heat) > 0 && rt.reach.has(key(h.q, h.r));
}

function rebuildOutline() {
  ensureFx();
  while (rt.reachOutline.children.length) {
    const c = rt.reachOutline.children.pop();
    c.geometry?.dispose?.();
    rt.reachOutline.remove(c);
  }
  if (!rt.reach.size || S.busy) { rt.reachOutline.visible = false; return; }
  rt.reachOutline.visible = true;
  const modeCol = S.mode === 'jump' ? REACH_JUMP : S.mode === 'run' ? REACH_RUN : REACH_WALK;
  const glowMat = new THREE.MeshBasicMaterial({ color: modeCol, transparent: true, opacity: 0.28, depthWrite: false });
  const lineMat = new THREE.MeshBasicMaterial({ color: modeCol, transparent: true, opacity: 0.95, depthWrite: false });
  for (const h of hexes.values()) {
    const k = key(h.q, h.r);
    if (!rt.reach.has(k)) continue;
    const c = hexToWorld(h.q, h.r);
    for (let d = 0; d < 6; d++) {
      const nq = h.q + [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]][d][0];
      const nr = h.r + [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]][d][1];
      if (rt.reach.has(key(nq, nr))) continue;
      const n = hexToWorld(nq, nr);
      const mx = (c.x + n.x) / 2, mz = (c.z + n.z) / 2;
      const y = topY(h) + 0.08;
      const ang = Math.atan2(n.x - c.x, n.z - c.z) + Math.PI / 2;
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, R * 0.98), glowMat);
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, R * 0.92), lineMat);
      glow.position.set(mx, y, mz); glow.rotation.y = ang;
      line.position.set(mx, y + 0.01, mz); line.rotation.y = ang;
      rt.reachOutline.add(glow, line);
    }
  }
}

export function updateReachPulse(t) {
  if (!rt.pulseRing) return;
  const h = S.preview || S.hover;
  if (!h || S.busy) { rt.pulseRing.visible = false; return; }
  const p = hexToWorld(h.q, h.r);
  rt.pulseRing.visible = true;
  rt.pulseRing.position.set(p.x, topY(h) + 0.16, p.z);
  const u = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.2));
  rt.pulseRing.material.opacity = u;
  rt.pulseRing.material.color.setHex(S.preview === h ? 0xfff27a : 0xffffff);
}

export function refreshOverlays() {
  computeReach();
  const route = (S.preview || S.waypoints.length) ? planRouteCut(S.preview) : null;
  computeRouteRisk(route);
  const routeKeys = new Set();
  if (route && route.entries) for (const en of route.entries) { routeKeys.add(key(en.to.q, en.to.r)); routeKeys.add(key(en.from.q, en.from.r)); }
  ensureFx();
  const reachOn = rt.reach.size > 0 && !S.busy;
  for (const h of hexes.values()) {
    const k = key(h.q, h.r);
    const v = rt.hexViews.get(k);
    const rc = rt.reach.get(k);
    let color = null, op = 0;
    if (rc) { color = COL[rc.kind] ?? COL[S.mode]; op = REACH_FILL; }
    if (S.waypoints.includes(h)) { color = COL.wp; op = 0.36; }
    if (S.preview === h) { color = COL.preview; op = 0.42; }
    else if (routeKeys.has(k) && S.preview) { op = Math.max(op, 0.28); }
    const risky = hexIsRisky(h) || (rt.routeRisk.has(k) && S.preview);
    if (!v.stripes) {
      v.stripes = new THREE.Mesh(v.overlay.geometry, new THREE.MeshBasicMaterial({ map: STRIPES, color: RISK_STRIPE, transparent: true, opacity: 0.55, depthWrite: false }));
      v.stripes.position.copy(v.overlay.position);
      v.stripes.position.y += 0.03;
      rt.scene.add(v.stripes);
    }
    v.stripes.visible = !!risky && !S.busy;
    v.overlay.visible = op > 0 && !S.busy;
    if (color !== null) { v.overlay.material.color.setHex(color); v.overlay.material.opacity = op; }
    else v.overlay.material.opacity = 0;
    const top = v.mesh.material[1];
    if (v.baseTop == null) v.baseTop = top.color.getHex();
    const dim = reachOn && !rc && !(h.q === S.pos.q && h.r === S.pos.r);
    top.color.setHex(v.baseTop);
    if (dim) top.color.multiplyScalar(REACH_DIM);
  }
  rebuildOutline();
  buildRouteVisual(route);
  updateArrows();
  updateHud(route);
}

function clearGroup(g) { while (g.children.length) { const c = g.children.pop(); c.geometry?.dispose?.(); g.remove(c); } }

function buildRouteVisual(route) {
  clearGroup(rt.routeGroup);
  if (!route) return;
  if (!S.preview && !S.waypoints.length) return;
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
  const jumpMat = new THREE.MeshBasicMaterial({ color: 0xd9a6ff });
  const dotGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10);
  for (const seg of route.segments) {
    if (seg.jump) {
      const a = seg.hexes[0], b = seg.hexes[1];
      const pa = hexToWorld(a.q, a.r).setY(topY(a) + 0.3), pb = hexToWorld(b.q, b.r).setY(topY(b) + 0.3);
      const apex = Math.max(pa.y, pb.y) + 2.2 + hexDist(a, b) * 0.6;
      const pts = [];
      for (let i = 0; i <= 24; i++) { const t = i / 24; const p = pa.clone().lerp(pb, t); p.y += Math.sin(Math.PI * t) * (apex - Math.max(pa.y, pb.y)); pts.push(p); }
      for (let i = 0; i < pts.length; i += 2) { const d = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), jumpMat); d.position.copy(pts[i]); rt.routeGroup.add(d); }
    } else {
      const pts = seg.hexes.map(h => hexToWorld(h.q, h.r).setY(topY(h) + 0.16));
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const len = a.distanceTo(b);
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, len), lineMat);
        m.position.copy(a).lerp(b, 0.5); m.lookAt(b);
        rt.routeGroup.add(m);
        const dot = new THREE.Mesh(dotGeo, lineMat); dot.position.copy(b).setY(b.y + 0.02); rt.routeGroup.add(dot);
      }
    }
  }
  // waypoint rings
  for (const w of S.waypoints) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.08, 6, 20), new THREE.MeshBasicMaterial({ color: COL.wp }));
    ring.rotation.x = Math.PI / 2; const p = hexToWorld(w.q, w.r); ring.position.set(p.x, topY(w) + 0.2, p.z); rt.routeGroup.add(ring);
  }
  // risk percentages
  if (S.preview && route.entries) {
    for (const en of route.entries) {
      const ch = rt.routeRisk.get(key(en.to.q, en.to.r));
      if (ch !== undefined) {
        const k = key(en.to.q, en.to.r);
        rt.routeRisk.set(k, ch);
        const tk = testKind(en.to);
        const lab = textSprite(tk ? 'vždy ' + (tk === 'slip' ? 'uklouzne' : 'spadne') : 'riziko ' + Math.round(ch) + ' %', '#ffffff', tk ? 'rgba(120,20,60,.92)' : 'rgba(170,80,10,.92)', '#ffd0a0');
        lab.scale.set(2.4, 0.6, 1);
        const p = hexToWorld(en.to.q, en.to.r);
        lab.position.set(p.x, topY(en.to) + (tk ? 4.25 : 1.6), p.z);
        rt.routeGroup.add(lab);
      }
    }
  }
  // final facing marker (run / jump): translucent arrow on the destination hex
  // (skipped while the facing arrows are shown on the destination hex, they carry the same info)
  const arrowsOnDest = !S.busy && canAct() && !facingLocked();
  if (S.preview && route.entries && route.entries.length && S.mode !== 'walk' && !arrowsOnDest) {
    const f = plannedFinalFacing(route);
    const end = route.endHex;
    const dv = dirVec(f);
    const p = hexToWorld(end.q, end.r);
    const m = new THREE.Mesh(rt.arrows[0].geometry, new THREE.MeshBasicMaterial({ color: 0x9fffe0, transparent: true, opacity: 0.6, depthTest: false }));
    m.renderOrder = 15;
    m.scale.setScalar(2.1);
    m.position.set(p.x + dv.x * R * 0.62, topY(end) + 1.1, p.z + dv.z * R * 0.62);
    m.material.color.setHex(0x5dffd0);
    m.material.opacity = 0.85;
    m.rotation.y = Math.atan2(dv.x, dv.z) + Math.PI;
    rt.routeGroup.add(m);
    rt.routeGroup.userData.finalFacing = f;
  }
  const d = route.cut ? route.endHex : S.preview;
  if (d) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.62, 0.09, 6, 6), new THREE.MeshBasicMaterial({ color: COL.preview }));
  ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 6; const p = hexToWorld(d.q, d.r); ring.position.set(p.x, topY(d) + 0.2, p.z); rt.routeGroup.add(ring);
  }
}

export function initArrows() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.62); shape.lineTo(0.42, 0.05); shape.lineTo(0.17, 0.05); shape.lineTo(0.17, -0.5); shape.lineTo(-0.17, -0.5); shape.lineTo(-0.17, 0.05); shape.lineTo(-0.42, 0.05); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2); // shape +y -> -z? we'll orient explicitly below
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffd166 }));
    m.userData.dir = i;
    rt.arrowGroup.add(m); rt.arrows.push(m);
  }
}

export function updateArrows() {
  rt.arrowsVisible = !S.busy && canAct() && !facingLocked() && (S.facingMode || rt.arrived || !!S.preview);
  rt.arrowGroup.visible = rt.arrowsVisible;
  if (!rt.arrowsVisible) return;
  // Arrows sit on the destination hex while a move is previewed, otherwise on the mech's hex.
  let h = H(S.pos.q, S.pos.r);
  if (S.preview) {
    const cut = planRouteCut(S.preview);
    const end = (cut && cut.ok !== false && cut.endHex) ? cut.endHex : S.preview;
    h = H(end.q, end.r) || h;
  }
  const c = hexToWorld(h.q, h.r);
  for (const a of rt.arrows) {
    const i = a.userData.dir;
    const dv = dirVec(i);
    // The arrow overlaps the hex edge: lift it onto a higher neighbour so it stays visible.
    const nb = H(h.q + DIRS[i][0], h.r + DIRS[i][1]);
    const y = Math.max(topY(h), nb ? topY(nb) : -Infinity);
    a.position.set(c.x + dv.x * R * 0.98, y + 0.25, c.z + dv.z * R * 0.98);
    // arrow geometry points along -z after rotateX? compute: shape y -> after rotateX(-PI/2): y->z? rotation x -90 maps (x,y,z)->(x,z,-y). So +y -> -z. Point is at -z. Rotate so -z aligns with dv: rotation.y = atan2(dv.x, dv.z) + PI
    a.rotation.y = Math.atan2(dv.x, dv.z) + Math.PI;
    let base = S.preview ? plannedFinalFacing(planRouteCut(S.preview)) : S.facing;
    let cost = facingTurnCost(base, i);
    let afford = isFinite(cost) && (S.preview ? planRouteCut(S.preview).cost : 0) + (isFinite(cost) ? cost : 0) <= remaining();
    if (S.preview && (S.mode === 'walk' || S.mode === 'run')) {
      // Every facing reachable at the destination (by forward walk, sidestep/hold, reverse arc or an
      // allowed final in-place turn) is shown with its total cost; others are greyed out.
      const route = planRouteCut(S.preview, null);
      const opts = route.facingOptions || routeFacingOptions(route);
      base = route.defaultFacing ?? base;
      const o = opts.get(i);
      cost = o ? o.cost - (o.turnCost > 0 ? o.moveCost : o.cost) : Infinity;
      if (o && o.turnCost === 0) cost = 0;
      afford = !!o && o.cost <= remaining();
      a.userData.total = o ? o.cost : null;
    } else a.userData.total = null;
    const active = i === (S.preview ? (S.endFacing ?? base) : (S.facePreview ?? base));
    a.material.color.setHex(!afford ? 0x66707a : active ? 0xffffff : 0xffb13b);
    a.scale.setScalar(active ? 1.2 : 1);
    a.userData.cost = afford ? cost : null;
  }
  updateArrowCosts();
}

function updateArrowCosts() {
  if (!rt.arrowCosts) {
    rt.arrowCosts = [];
    for (let i = 0; i < 6; i++) {
      const lab = textSprite('0', '#1a1208', 'rgba(255,209,102,.92)', '#00000000');
      lab.scale.set(1.15, 0.42, 1);
      rt.arrowGroup.add(lab);
      rt.arrowCosts.push(lab);
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = rt.arrows[i];
    const lab = rt.arrowCosts[i];
    const cost = a.userData.cost;
    lab.visible = rt.arrowsVisible && cost != null && cost > 0;
    if (!lab.visible) continue;
    lab.position.copy(a.position);
    lab.position.y += 0.55;
    // textSprite is a new texture each call; replace only when the cost changes
    if (lab.userData.cost !== cost) {
      const next = textSprite('−' + cost + ' BP', '#1a1208', 'rgba(255,220,120,.95)', '#5a4010');
      next.scale.set(1.35, 0.46, 1);
      next.position.copy(lab.position);
      rt.arrowGroup.remove(lab);
      rt.arrowGroup.add(next);
      rt.arrowCosts[i] = next;
      next.userData.cost = cost;
    }
  }
}
