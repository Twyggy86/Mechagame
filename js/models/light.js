import * as THREE from 'three';
import { LIGHT, PAL } from '../data/mechs.js';
import { makeLeg } from './legs.js';
import { Part, applyMissingArm, box, chamferBox, cyl, sph, wedge } from './parts.js';

// ---------- LIGHT (inspired by Shadow Cat) ----------
export function buildLight(damage) {
  const P = PAL.light;
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.32 });
  const glowMat = new THREE.MeshStandardMaterial({ color: P.glow, emissive: P.glow, emissiveIntensity: 1.8, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x123844, emissive: 0x22a8cc, emissiveIntensity: 0.6, flatShading: true, roughness: 0.15, metalness: 0.7 });

  const pelvisY = LIGHT.pelvisY;
  const pelvis = new THREE.Group(); pelvis.position.y = pelvisY; root.add(pelvis);
  { const p = new Part();
    p.add(chamferBox(1.05, 0.45, 0.85, 0.1), P.armor2, [0, 0, 0]);
    p.add(wedge(0.7, 0.4, 0.5, 0.6), P.armor, [0, -0.1, 0.45]);
    p.add(cyl(0.32, 0.38, 0.5, 8), P.joint, [0, 0.32, 0]);
    pelvis.add(p.build(mat)); }

  const legs = [-1, 1].map(s => makeLeg(pelvis, s, LIGHT.legs, P, mat));

  const torso = new THREE.Group(); torso.position.y = LIGHT.torsoY; pelvis.add(torso);
  { const p = new Part();
    // compact, forward-leaning torso
    p.add(chamferBox(1.35, 0.95, 1.15, 0.16), P.armor, [0, 0.34, -0.12], [0.12, 0, 0]);
    p.add(chamferBox(1.55, 0.32, 0.95, 0.1), P.armor2, [0, 0.82, -0.28], [0.08, 0, 0]);
    // angled side torsos with intakes
    for (const s of [-1, 1]) {
      p.add(chamferBox(0.32, 0.72, 0.95, 0.08), P.armor2, [s * 0.78, 0.36, -0.08], [0.1, s * 0.22, 0]);
      p.add(chamferBox(0.18, 0.5, 0.1, 0.03), P.dark, [s * 0.62, 0.48, 0.48], [0.15, 0, 0]);
      for (let i = 0; i < 3; i++) p.add(box(0.2, 0.035, 0.035), P.metal, [s * 0.62, 0.32 + i * 0.14, 0.54]);
    }
    // sloped rear engine / jump-jet deck
    p.add(wedge(1.05, 0.55, 0.55, 1, 0.7), P.rear, [0, 0.55, -0.78], [-0.45, 0, 0]);
    for (const s of [-1, 1]) p.add(chamferBox(0.24, 0.42, 0.28, 0.04), P.dark, [s * 0.34, 0.72, -0.95], [-0.55, 0, 0]);
    p.add(chamferBox(0.5, 0.1, 0.55, 0.03), P.armor2, [0, 1.02, -0.32]);
    torso.add(p.build(mat));

    // sleek forward-sloping beak cockpit, longer and more pointed
    const c = new Part();
    c.add(chamferBox(0.68, 0.52, 0.62, 0.1), P.armor2, [0, 0.3, 0.58], [0.22, 0, 0]);
    c.add(wedge(0.6, 0.46, 0.85, 0.38, 1), P.armor, [0, 0.14, 1.28], [0.38, 0, 0]);
    c.add(wedge(0.34, 0.18, 0.42, 0.32), P.armor2, [0, -0.12, 1.68], [0.5, 0, 0]);
    torso.add(c.build(mat));
    // thin canopy plate lying flush on the beak's sloped upper surface
    const v = new THREE.Mesh(wedge(0.34, 0.03, 0.42, 0.64), glassMat);
    v.position.set(0, 0.278, 1.363); v.rotation.x = 0.546; torso.add(v);
    const slit = new THREE.Mesh(box(0.028, 0.18, 0.02), glowMat); slit.position.set(0, 0.298, 1.375); slit.rotation.x = 2.117; torso.add(slit);
  }

  const arms = {};
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 1.02, 0.55, -0.22); torso.add(sh);
    const p = new Part();
    p.add(cyl(0.26, 0.26, 0.28, 10), P.joint, [s * 0.02, 0, 0], [0, 0, Math.PI / 2]);
    p.add(cyl(0.13, 0.13, 0.32, 8), P.metal, [s * 0.02, 0, 0], [0, 0, Math.PI / 2]);
    p.add(chamferBox(0.36, 0.38, 0.5, 0.08), P.armor2, [s * 0.16, 0.02, -0.02]);
    // upper arm hangs down, offset outward so it reads from the side
    p.seg([s * 0.16, -0.12, 0.0], [s * 0.18, -0.78, -0.04], 0.24, 0.28, P.armor2, undefined, -0.02);
    p.add(sph(0.15, 8), P.joint, [s * 0.18, -0.8, -0.02]);
    if (s === 1) {
      // gauss forearm from the low elbow, forward, not from the shoulder
      p.add(chamferBox(0.34, 0.36, 1.05, 0.07), P.armor, [s * 0.18, -0.78, 0.5]);
      p.add(chamferBox(0.24, 0.26, 0.3, 0.05), P.armor2, [s * 0.18, -0.78, 1.12]);
      p.add(cyl(0.1, 0.12, 1.25, 8), P.metal, [s * 0.18, -0.76, 1.82], [Math.PI / 2, 0, 0]);
      p.add(cyl(0.14, 0.14, 0.12, 8), P.dark, [s * 0.18, -0.76, 2.42], [Math.PI / 2, 0, 0]);
      p.add(cyl(0.075, 0.075, 0.07, 8), 0x0c0c0c, [s * 0.18, -0.76, 2.5], [Math.PI / 2, 0, 0]);
      p.add(chamferBox(0.14, 0.1, 0.62, 0.03), P.accent, [s * 0.18, -0.58, 0.46]);
    } else {
      p.add(chamferBox(0.4, 0.4, 1.0, 0.08), P.armor, [s * 0.18, -0.78, 0.46]);
      p.add(wedge(0.34, 0.34, 0.18, 0.8), P.armor2, [s * 0.18, -0.78, 1.04]);
      p.add(chamferBox(0.3, 0.3, 0.05, 0.03), P.dark, [s * 0.18, -0.78, 1.14]);
      for (const t of [-1, 1]) {
        p.add(cyl(0.055, 0.065, 0.36, 6), P.metal, [s * 0.18 + t * 0.085, -0.78, 1.32], [Math.PI / 2, 0, 0]);
        p.add(cyl(0.032, 0.032, 0.38, 6), P.glow, [s * 0.18 + t * 0.085, -0.78, 1.33], [Math.PI / 2, 0, 0]);
      }
      p.add(chamferBox(0.42, 0.065, 0.62, 0.02), P.accent, [s * 0.18, -0.56, 0.42]);
      for (let i = 0; i < 3; i++) p.add(box(0.03, 0.18, 0.055), P.dark, [s * 0.39, -0.8, 0.22 + i * 0.15]);
    }
    sh.add(p.build(mat));
    arms[s] = sh;
  }
  if (damage) applyMissingArm(arms[-1], torso, -1, P, mat, glowMat, 1.02);
  return { root, pelvis, torso, legs, arms, pelvisY };
}
