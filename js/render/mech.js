import * as THREE from 'three';
import { MECH } from '../data/mechs.js';
import { MECH_SCALE, setMechScaleValue } from '../data/rules.js';
import { dirAngle, hexToWorld } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { H, topY } from '../core/world.js';
import { buildHeavy, buildLight } from '../models/index.js';

export function makeThrusters(kind) {
  rt.thrusters.clear();
  const spec = MECH[kind];
  const col = spec.thrusterColor;
  const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const core = new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const xs = spec.thrusterX;
  for (const s of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.6, 8, 1, true), mat);
    cone.rotation.x = Math.PI; cone.position.set(s * xs, -0.8, -0.1);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.0, 8, 1, true), core);
    c2.rotation.x = Math.PI; c2.position.set(s * xs, -0.5, -0.1);
    rt.thrusters.add(cone, c2);
  }
  const glow = new THREE.PointLight(col, 0, 8); glow.position.set(0, -0.6, 0); glow.name = 'tglow'; rt.thrusters.add(glow);
  rt.thrusters.visible = false;
}

export function spawnMech(kind) {
  const pos = rt.mech ? rt.mech.root.position.clone() : null;
  if (rt.mech) rt.scene.remove(rt.mech.root);
  rt.mech = kind === 'heavy' ? buildHeavy(false) : buildLight(false);
  rt.mech.kind = kind;
  rt.mech.root.scale.setScalar(MECH_SCALE);
  rt.scene.add(rt.mech.root);
  rt.mech.pelvis.add(rt.thrusters);
  rt.thrusters.position.set(0, -0.35, -0.2);
  makeThrusters(kind);
  if (pos) rt.mech.root.position.copy(pos);
}

export function placeMechAt(h) {
  const p = hexToWorld(h.q, h.r);
  rt.mech.root.position.set(p.x, topY(h), p.z);
}

export function applyMechScale(v) {
  const scale = setMechScaleValue(v);
  if (rt.mech) rt.mech.root.scale.setScalar(scale);
  return scale;
}

export function placeMechAtStart() {
  spawnMech(S.kind);
  placeMechAt(H(S.pos.q, S.pos.r));
  rt.mech.root.rotation.y = dirAngle(S.facing);
}
