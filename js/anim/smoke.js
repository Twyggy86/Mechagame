import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { SURFACE_FX } from '../data/surface-fx.js';
import { hexAt, logSurfaceFx, surfaceAt } from '../fx/surface.js';
import { groundAt } from '../core/world.js';
import { LIMP_THRESHOLD, MECH_SCALE } from '../data/rules.js';
import { rt } from '../core/runtime.js';
import { S, legDmgIndex } from '../core/state.js';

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
    const d = S.legDmg[legDmgIndex(L.side)];
    return d >= LIMP_THRESHOLD && d < 100;
  });
}

function kneeWorld(out = new THREE.Vector3()) {
  const idx = damagedLegIndex();
  if (idx < 0) return null;
  const L = rt.mech.legs[idx];
  // Emit from the damaged knee joint itself (the hip is hidden under the hull).
  L.knee.updateWorldMatrix(true, false);
  L.knee.getWorldPosition(out);
  // Sit on the outer knee surface so the particles stay visible.
  const side = new THREE.Vector3(L.side, 0.05, 0).applyQuaternion(rt.mech.root.quaternion);
  out.addScaledVector(side, 0.16 * MECH_SCALE);
  return out;
}

export function spawnSparks(n) {
  const knee = kneeWorld();
  if (!knee) return;
  for (let i = 0; i < n && rt.sparks.length < ANIM.shared.sparkCap; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff6c2, transparent: true, opacity: 1, depthWrite: false, depthTest: true, fog: false });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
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
  const mat = new THREE.MeshBasicMaterial({ color: 0xb7bdc2, transparent: true, opacity: 0.34, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(rt.puffGeo, mat);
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
    if (rt.dragSpark > 0.12) {
      rt.dragSpark = 0;
      const L = rt.mech.legs[damagedLegIndex()];
      const f = L.ankle.getWorldPosition(new THREE.Vector3());
      const surface = surfaceAt(f.x, f.z);
      if (SURFACE_FX[surface]?.drag) {
        // Dragging through water: occasional small splash instead of sparks.
        rt.dragFxCount = ((rt.dragFxCount || 0) + 1) % 3;
        if (rt.dragFxCount === 1) {
          f.y = groundAt(f.x, f.z);
          spawnSurfaceFx('drag', f, surface, 1);
        }
      } else {
        spawnSparks(2);
        if (rt.limpDust) { rt.limpDust = false; spawnSurfaceFx('step', { x: f.x, y: groundAt(f.x, f.z), z: f.z }, surface, 0.6); }
      }
    }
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
    const mat = new THREE.MeshStandardMaterial({ color: 0xb9a98c, transparent: true, opacity: 0.6, flatShading: true, roughness: 1, depthWrite: false, depthTest: true });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const ang = Math.random() * Math.PI * 2, d = (0.6 + Math.random() * 1.2) * MECH_SCALE;
    mesh.position.set(rt.mech.root.position.x + Math.cos(ang) * d, rt.mech.root.position.y + (0.2 + Math.random() * 0.3) * MECH_SCALE, rt.mech.root.position.z + Math.sin(ang) * d);
    mesh.scale.setScalar((0.2 + Math.random() * 0.2) * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    rt.dust.push({ mesh, age: 0, life: 1.2 + Math.random() * 0.6, vx: Math.cos(ang) * 0.8, vz: Math.sin(ang) * 0.8 });
  }
}

// Ignition burst at the start of a jump: dust kicked up around the feet, spreading
// radially, swirling a little around the mech and fading out. Tuned by ANIM.shared.jump.dust.
export function spawnJumpDust(center, groundY, opts = null) {
  if (!rt.smokeGroup || !rt.puffGeo) return;
  const D = opts || (ANIM.shared.jump && ANIM.shared.jump.dust) || {};
  const n = Math.max(0, Math.min(48, Math.round(D.count ?? 18)));
  const radius = Math.max(0.1, D.radius ?? 1.5);
  const life = Math.max(0.1, D.lifetime ?? 1.5);
  const swirl = D.swirl ?? 1.4;
  const rise = D.rise ?? 0.8;
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xb9a98c, transparent: true, opacity: 0.65, flatShading: true, roughness: 1, depthWrite: false, depthTest: true });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const d0 = (0.25 + Math.random() * 0.35) * MECH_SCALE;
    mesh.position.set(center.x + Math.cos(ang) * d0, groundY + (0.08 + Math.random() * 0.12) * MECH_SCALE, center.z + Math.sin(ang) * d0);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    mesh.scale.setScalar((0.16 + Math.random() * 0.14) * (opts && opts.big ? 1.25 : 1) * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    // Radial speed chosen so the particle travels about radius over its life (with drag).
    rt.dust.push({
      mesh, age: 0, life: life * (0.8 + Math.random() * 0.4), jump: true,
      cx: center.x, cz: center.z, gy: groundY,
      vr: radius * (1.6 + Math.random() * 0.8) / life,
      vt: Math.abs(swirl) * (0.35 + Math.random() * 0.3),
      vy: rise * (0.7 + Math.random() * 0.6), spin: swirl >= 0 ? 1 : -1,
    });
  }
}

