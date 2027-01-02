import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE } from '../../data/rules.js';
import { worldToHex } from '../../core/hex.js';
import { rt } from '../../core/runtime.js';
import { H, groundAt } from '../../core/world.js';
import { spawnSurfaceFx } from '../smoke.js';

const FX = {
  plain:  { slide: 1.00, friction: 1.00, jerk: 0.05, kind: 'dust',   color: 0xb9a98c, n: 6 },
  water:  { slide: 1.45, friction: 0.45, jerk: 0.00, kind: 'splash', color: 0x6aa8c4, n: 10 },
  rubble: { slide: 0.72, friction: 1.75, jerk: 0.25, kind: 'pebble', color: 0x8a8074, n: 8 },
  forest: { slide: 0.90, friction: 1.15, jerk: 0.08, kind: 'leaf',   color: 0x6d7a3c, n: 8 },
};

export function terrainAt(x, z) {
  if (rt.slipTerrain) return rt.slipTerrain;
  const c = worldToHex(x, z);
  const h = H(c.q, c.r);
  return h ? h.t : 'plain';
}

export function terrainFx(name) {
  const slip = ANIM.shared.slip || {};
  const base = FX[name] || FX.plain;
  return {
    ...base,
    slide: slip.terrain?.[name] ?? base.slide,
    friction: slip.friction?.[name] ?? base.friction,
    jerk: slip.jerk?.[name] ?? base.jerk,
  };
}

export function slideFactor(name) { return terrainFx(name).slide; }
export function frictionOf(name) { return terrainFx(name).friction; }
export function jerkOf(name) { return terrainFx(name).jerk; }

function cap() {
  return ANIM.shared.slip?.fxCap ?? 24;
}

function ensureFx() {
  if (!rt.slipFx) rt.slipFx = [];
  return rt.slipFx;
}

export function spawnSlipFx(terrain, origin, dir, burst = 1) {
  if (!rt.smokeGroup || !rt.puffGeo || !origin) return;
  const spec = terrainFx(terrain);
  const list = ensureFx();
  const n = Math.max(1, Math.round(spec.n * burst));
  for (let i = 0; i < n && list.length < cap(); i++) {
    const splash = spec.kind === 'splash';
    const pebble = spec.kind === 'pebble';
    const leaf = spec.kind === 'leaf';
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      transparent: true,
      opacity: splash ? 0.7 : 0.62,
      flatShading: true,
      roughness: 1,
      depthWrite: false,
      depthTest: true,
    });
    const mesh = new THREE.Mesh(rt.puffGeo, mat);
    const side = (Math.random() - 0.5) * 0.45 * MECH_SCALE;
    const along = Math.random() * 0.35 * MECH_SCALE;
    mesh.position.set(
      origin.x + dir.x * along + dir.z * side,
      groundAt(origin.x, origin.z) + (splash ? 0.04 : 0.08) * MECH_SCALE,
      origin.z + dir.z * along - dir.x * side,
    );
    const s = (pebble ? 0.06 : splash ? 0.11 : leaf ? 0.09 : 0.14) * MECH_SCALE * (0.7 + Math.random() * 0.6);
    mesh.scale.setScalar(s);
    if (leaf) mesh.scale.set(s * 1.4, s * 0.35, s);
    rt.smokeGroup.add(mesh);
    list.push({
      mesh,
      age: 0,
      life: splash ? 0.55 + Math.random() * 0.25 : 0.7 + Math.random() * 0.4,
      vx: dir.x * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.7,
      vy: splash ? 1.1 + Math.random() * 0.9 : pebble ? 0.7 + Math.random() * 0.8 : 0.35 + Math.random() * 0.4,
      vz: dir.z * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.7,
      grav: pebble || splash ? 3.4 : 0.6,
      grow: splash || spec.kind === 'dust' ? 0.55 : 0.05,
    });
  }
}

// Impact FX reusing surface FX (dust/splash/forest/rubble) plus slip debris burst.
export function spawnImpactFx(terrain, origin, dir, scale = 1.2) {
  if (!origin) return;
  const groundY = groundAt(origin.x, origin.z);
  spawnSurfaceFx('land', { x: origin.x, y: groundY, z: origin.z }, terrain, scale);
  spawnSlipFx(terrain, origin, dir, scale);
}

export function updateSlipFx(dt) {
  const list = rt.slipFx;
  if (!list || !list.length) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.age += dt;
    const u = p.age / p.life;
    if (u >= 1) {
      rt.smokeGroup.remove(p.mesh);
      p.mesh.material.dispose();
      list.splice(i, 1);
      continue;
    }
    p.vy -= dt * p.grav;
    p.mesh.position.x += p.vx * MECH_SCALE * dt;
    p.mesh.position.y += p.vy * MECH_SCALE * dt;
    p.mesh.position.z += p.vz * MECH_SCALE * dt;
    const floor = groundAt(p.mesh.position.x, p.mesh.position.z) + 0.03 * MECH_SCALE;
    if (p.mesh.position.y < floor) { p.mesh.position.y = floor; p.vy *= -0.15; }
    p.mesh.scale.addScalar(dt * p.grow * MECH_SCALE);
    p.mesh.material.opacity = 0.65 * (1 - u);
  }
}

export function clearSlipFx() {
  const list = rt.slipFx;
  if (!list) return;
  for (const p of list) {
    rt.smokeGroup?.remove(p.mesh);
    p.mesh.material.dispose();
  }
  list.length = 0;
}
