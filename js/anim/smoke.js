import * as THREE from 'three';
import { MECH_SCALE } from '../data/rules.js';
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

export function spawnSparks(n) {
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, depthWrite: false });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const side = SlegSide();
    mesh.position.set(
      rt.mech.root.position.x + side * 0.35 * MECH_SCALE,
      rt.mech.root.position.y + 0.7 * MECH_SCALE,
      rt.mech.root.position.z,
    );
    mesh.scale.setScalar(0.06 * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    rt.dust.push({ mesh, age: 0, life: 0.28 + Math.random() * 0.2, vx: (Math.random() - 0.5) * 1.4, vz: (Math.random() - 0.5) * 1.4 });
  }
  if (Math.random() < 0.35) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.28, depthWrite: false });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    mesh.position.set(rt.mech.root.position.x, rt.mech.root.position.y + 0.9 * MECH_SCALE, rt.mech.root.position.z);
    mesh.scale.setScalar(0.08 * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    rt.dust.push({ mesh, age: 0, life: 0.7, vx: 0.1, vz: 0.05 });
  }
}

function SlegSide() {
  return S.legDmg[0] >= 80 ? -1 : 1;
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