const FX_PARTICLE_CAP = 96;
const STEP_FX_CAP = 72; // frequent footsteps leave room for ignition and landing bursts

function fadeAmount(u, fade) {
  if (fade === 'late') return u < 0.55 ? 1 : Math.max(0, 1 - (u - 0.55) / 0.45);
  return Math.max(0, 1 - u);
}

export function updateDust(dt) {
  for (let i = rt.dust.length - 1; i >= 0; i--) {
    const p = rt.dust[i];
    p.age += dt;
    const u = p.age / p.life;
    if (u >= 1) {
      rt.smokeGroup.remove(p.mesh);
      if (p.ownGeo) p.mesh.geometry.dispose();
      p.mesh.material.dispose();
      rt.dust.splice(i, 1);
      continue;
    }
    if (p.kind === 'ring') {
      const grow = 0.25 + 0.75 * (1 - (1 - u) * (1 - u));
      const rad = p.radius * grow;
      p.mesh.scale.set(rad, rad, rad);
      p.mesh.material.opacity = p.opacity * fadeAmount(u, 'linear');
      continue;
    }
    if (p.kind === 'spray' || p.kind === 'mist' || p.kind === 'fxdust') {
      const m = p.mesh;
      p.vy -= (p.gravity || 0) * dt;
      m.position.x += p.vx * MECH_SCALE * dt;
      m.position.z += p.vz * MECH_SCALE * dt;
      m.position.y += p.vy * MECH_SCALE * dt;
      if (p.drift) {
        m.position.x += Math.sin(p.age * 2.1 + p.ph) * p.drift * MECH_SCALE * dt;
        m.position.z += Math.cos(p.age * 1.7 + p.ph) * p.drift * MECH_SCALE * dt;
      }
      if (p.kind === 'fxdust' && p.swirl) {
        let dx = m.position.x - p.cx, dz = m.position.z - p.cz;
        const r = Math.hypot(dx, dz) || 1e-4;
        dx /= r; dz /= r;
        const vt = p.swirl * (0.5 + 0.5 * (1 - u));
        m.position.x += (-dz * vt * p.spin) * MECH_SCALE * dt;
        m.position.z += (dx * vt * p.spin) * MECH_SCALE * dt;
      }
      const floor = p.gy + 0.04 * MECH_SCALE;
      if (m.position.y < floor) { m.position.y = floor; if (p.vy < 0) p.vy *= -0.15; }
      if (p.kind !== 'spray') m.scale.addScalar(dt * (p.kind === 'mist' ? 0.28 : 0.4) * MECH_SCALE);
      m.material.opacity = p.opacity * fadeAmount(u, p.fade) * Math.min(1, u * 10 + 0.3);
      continue;
    }
    if (p.kind === 'stepdust') {
      p.mesh.position.x += p.vx * MECH_SCALE * dt; p.mesh.position.z += p.vz * MECH_SCALE * dt; p.mesh.position.y += p.vy * MECH_SCALE * dt;
      p.mesh.scale.addScalar(dt * 0.6 * MECH_SCALE);
      p.mesh.material.opacity = p.opacity * fadeAmount(u, p.fade);
      continue;
    }
    if (p.jump) {
      const m = p.mesh;
      let dx = m.position.x - p.cx, dz = m.position.z - p.cz;
      const r = Math.hypot(dx, dz) || 1e-4;
      dx /= r; dz /= r;
      const fade = Math.max(0, 1 - u);
      const vr = p.vr * fade * 1.6, vt = p.vt * (0.5 + 0.5 * fade);
      m.position.x += (dx * vr - dz * vt * p.spin) * MECH_SCALE * dt;
      m.position.z += (dz * vr + dx * vt * p.spin) * MECH_SCALE * dt;
      m.position.y += p.vy * fade * MECH_SCALE * dt;
      m.position.y = Math.max(m.position.y, p.gy + 0.05 * MECH_SCALE);
      m.scale.addScalar(dt * 0.45 * MECH_SCALE);
      m.rotation.y += dt * 0.8 * p.spin;
      m.material.opacity = 0.65 * fade * Math.min(1, u * 10 + 0.3);
      continue;
    }
    p.mesh.position.x += p.vx * MECH_SCALE * dt; p.mesh.position.z += p.vz * MECH_SCALE * dt; p.mesh.position.y += dt * 0.5 * MECH_SCALE;
    p.mesh.scale.addScalar(dt * 0.6 * MECH_SCALE);
    p.mesh.material.opacity = 0.6 * (1 - u);
  }
}

