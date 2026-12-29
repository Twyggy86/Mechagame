import * as THREE from 'three';
import { R, dirVec, hexDist, hexToWorld, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, canAct, facingLocked } from '../core/state.js';
import { H, hexes, testKind, topY } from '../core/world.js';
import { computeReach, planRouteCut, plannedFinalFacing } from '../rules/movement.js';
import { computeRouteRisk } from '../rules/falls.js';
import { updateHud } from '../ui/hud.js';
import { textSprite } from './labels.js';

const COL = { walk: 0x4fd1ff, run: 0xffb13b, jump: 0xc58bff, preview: 0xfff27a, hover: 0xffffff, wp: 0x7dff9a };

export function refreshOverlays() {
  computeReach();
  const route = (S.preview || S.waypoints.length) ? planRouteCut(S.preview) : null;
  computeRouteRisk(route);
  const routeKeys = new Set();
  if (route && route.entries) for (const en of route.entries) { routeKeys.add(key(en.to.q, en.to.r)); routeKeys.add(key(en.from.q, en.from.r)); }
  for (const h of hexes.values()) {
    const k = key(h.q, h.r);
    const v = rt.hexViews.get(k);
    const rc = rt.reach.get(k);
    let color = null, op = 0;
    if (rc) { color = COL[rc.kind]; op = 0.42; }
    if (S.waypoints.includes(h)) { color = COL.wp; op = 0.45; }
    if (S.preview === h) { color = COL.preview; op = 0.6; }
    else if (routeKeys.has(k) && S.preview) { op = Math.max(op, 0.34); }
    if (S.hover === h && !S.busy) { color = color ?? COL.hover; op = Math.min(0.75, op + 0.22); }
    v.overlay.visible = op > 0 && !S.busy;
    // risky hexes on the previewed route: orange
    const rk = rt.routeRisk.get(k);
    if (rk !== undefined && S.preview && !S.busy) { v.overlay.material.color.setHex(testKind(h) ? 0xff4fd8 : 0xff7a1a); v.overlay.material.opacity = 0.62; v.overlay.visible = true; }
    else if (color !== null) { v.overlay.material.color.setHex(color); v.overlay.material.opacity = op; }
    else v.overlay.material.opacity = op;
  }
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
  if (S.preview && route.entries && route.entries.length && S.mode !== 'walk') {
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
  rt.arrowsVisible = !S.busy && canAct() && !facingLocked() && (S.facingMode || rt.arrived);
  rt.arrowGroup.visible = rt.arrowsVisible;
  if (!rt.arrowsVisible) return;
  const h = H(S.pos.q, S.pos.r);
  const c = hexToWorld(h.q, h.r);
  for (const a of rt.arrows) {
    const i = a.userData.dir;
    const dv = dirVec(i);
    a.position.set(c.x + dv.x * R * 0.98, topY(h) + 0.25, c.z + dv.z * R * 0.98);
    // arrow geometry points along -z after rotateX? compute: shape y -> after rotateX(-PI/2): y->z? rotation x -90 maps (x,y,z)->(x,z,-y). So +y -> -z. Point is at -z. Rotate so -z aligns with dv: rotation.y = atan2(dv.x, dv.z) + PI
    a.rotation.y = Math.atan2(dv.x, dv.z) + Math.PI;
    const active = i === S.facing;
    a.material.color.setHex(active ? 0xffffff : 0xffb13b);
    a.scale.setScalar(active ? 1.2 : 1);
  }
}
