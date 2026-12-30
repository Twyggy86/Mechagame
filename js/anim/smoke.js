import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { LIMP_THRESHOLD, MECH_SCALE } from '../data/rules.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';

function spawnPuff() {
  const m = rt.mech;
  const back = new THREE.Vector3((Math.random() - 0.5) * 0.5, 0, -0.9 - Math.random() * 0.3);
  m.torso.localToWorld(back);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, transparent: true, opacity: 0.55, flatShading: true, roughness: 1, depthWrite: false });
  const mesh = new THREE.Mesh(rt.puffGeo, mat);
  mesh.position.copy(back);
  mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  mesh.scale.setScalar(0.18 * MECH_SCALE);
  rt.smokeGroup.add(mesh);
  rt.puffs.push({ mesh, age: 0, life: 2.2 + Math.random() * 0.8, vx: (Math.random() - 0.5) * 0.25, vz: (Math.random() - 0.5) * 0.25, ph: Math.random() * 6 });
}

export function updateSmoke(dt, t) {
  if (S.shutdown && !S.manualShut && !S.busy) {
    rt.smokeTimer += dt;
    while (rt.smokeTimer > 0.11) { rt.smokeTimer -= 0.11; spawnPuff(); }
  }
  for (let i = rt.puffs.length - 1; i >= 0; i--) {
    const p = rt.puffs[i];
    p.age += dt;
    const u = p.age / p.life;
    if (u >= 1) { rt.smokeGroup.remove(p.mesh); p.mesh.material.dispose(); rt.puffs.splice(i, 1); continue; }
    p.mesh.position.y += dt * (0.9 + 0.4 * u) * MECH_SCALE;
    p.mesh.position.x += dt * (p.vx + Math.sin(t * 2 + p.ph) * 0.15) * MECH_SCALE;
    p.mesh.position.z += dt * (p.vz + Math.cos(t * 1.7 + p.ph) * 0.15) * MECH_SCALE;
    p.mesh.scale.setScalar((0.18 + u * 0.55) * MECH_SCALE);
    p.mesh.rotation.y += dt * 0.6;
    p.mesh.material.opacity = 0.55 * (1 - u) * Math.min(1, u * 8 + 0.2);
    p.mesh.material.color.setScalar(0.35 + u * 0.3);
  }
}

// dim cockpit glass while shut down
export function updateGlass() {
  rt.mech.root.traverse(o => {
    const mt = o.material;
    if (!mt || !mt.emissive || !(mt.metalness > 0.6 && mt.roughness < 0.2)) return;
    if (!rt.glassOrig.has(mt)) rt.glassOrig.set(mt, mt.emissiveIntensity);
    const base = rt.glassOrig.get(mt);
    mt.emissiveIntensity = base * (1 - 0.85 * rt.shutPose);
  });
}

function damagedLegIndex() {
  if (!rt.mech) return -1;
  return rt.mech.legs.findIndex(L => {
    const d = S.legDmg[L.side < 0 ? 0 : 1];
    return d >= LIMP_THRESHOLD && d < 100;
  });
}

function kneeWorld(out = new THREE.Vector3()) {
  const idx = damagedLegIndex();
  if (idx < 0) return null;
  const L = rt.mech.legs[idx];
  L.knee.getWorldPosition(out);
  // Push the effect out of the joint mesh so it stays visible at default zoom.
  const side = new THREE.Vector3(L.side, 0.15, 0).applyQuaternion(rt.mech.root.quaternion);
  out.addScaledVector(side, 0.28 * MECH_SCALE);
  return out;
}

export function spawnSparks(n) {
  const knee = kneeWorld();
  if (!knee) return;
  for (let i = 0; i < n && rt.sparks.length < ANIM.shared.sparkCap; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff6c2, transparent: true, opacity: 1, depthWrite: false, depthTest: false, fog: false });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    mesh.renderOrder = 5;
    mesh.position.copy(knee);
    mesh.position.x += (Math.random() - 0.5) * 0.08 * MECH_SCALE;
    mesh.position.z += (Math.random() - 0.5) * 0.08 * MECH_SCALE;
    mesh.scale.setScalar(ANIM.shared.sparkSize * MECH_SCALE * (0.75 + Math.random() * 0.5));
    rt.smokeGroup.add(mesh);
    rt.sparks.push({
      mesh, age: 0, life: 0.45 + Math.random() * 0.2,
      vx: (Math.random() - 0.5) * 1.6,
      vy: 0.8 + Math.random() * 1.1,
      vz: (Math.random() - 0.5) * 1.6,
    });
  }
  spawnWisp();
}

