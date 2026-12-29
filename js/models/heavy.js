import * as THREE from 'three';
import { HEAVY, PAL } from '../data/mechs.js';
import { makeLeg } from './legs.js';
import { Part, applyMissingArm, box, chamferBox, cyl, sph, wedge } from './parts.js';

// ---------- HEAVY (inspired by Mad Cat Mk II) ----------
export function buildHeavy(damage) {
  const P = PAL.heavy;
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.72, metalness: 0.25 });
  const glowMat = new THREE.MeshStandardMaterial({ color: P.glow, emissive: P.glow, emissiveIntensity: 1.6, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1f5560, emissive: 0x2a8f9c, emissiveIntensity: 0.45, flatShading: true, roughness: 0.15, metalness: 0.7 });

  const pelvisY = HEAVY.pelvisY;
  const pelvis = new THREE.Group(); pelvis.position.y = pelvisY; root.add(pelvis);
  { const p = new Part();
    p.add(chamferBox(1.55, 0.6, 1.15, 0.12), P.armor2, [0, 0.02, 0]);
    p.add(wedge(1.1, 0.5, 0.7, 0.7), P.armor, [0, -0.12, 0.55], [0.2, 0, 0]);
    p.add(cyl(0.45, 0.55, 0.55, 8), P.joint, [0, 0.42, 0]);
    p.add(chamferBox(0.6, 0.4, 0.5), P.dark, [0, -0.25, -0.45]);
    pelvis.add(p.build(mat)); }

  const legs = [-1, 1].map(s => makeLeg(pelvis, s, HEAVY.legs, P, mat));

  const torso = new THREE.Group(); torso.position.y = HEAVY.torsoY; pelvis.add(torso);
  { const p = new Part();
    // compact waist into the pelvis
    p.add(cyl(0.42, 0.5, 0.4, 8), P.joint, [0, -0.28, 0]);
    // main hull, broad but not a flat box
    p.add(chamferBox(1.85, 0.95, 1.55, 0.2), P.armor, [0, 0.22, -0.12]);
    p.add(chamferBox(2.15, 0.42, 1.25, 0.14), P.armor2, [0, 0.62, -0.28]);
    // faceted side torsos
    for (const s of [-1, 1]) {
      p.add(chamferBox(0.42, 0.78, 1.25, 0.1), P.armor2, [s * 1.02, 0.18, -0.18], [0, s * 0.18, s * 0.08]);
      p.add(wedge(0.28, 0.55, 0.7, 0.55), P.armor, [s * 1.12, 0.42, 0.28], [0, s * 0.35, 0]);
    }
    // aircraft-style rounded nose projecting forward from the center torso
    p.add(chamferBox(1.2, 0.78, 0.8, 0.18), P.armor, [0, 0.16, 0.62], [-0.08, 0, 0]);
    p.add(cyl(0.52, 0.62, 0.85, 10), P.armor, [0, 0.14, 1.15], [Math.PI / 2 - 0.12, 0, 0]);
    p.add(sph(0.5, 10), P.armor, [0, 0.08, 1.55], [0, 0, 0], [1.05, 0.72, 0.85]);
    p.add(wedge(0.7, 0.28, 0.36, 0.5), P.armor2, [0, -0.18, 1.62], [0.4, 0, 0]);
    // rear armor + exhausts
    p.add(chamferBox(1.5, 0.7, 0.22, 0.06), P.rear, [0, 0.26, -0.98]);
    for (const s of [-1, 1]) {
      p.add(cyl(0.16, 0.2, 0.3, 8), P.dark, [s * 0.42, 0.3, -1.14], [Math.PI / 2, 0, 0]);
      p.add(cyl(0.09, 0.09, 0.32, 8), 0x111111, [s * 0.42, 0.3, -1.15], [Math.PI / 2, 0, 0]);
    }
    torso.add(p.build(mat));

    // rounded cockpit canopy set into the nose, not buried under the missile pods
    const g = new THREE.Mesh(sph(0.48, 12), glassMat);
    g.scale.set(1.2, 0.78, 1.05); g.position.set(0, 0.26, 1.48); g.rotation.x = -0.28; torso.add(g);
    const rim = new Part();
    rim.add(new THREE.TorusGeometry(0.42, 0.045, 5, 14).toNonIndexed(), P.dark, [0, 0.28, 1.4], [Math.PI / 2 - 0.35, 0, 0], [1.15, 0.95, 0.7]);
    rim.add(box(0.03, 0.4, 0.03), P.dark, [0, 0.26, 1.72], [-0.35, 0, 0]);
    rim.add(box(0.55, 0.028, 0.03), P.dark, [0, 0.3, 1.74], [-0.35, 0, 0]);
    torso.add(rim.build(mat));
  }

  // twin boxy missile pods, set back and above the shoulders so the nose stays visible
  { const p = new Part();
    for (const s of [-1, 1]) {
      p.add(chamferBox(0.34, 0.48, 0.5, 0.07), P.joint, [s * 0.62, 0.95, -0.55]);
      p.add(chamferBox(0.46, 0.22, 0.7, 0.05), P.armor2, [s * 0.7, 1.12, -0.5]);
      p.add(chamferBox(1.02, 0.82, 1.45, 0.16), P.armor, [s * 0.95, 1.48, -0.48], [-0.12, s * 0.04, s * -0.03]);
      p.add(chamferBox(1.06, 0.22, 1.1, 0.07), P.armor2, [s * 0.95, 1.9, -0.58], [-0.12, s * 0.04, 0]);
      // Inner missile face and tubes share the outer housing transform, so they stay
      // centered on its front and tilted at exactly the same angle.
      const podPos = [s * 0.95, 1.48, -0.48];
      const podRot = [-0.12, s * 0.04, s * -0.03];
      const podQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(...podRot));
      const podPoint = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyQuaternion(podQ).add(new THREE.Vector3(...podPos)).toArray();
      const podEuler = (lx, ly, lz) => {
        const q = podQ.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(lx, ly, lz)));
        const e = new THREE.Euler().setFromQuaternion(q);
        return [e.x, e.y, e.z];
      };
      // Housing front is at local z = 0.725. Seat the dark face just in front of it, centered.
      const faceDepth = 0.1;
      const faceZ = 0.725 + 0.004 + faceDepth / 2;
      p.add(chamferBox(0.88, 0.68, faceDepth, 0.05), P.dark, podPoint(0, 0, faceZ), podRot);
      const faceFront = faceZ + faceDepth / 2;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const broken = damage && s === -1 && (r + c === 2);
        const lx = (c - 1) * 0.25, ly = (r - 1) * 0.2;
        p.add(cyl(0.085, 0.085, 0.1, 6), broken ? 0x0d0d0d : P.metal,
          podPoint(lx, ly, faceFront), podEuler(Math.PI / 2, 0, 0));
        if (!broken) p.add(cyl(0.045, 0.045, 0.11, 6), 0x1a1a1a,
          podPoint(lx, ly, faceFront + 0.01), podEuler(Math.PI / 2, 0, 0));
      }
      p.add(chamferBox(0.06, 0.4, 0.8, 0.02), P.armor2, [s * 1.48, 1.46, -0.52]);
      p.add(chamferBox(0.82, 0.62, 0.1, 0.04), P.rear, [s * 0.95, 1.44, -1.22]);
    }
    p.add(chamferBox(0.48, 0.24, 0.48, 0.05), P.armor2, [0, 1.02, -0.48]);
    torso.add(p.build(mat));
  }

  const arms = {};
  for (const s of [-1, 1]) {
    // shoulder on the side of the torso, slightly back
    const sh = new THREE.Group(); sh.position.set(s * 1.34, 0.38, -0.28); torso.add(sh);
    const p = new Part();
    p.add(sph(0.34, 8), P.joint, [0, 0, 0]);
    p.add(chamferBox(0.5, 0.58, 0.72, 0.12), P.armor2, [s * 0.16, 0.02, -0.02]);
    p.add(chamferBox(0.54, 0.16, 0.58, 0.05), P.armor, [s * 0.16, 0.34, -0.04]);
    // upper arm drops almost straight down, set outward so the side view shows it
    p.seg([s * 0.16, -0.16, 0.0], [s * 0.18, -0.92, -0.06], 0.34, 0.38, P.armor2, undefined, -0.02);
    p.add(chamferBox(0.12, 0.55, 0.28, 0.03), P.armor, [s * 0.36, -0.52, -0.02]);
    // low elbow beside the lower torso / waist
    p.add(cyl(0.23, 0.23, 0.42, 10), P.joint, [s * 0.18, -0.94, -0.04], [0, 0, Math.PI / 2]);
    p.add(cyl(0.11, 0.11, 0.46, 8), P.metal, [s * 0.18, -0.94, -0.04], [0, 0, Math.PI / 2]);
    // lower-slung weapon forearm starts at the elbow and runs forward, close to the body
    p.add(chamferBox(0.64, 0.58, 1.45, 0.11), P.armor, [s * 0.16, -0.9, 0.68]);
    p.add(wedge(0.54, 0.48, 0.24, 0.82), P.armor2, [s * 0.16, -0.9, 1.48]);
    p.add(chamferBox(0.5, 0.44, 0.08, 0.04), P.dark, [s * 0.16, -0.9, 1.6]);
    p.add(cyl(0.115, 0.13, 0.72, 8), P.metal, [s * 0.16 - 0.13, -0.78, 1.92], [Math.PI / 2, 0, 0]);
    p.add(cyl(0.145, 0.145, 0.11, 8), P.dark, [s * 0.16 - 0.13, -0.78, 2.26], [Math.PI / 2, 0, 0]);
    p.add(cyl(0.085, 0.095, 0.55, 8), P.metal, [s * 0.16 + 0.15, -1.04, 1.84], [Math.PI / 2, 0, 0]);
    p.add(cyl(0.11, 0.11, 0.09, 8), P.dark, [s * 0.16 + 0.15, -1.04, 2.1], [Math.PI / 2, 0, 0]);
    p.add(chamferBox(0.66, 0.07, 0.95, 0.02), P.accent, [s * 0.16, -0.59, 0.62]);
    for (let i = 0; i < 4; i++) p.add(box(0.03, 0.22, 0.06), P.dark, [s * 0.49, -0.9, 0.35 + i * 0.16]);
    if (damage) p.add(chamferBox(0.24, 0.045, 0.4, 0.01), 0x23201c, [s * 0.16 + 0.1, -0.59, 0.95]);
    sh.add(p.build(mat));
    arms[s] = sh;
  }
  if (damage) applyMissingArm(arms[-1], torso, -1, P, mat, glowMat, 1.34);
  return { root, pelvis, torso, legs, arms, pelvisY };
}