// Landing dust ring: stronger version of the ignition burst, centred on the target hex.
export function spawnLandDust(center, groundY) {
  const D = (ANIM.shared.jump && ANIM.shared.jump.landDust) || {};
  spawnJumpDust(center, groundY, { count: D.count ?? 30, radius: D.radius ?? 2.3, lifetime: D.lifetime ?? 1.7, rise: D.rise ?? 1.0, swirl: 0.5, big: true });
}

// Small steam/smoke puffs: knee joints after contact, or thruster cut-off.
export function spawnLandPuff(pos, n = 2, color = 0xd8dde0) {
  if (!rt.smokeGroup || !rt.puffGeo) return;
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.5, flatShading: true, roughness: 1, depthWrite: false });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    mesh.position.copy(pos);
    mesh.position.x += (Math.random() - 0.5) * 0.12 * MECH_SCALE;
    mesh.position.z += (Math.random() - 0.5) * 0.12 * MECH_SCALE;
    mesh.scale.setScalar((0.08 + Math.random() * 0.05) * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    rt.dust.push({ mesh, age: 0, life: 0.7 + Math.random() * 0.4, vx: (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 0.4, land: true });
  }
}

function pickColor(colors) {
  const list = colors && colors.length ? colors : [0xb9a98c];
  if (list.length === 1) return list[0];
  const t = Math.random() * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(t));
  const a = new THREE.Color(list[i]);
  const b = new THREE.Color(list[i + 1]);
  return a.lerp(b, t - i).getHex();
}

function groundPreset(event) {
  const base = SURFACE_FX.ground[event] || SURFACE_FX.ground.ignite;
  const J = (ANIM.shared.jump) || {};
  const old = event === 'land' ? J.landDust : J.dust;
  if (!old) return base;
  return {
    ...base,
    count: old.count ?? base.count,
    radius: old.radius ?? base.radius,
    lifetime: old.lifetime ?? base.lifetime,
    rise: old.rise ?? base.rise,
    swirl: old.swirl ?? base.swirl,
  };
}

function isStep(event) { return event === 'step' || event === 'run' || event === 'drag'; }

function presetFor(event, surface) {
  const key = SURFACE_FX[surface] ? surface : 'ground';
  const entry = SURFACE_FX[key];
  if (isStep(event)) {
    return entry[event] || (event !== 'step' ? entry.step : null) || SURFACE_FX.ground[event] || SURFACE_FX.ground.step;
  }
  if (key === 'ground') return groundPreset(event);
  return entry[event] || entry.land || entry.ignite;
}

let activeFxLimit = FX_PARTICLE_CAP;

function room() {
  return Math.max(0, Math.min(FX_PARTICLE_CAP, activeFxLimit) - rt.dust.length);
}

const ringGeos = new Map(); // reuse ripple geometries across frequent footsteps

function spawnRing(pos, groundY, ring, scale) {
  if (!ring || room() <= 0) return;
  const inner = Math.max(0.55, 1 - (ring.width ?? 0.1));
  if (!ringGeos.has(inner)) ringGeos.set(inner, new THREE.RingGeometry(inner, 1, 28));
  const geo = ringGeos.get(inner);
  const mat = new THREE.MeshBasicMaterial({ color: ring.color ?? 0xe8f6ff, transparent: true, opacity: ring.opacity ?? 0.55, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pos.x, groundY + 0.03 * MECH_SCALE, pos.z);
  mesh.scale.setScalar(0.2 * MECH_SCALE);
  rt.smokeGroup.add(mesh);
  rt.dust.push({
    mesh, ownGeo: false, kind: 'ring', age: 0,
    life: Math.max(0.1, ring.lifetime ?? 0.8),
    radius: Math.max(0.2, (ring.radius ?? 1.4) * scale) * MECH_SCALE,
    opacity: ring.opacity ?? 0.55,
  });
}

function spawnBurst(event, pos, groundY, preset, scale) {
  const n = Math.min(room(), Math.max(0, Math.round((preset.count ?? 12) * scale)));
  const radius = Math.max(0.1, preset.radius ?? 1.5);
  const life = Math.max(0.1, preset.lifetime ?? 1.5);
  const rise = preset.rise ?? 0.8;
  const swirl = preset.swirl ?? 0;
  const gravity = preset.gravity ?? 0;
  const size = preset.size || [0.16, 0.30];
  const kind = preset.kind || 'dust';
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: pickColor(preset.colors), transparent: true, opacity: preset.opacity ?? 0.65,
      flatShading: true, roughness: 1, depthWrite: false, depthTest: true,
    });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const ang = (i / Math.max(1, n)) * Math.PI * 2 + Math.random() * 0.5;
    const d0 = (0.18 + Math.random() * 0.32) * MECH_SCALE;
    mesh.position.set(pos.x + Math.cos(ang) * d0, groundY + (0.06 + Math.random() * 0.12) * MECH_SCALE, pos.z + Math.sin(ang) * d0);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    const sz = size[0] + Math.random() * Math.max(0, size[1] - size[0]);
    mesh.scale.setScalar(sz * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    const speed = radius * (1.4 + Math.random() * 0.8) / life;
    rt.dust.push({
      mesh, kind: kind === 'dust' ? 'fxdust' : kind, age: 0, life: life * (0.8 + Math.random() * 0.4),
      cx: pos.x, cz: pos.z, gy: groundY,
      vx: Math.cos(ang) * speed,
      vz: Math.sin(ang) * speed,
      vy: rise * (0.7 + Math.random() * 0.6),
      gravity, swirl: Math.abs(swirl) * (0.35 + Math.random() * 0.3), spin: swirl >= 0 ? 1 : -1,
      drift: preset.drift || 0, ph: Math.random() * 6,
      opacity: preset.opacity ?? 0.65, fade: preset.fade || 'linear',
    });
  }
  if (preset.ring) spawnRing(pos, groundY, preset.ring, scale);
  if (preset.steam) {
    const st = preset.steam;
    spawnBurst(event, pos, groundY, { ...st, kind: 'mist', radius: 0.6, gravity: -0.15, swirl: 0, fade: 'linear' }, scale);
  }
}