function spawnWisp() {
  if (rt.wisps.length >= ANIM.shared.wispCap) return;
  const knee = kneeWorld();
  if (!knee) return;
  const mat = new THREE.MeshBasicMaterial({ color: 0xb7bdc2, transparent: true, opacity: 0.34, depthWrite: false, depthTest: false, fog: false });
  const mesh = new THREE.Mesh(rt.puffGeo, mat);
  mesh.renderOrder = 4;
  mesh.position.copy(knee);
  mesh.scale.set(0.07 * MECH_SCALE, 0.16 * MECH_SCALE, 0.07 * MECH_SCALE);
  rt.smokeGroup.add(mesh);
  rt.wisps.push({ mesh, age: 0, life: 0.85 + Math.random() * 0.3 });
}

export function updateSparks(dt) {
  const limp = damagedLegIndex() >= 0 && !S.shutdown && !S.fallen;
  if (limp && rt.sparkBurst > 0) {
    spawnSparks(rt.sparkBurst);
    rt.sparkBurst = 0;
  }
  if (limp && rt.limpDrag) {
    rt.dragSpark += dt;
    if (rt.dragSpark > 0.12) { rt.dragSpark = 0; spawnSparks(2); }
  }
  if (limp && !S.busy && rt.walkWeight < 0.15) {
    rt.sparkIdle += dt;
    if (rt.sparkIdle > 1.6) { rt.sparkIdle = 0; spawnSparks(2); }
  } else if (!limp) {
    rt.sparkIdle = 0;
  }
  for (let i = rt.sparks.length - 1; i >= 0; i--) {
    const p = rt.sparks[i];
    p.age += dt;
    const u = p.age / p.life;
    if (u >= 1) { rt.smokeGroup.remove(p.mesh); p.mesh.material.dispose(); rt.sparks.splice(i, 1); continue; }
    p.vy -= dt * 4.2;
    p.mesh.position.x += p.vx * MECH_SCALE * dt;
    p.mesh.position.y += p.vy * MECH_SCALE * dt;
    p.mesh.position.z += p.vz * MECH_SCALE * dt;
    p.mesh.material.opacity = Math.max(0, 1 - u * u);
    p.mesh.scale.multiplyScalar(1 - dt * 0.35);
  }
  for (let i = rt.wisps.length - 1; i >= 0; i--) {
    const p = rt.wisps[i];
    p.age += dt;
    const u = p.age / p.life;
    if (u >= 1) { rt.smokeGroup.remove(p.mesh); p.mesh.material.dispose(); rt.wisps.splice(i, 1); continue; }
    p.mesh.position.y += dt * 0.55 * MECH_SCALE;
    p.mesh.scale.x += dt * 0.08 * MECH_SCALE;
    p.mesh.scale.z += dt * 0.08 * MECH_SCALE;
    p.mesh.material.opacity = 0.34 * (1 - u);
  }
}

export function spawnDust(n) {
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xb9a98c, transparent: true, opacity: 0.6, flatShading: true, roughness: 1, depthWrite: false });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const ang = Math.random() * Math.PI * 2, d = (0.6 + Math.random() * 1.2) * MECH_SCALE;
    mesh.position.set(rt.mech.root.position.x + Math.cos(ang) * d, rt.mech.root.position.y + (0.2 + Math.random() * 0.3) * MECH_SCALE, rt.mech.root.position.z + Math.sin(ang) * d);
    mesh.scale.setScalar((0.2 + Math.random() * 0.2) * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    rt.dust.push({ mesh, age: 0, life: 1.2 + Math.random() * 0.6, vx: Math.cos(ang) * 0.8, vz: Math.sin(ang) * 0.8 });
  }
}

export function updateDust(dt) {
  for (let i = rt.dust.length - 1; i >= 0; i--) {
    const p = rt.dust[i];
    p.age += dt;
    const u = p.age / p.life;
    if (u >= 1) { rt.smokeGroup.remove(p.mesh); p.mesh.material.dispose(); rt.dust.splice(i, 1); continue; }
    p.mesh.position.x += p.vx * MECH_SCALE * dt; p.mesh.position.z += p.vz * MECH_SCALE * dt; p.mesh.position.y += dt * 0.5 * MECH_SCALE;
    p.mesh.scale.addScalar(dt * 0.6 * MECH_SCALE);
    p.mesh.material.opacity = 0.6 * (1 - u);
  }
}
