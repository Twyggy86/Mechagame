import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { REACH_JUMP, REACH_RUN, REACH_WALK } from '../data/rules.js';
import { hexDist, hexToWorld } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { topY } from '../core/world.js';
import { planPreview } from '../anim/steps/planner.js';

function footShape(left) {
  const s = new THREE.Shape();
  const m = left ? 1 : -1;
  s.moveTo(0, 0.22);
  s.quadraticCurveTo(0.16 * m, 0.2, 0.14 * m, 0.02);
  s.quadraticCurveTo(0.12 * m, -0.16, 0, -0.2);
  s.quadraticCurveTo(-0.12 * m, -0.16, -0.14 * m, 0.02);
  s.quadraticCurveTo(-0.16 * m, 0.2, 0, 0.22);
  const geo = new THREE.ShapeGeometry(s);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

let LEFT = null, RIGHT = null;
function geos() {
  if (!LEFT) { LEFT = footShape(true); RIGHT = footShape(false); }
  return { LEFT, RIGHT };
}

function modeColor(mode) {
  if (mode === 'run') return REACH_RUN;
  if (mode === 'jump') return REACH_JUMP;
  return REACH_WALK;
}

function addPrint(group, step, mode, scale) {
  const { LEFT, RIGHT } = geos();
  const risky = !!step.risk;
  const mat = new THREE.MeshBasicMaterial({
    color: risky ? 0xff5a4a : modeColor(mode),
    transparent: true,
    opacity: 0.82,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(step.foot === 1 ? LEFT : RIGHT, mat);
  mesh.position.set(step.x, step.y - 0.02 + (ANIM.shared.steps.printY || 0.04), step.z);
  mesh.rotation.y = step.yaw;
  mesh.scale.setScalar(scale * (step.closing ? 1.05 : 1));
  mesh.userData.phase = step.phase || 0;
  mesh.userData.base = risky ? 0.9 : 0.55;
  group.add(mesh);
  if (risky) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22 * scale, 0.3 * scale, 10),
      new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.7, depthTest: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(mesh.position);
    ring.position.y += 0.005;
    group.add(ring);
  }
  if (step.drag) {
    const smear = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16 * scale, 0.55 * scale),
      new THREE.MeshBasicMaterial({ color: 0xc9a27a, transparent: true, opacity: 0.45, depthTest: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    smear.rotation.x = -Math.PI / 2;
    smear.rotation.z = -step.yaw;
    smear.position.copy(mesh.position);
    group.add(smear);
  }
}

function addJumpArc(group, entry) {
  const a = entry.from, b = entry.to;
  const pa = hexToWorld(a.q, a.r).setY(topY(a) + 0.3);
  const pb = hexToWorld(b.q, b.r).setY(topY(b) + 0.3);
  const apex = Math.max(pa.y, pb.y) + 2.2 + hexDist(a, b) * 0.6;
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const p = pa.clone().lerp(pb, t);
    p.y += Math.sin(Math.PI * t) * (apex - Math.max(pa.y, pb.y));
    pts.push(p);
  }
  const mat = new THREE.MeshBasicMaterial({ color: REACH_JUMP, transparent: true, opacity: 0.9, depthTest: true });
  for (let i = 0; i < pts.length; i += 2) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), mat);
    d.position.copy(pts[i]);
    group.add(d);
  }
}

export function clearFootprints() {
  const g = rt.routeGroup;
  if (!g) return;
  while (g.children.length) {
    const c = g.children.pop();
    if (c.geometry && c.geometry !== LEFT && c.geometry !== RIGHT) c.geometry.dispose?.();
    g.remove(c);
  }
}

export function showFootprints(route) {
  clearFootprints();
  if (!route || S.busy) return;
  const plan = planPreview(route, S.mode);
  rt.previewPlan = plan;
  if (!plan) return;
  const scale = S.kind === 'light' ? 0.85 : 1.15;
  if (plan.kind === 'jump') {
    addJumpArc(rt.routeGroup, plan.entry);
    for (const st of plan.landing) addPrint(rt.routeGroup, st, 'jump', scale);
    return;
  }
  for (const st of plan.steps) addPrint(rt.routeGroup, st, plan.mode, scale);
  for (const st of plan.closing) addPrint(rt.routeGroup, { ...st, phase: 1 }, plan.mode, scale);
}

export function updateFootprints(t) {
  const g = rt.routeGroup;
  if (!g || !g.children.length) return;
  const speed = ANIM.shared.steps.pulseSpeed;
  const width = ANIM.shared.steps.pulseWidth;
  const wave = (t * speed) % 1;
  for (const m of g.children) {
    if (m.userData.phase == null || !m.material) continue;
    const d = Math.abs(m.userData.phase - wave);
    const glow = Math.max(0, 1 - Math.min(d, 1 - d) / width);
    m.material.opacity = (m.userData.base || 0.55) + glow * 0.4;
  }
}