// One entry point for ignition and landing particles.
// event: 'ignite' | 'land' | 'step' | 'run' | 'drag'. surface: SURFACE_FX key, or omit to resolve from pos.
export function spawnSurfaceFx(event, pos, surface, scale = 1) {
  if (!rt.smokeGroup || !rt.puffGeo || !pos) return;
  const hex = hexAt(pos.x, pos.z);
  const key = surface || surfaceAt(pos.x, pos.z);
  logSurfaceFx(event, key, hex);
  const groundY = pos.y ?? 0;
  const k = Math.max(0, scale);
  if (isStep(event)) {
    const D = presetFor(event, key);
    activeFxLimit = STEP_FX_CAP;
    try {
      if (D.kind === 'stepdust') spawnStepDust(pos, groundY, D, k);
      else {
        // Spawn the ring first so a nearly full particle budget still shows the ripple.
        if (D.ring) spawnRing(pos, groundY, D.ring, 1);
        spawnBurst(event, pos, groundY, D.ring ? { ...D, ring: null } : D, k);
      }
    } finally { activeFxLimit = FX_PARTICLE_CAP; }
    return;
  }
  if (key === 'ground' || !SURFACE_FX[key]) {
    // Keep the original dust motion for ground; old jump.dust / jump.landDust still tune it.
    const D = groundPreset(event);
    const count = Math.round((D.count ?? (event === 'land' ? 30 : 18)) * k);
    if (event === 'land') {
      spawnJumpDust(pos, groundY, { count, radius: D.radius ?? 2.3, lifetime: D.lifetime ?? 1.7, rise: D.rise ?? 1.0, swirl: D.swirl ?? 0.5, big: true });
    } else {
      spawnJumpDust(pos, groundY, { count, radius: D.radius ?? 1.5, lifetime: D.lifetime ?? 1.5, rise: D.rise ?? 0.8, swirl: D.swirl ?? 1.4 });
    }
    return;
  }
  spawnBurst(event, pos, groundY, presetFor(event, key), k);
}

// Original walking dust: same particles, now emitted around the planted foot.
function spawnStepDust(pos, groundY, D, scale) {
  const n = Math.min(room(), Math.max(0, Math.round((D.count ?? 2) * scale)));
  const size = D.size || [0.2, 0.4];
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: pickColor(D.colors), transparent: true, opacity: D.opacity ?? 0.6, flatShading: true, roughness: 1, depthWrite: false, depthTest: true });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const ang = Math.random() * Math.PI * 2, d = (0.2 + Math.random() * 0.5) * MECH_SCALE;
    mesh.position.set(pos.x + Math.cos(ang) * d, groundY + (0.2 + Math.random() * 0.3) * MECH_SCALE, pos.z + Math.sin(ang) * d);
    mesh.scale.setScalar((size[0] + Math.random() * Math.max(0, size[1] - size[0])) * MECH_SCALE);
    rt.smokeGroup.add(mesh);
    const speed = D.radius ?? 0.8;
    rt.dust.push({
      mesh, kind: 'stepdust', age: 0, life: (D.lifetime ?? 1.2) + Math.random() * 0.6,
      vx: Math.cos(ang) * speed, vz: Math.sin(ang) * speed, vy: D.rise ?? 0.5,
      opacity: D.opacity ?? 0.6, fade: D.fade || 'linear',
    });
  }
}
