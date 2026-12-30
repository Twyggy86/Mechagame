import * as THREE from 'three';
import { HEAVY } from '../data/mechs.js';

// Detailed TomCat preview model. Pivot layout matches buildHeavy / makeLeg:
// root > pelvis > torso (twist) and legs { hip, knee, ankle }; arms hang from the torso.
// Visual armor stays inside the same rest-pose envelope so the animation pivots can drive it later.

export const PAINTS = {
  olive: { name: 'Olive two-tone', armor: '#6d7648', armor2: '#4a5232', accent: '#c07a2c', mark: '#e6d7a8' },
  desert: { name: 'Desert', armor: '#b08958', armor2: '#7d6240', accent: '#3e4c3a', mark: '#f0e2c4' },
  urban: { name: 'Urban grey', armor: '#6c7378', armor2: '#3c4348', accent: '#c45c2a', mark: '#d5dde2' },
};

function roundedBox(w, h, d, r = 0.05, bevelSeg = 2) {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  const hw = w / 2 - r, hh = h / 2 - r;
  const s = new THREE.Shape();
  s.moveTo(-hw, -h / 2);
  s.lineTo(hw, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -hh);
  s.lineTo(w / 2, hh);
  s.quadraticCurveTo(w / 2, h / 2, hw, h / 2);
  s.lineTo(-hw, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, hh);
  s.lineTo(-w / 2, -hh);
  s.quadraticCurveTo(-w / 2, -h / 2, -hw, -h / 2);
  const depth = Math.max(0.01, d - 2 * r);
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: bevelSeg, curveSegments: 3,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

function hash(n) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function makeCamo(paint) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = paint.armor;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = paint.armor2;
  for (let i = 0; i < 18; i++) {
    const x = hash(i + 1) * 256, y = hash(i + 9) * 256;
    g.beginPath();
    g.ellipse(x, y, 28 + hash(i + 3) * 36, 16 + hash(i + 5) * 22, hash(i) * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 0.18;
  g.fillStyle = '#1a1c16';
  for (let i = 0; i < 400; i++) g.fillRect(hash(i + 20) * 256, hash(i + 40) * 256, 2, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeRoughness() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = hash(x * 0.17 + y * 1.3) * 0.55 + hash(x * 1.7 + y * 0.31) * 0.45;
      const v = Math.floor(140 + n * 90);
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function matsFor(paintKey) {
  const paint = PAINTS[paintKey] || PAINTS.olive;
  const camo = makeCamo(paint);
  const rough = makeRoughness();
  const armor = new THREE.MeshPhysicalMaterial({
    map: camo, roughness: 0.62, metalness: 0.38, roughnessMap: rough,
    clearcoat: 0.22, clearcoatRoughness: 0.45, envMapIntensity: 0.85,
  });
  const armor2 = new THREE.MeshStandardMaterial({
    color: paint.armor2, roughness: 0.7, metalness: 0.32, roughnessMap: rough, envMapIntensity: 0.7,
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a9096, roughness: 0.32, metalness: 0.86, envMapIntensity: 1.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.55, metalness: 0.45 });
  const joint = new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.4, metalness: 0.7 });
  const accent = new THREE.MeshStandardMaterial({ color: paint.accent, roughness: 0.48, metalness: 0.25 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.92, metalness: 0.05 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x7ec8d4, roughness: 0.08, metalness: 0.05, transmission: 0.35, thickness: 0.2,
    transparent: true, opacity: 0.78, emissive: 0x145864, emissiveIntensity: 0.18, clearcoat: 1,
  });
  const lens = new THREE.MeshStandardMaterial({ color: 0xffb15a, emissive: 0xff7a22, emissiveIntensity: 2.4, roughness: 0.25, metalness: 0.1 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff4d2, emissive: 0xffe2a0, emissiveIntensity: 1.8, roughness: 0.3 });
  const vent = new THREE.MeshStandardMaterial({ color: 0xff6a22, emissive: 0xff4a10, emissiveIntensity: 0.85, roughness: 0.4, metalness: 0.3 });
  return { armor, armor2, metal, dark, joint, accent, rubber, glass, lens, lamp, vent, camo, rough, paint };
}

function add(parent, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function cyl(rt, rb, h, seg = 16) { return new THREE.CylinderGeometry(rt, rb, h, seg); }

function aimY(mesh, from, to) {
  const dir = new THREE.Vector3().subVectors(to, from);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  mesh.scale.y = dir.length();
}

function piston(parent, a, b, r, mats) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const barrel = new THREE.Mesh(cyl(r, r, 1, 10), mats.metal);
  aimY(barrel, A, A.clone().lerp(B, 0.62));
  barrel.castShadow = true;
  parent.add(barrel);
  const rod = new THREE.Mesh(cyl(r * 0.45, r * 0.45, 1, 8), mats.joint);
  aimY(rod, A.clone().lerp(B, 0.45), B);
  rod.castShadow = true;
  parent.add(rod);
}

function rivets(parent, positions, mat) {
  const geo = new THREE.SphereGeometry(0.028, 6, 4);
  const inst = new THREE.InstancedMesh(geo, mat, positions.length);
  const dummy = new THREE.Object3D();
  positions.forEach((p, i) => {
    dummy.position.set(p[0], p[1], p[2]);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.castShadow = true;
  parent.add(inst);
}

function stripe(parent, mats, pos, rot, w, h) {
  add(parent, roundedBox(w, h, 0.03, 0.008, 1), mats.accent, pos, rot);
  add(parent, roundedBox(w * 0.42, h, 0.034, 0.006, 1), mats.dark, [pos[0], pos[1], pos[2] + 0.002], rot);
}

function buildLeg(pelvis, s, cfg, mats) {
  const hip = new THREE.Group();
  hip.name = s < 0 ? 'hipL' : 'hipR';
  hip.position.set(s * cfg.hipX, 0, 0);
  pelvis.add(hip);
  const H = [0, 0], K = cfg.knee, A = cfg.ankle;
  const P3 = (q) => [0, q[0], q[1]];

  add(hip, cyl(cfg.hipR, cfg.hipR, cfg.thighW * 1.05, 16), mats.joint, [0, 0, 0], [0, 0, Math.PI / 2]);
  add(hip, cyl(cfg.hipR * 0.48, cfg.hipR * 0.48, cfg.thighW * 1.12, 12), mats.metal, [0, 0, 0], [0, 0, Math.PI / 2]);
  const thigh = new THREE.Mesh(roundedBox(cfg.thighW, Math.hypot(K[0], K[1]) * 0.92, cfg.thighD, 0.06), mats.armor);
  const thighDir = new THREE.Vector3(0, K[0], K[1]).normalize();
  thigh.position.set(0, K[0] * 0.5, K[1] * 0.5);
  thigh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), thighDir);
  thigh.castShadow = thigh.receiveShadow = true;
  hip.add(thigh);
  add(hip, roundedBox(cfg.thighW * 0.78, Math.hypot(K[0], K[1]) * 0.55, 0.1, 0.03), mats.armor2,
    [s * cfg.thighW * 0.42, K[0] * 0.48, K[1] * 0.48 + 0.08], [Math.atan2(-K[1], -K[0]), 0, 0]);
  piston(hip, [s * 0.22, -0.1, 0.22], [s * 0.16, K[0] + 0.18, K[1] + 0.16], 0.07, mats);
  piston(hip, [-s * 0.18, -0.06, -0.2], [-s * 0.12, K[0] + 0.22, K[1] - 0.02], 0.055, mats);
  rivets(hip, [
    [s * 0.28, -0.25, 0.28], [s * 0.28, -0.55, 0.05], [s * 0.28, -0.85, -0.22],
  ], mats.metal);

  const knee = new THREE.Group();
  knee.name = s < 0 ? 'kneeL' : 'kneeR';
  knee.position.set(...P3(K));
  hip.add(knee);
  add(knee, cyl(cfg.kneeR, cfg.kneeR, cfg.thighW * 1.08, 16), mats.joint, [0, 0, 0], [0, 0, Math.PI / 2]);
  add(knee, cyl(cfg.kneeR * 0.46, cfg.kneeR * 0.46, cfg.thighW * 1.14, 12), mats.metal, [0, 0, 0], [0, 0, Math.PI / 2]);
  add(knee, roundedBox(cfg.thighW * 0.95, cfg.kneeR * 1.45, cfg.kneeR * 0.85, 0.04), mats.armor2, [0, cfg.kneeR * 0.15, -cfg.kneeR * 0.85]);

  const Arel = [A[0] - K[0], A[1] - K[1]];
  const shinLen = Math.hypot(Arel[0], Arel[1]);
  const shin = new THREE.Mesh(roundedBox(cfg.shinW, shinLen * 0.9, cfg.shinD, 0.05), mats.armor);
  shin.position.set(0, Arel[0] * 0.5, Arel[1] * 0.5);
  shin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, Arel[0], Arel[1]).normalize());
  shin.castShadow = shin.receiveShadow = true;
  knee.add(shin);
  add(knee, roundedBox(cfg.shinW * 0.82, shinLen * 0.5, 0.09, 0.025), mats.armor2,
    [s * cfg.shinW * 0.42, Arel[0] * 0.52, Arel[1] * 0.52 + 0.06]);
  stripe(knee, mats, [0, Arel[0] * 0.62, Arel[1] * 0.62 + cfg.shinD * 0.48], [Math.atan2(-Arel[1], -Arel[0]), 0, 0], cfg.shinW * 0.9, 0.08);
  piston(knee, [s * 0.12, -0.05, -0.12], [s * 0.08, Arel[0] + 0.12, Arel[1] - 0.08], 0.045, mats);
  for (let i = 0; i < 4; i++) {
    add(knee, roundedBox(0.04, 0.16, 0.08, 0.01, 1), mats.dark, [s * cfg.shinW * 0.52, Arel[0] * (0.28 + i * 0.12), Arel[1] * (0.28 + i * 0.12)]);
  }

  const ankle = new THREE.Group();
  ankle.name = s < 0 ? 'ankleL' : 'ankleR';
  ankle.position.set(0, Arel[0], Arel[1]);
  knee.add(ankle);
  const fy = cfg.ankleH;
  add(ankle, cyl(cfg.ankleR, cfg.ankleR, cfg.shinW * 1.08, 14), mats.joint, [0, 0, 0], [0, 0, Math.PI / 2]);
  add(ankle, roundedBox(cfg.shinW * 0.88, fy * 0.85, cfg.shinD * 0.75, 0.04), mats.armor, [0, -fy * 0.42, 0.02]);
  const footY = -fy + 0.04;
  add(ankle, roundedBox(cfg.footW, 0.2, cfg.footL, 0.04), mats.armor2, [0, footY + 0.1, cfg.footL * 0.06]);
  for (const [tx, tz, ry, tl] of cfg.toes) {
    add(ankle, roundedBox(cfg.toeW * 1.05, 0.18, tl * 1.05, 0.03), mats.armor, [tx, footY + 0.09, tz + 0.04], [0, ry, 0]);
    add(ankle, roundedBox(cfg.toeW * 0.78, 0.1, 0.2, 0.02, 1), mats.dark,
      [tx + Math.sin(ry) * tl * 0.55, footY + 0.06, tz + Math.cos(ry) * tl * 0.58], [0.4, ry, 0]);
    add(ankle, cyl(0.035, 0.035, cfg.toeW * 0.7, 8), mats.metal, [tx, footY + 0.12, tz - tl * 0.15], [0, 0, Math.PI / 2]);
  }
  add(ankle, roundedBox(cfg.toeW * 0.95, 0.16, cfg.heelL * 1.15, 0.03), mats.armor, [0, footY + 0.08, -cfg.footL * 0.48 - cfg.heelL * 0.42]);
  add(ankle, roundedBox(cfg.toeW * 0.62, 0.1, 0.22, 0.02, 1), mats.dark, [0, footY + 0.06, -cfg.footL * 0.48 - cfg.heelL * 1.05], [0.45, Math.PI, 0]);

  const L1 = Math.hypot(K[0] - H[0], K[1] - H[1]);
  const L2 = Math.hypot(A[0] - K[0], A[1] - K[1]);
  return {
    hip, knee, ankle, side: s, H, K, A, L1, L2, ankleH: fy,
    a1: Math.atan2(K[1] - H[1], -(K[0] - H[0])),
    a2: Math.atan2(A[1] - K[1], -(A[0] - K[0])),
  };
}

function buildArm(torso, s, mats, kind) {
  const sh = new THREE.Group();
  sh.name = s < 0 ? 'armL' : 'armR';
  sh.position.set(s * 1.34, 0.38, -0.28);
  torso.add(sh);
  add(sh, new THREE.SphereGeometry(0.32, 14, 10), mats.joint);
  add(sh, roundedBox(0.5, 0.56, 0.7, 0.07), mats.armor2, [s * 0.16, 0.02, -0.02]);
  add(sh, roundedBox(0.54, 0.14, 0.56, 0.04), mats.armor, [s * 0.16, 0.34, -0.04]);
  add(sh, roundedBox(0.36, 0.78, 0.4, 0.05), mats.armor, [s * 0.17, -0.54, -0.03]);
  add(sh, roundedBox(0.1, 0.5, 0.26, 0.025), mats.armor2, [s * 0.36, -0.5, -0.02]);
  piston(sh, [s * 0.02, -0.2, 0.16], [s * 0.04, -0.78, 0.1], 0.04, mats);
  add(sh, cyl(0.22, 0.22, 0.4, 14), mats.joint, [s * 0.18, -0.94, -0.04], [0, 0, Math.PI / 2]);
  add(sh, cyl(0.1, 0.1, 0.44, 12), mats.metal, [s * 0.18, -0.94, -0.04], [0, 0, Math.PI / 2]);
  add(sh, roundedBox(0.62, 0.56, 1.35, 0.07), mats.armor, [s * 0.16, -0.9, 0.62]);
  add(sh, roundedBox(0.5, 0.42, 0.28, 0.05), mats.armor2, [s * 0.16, -0.9, 1.38]);
  stripe(sh, mats, [s * 0.16, -0.6, 0.55], [0, 0, 0], 0.5, 0.06);
  rivets(sh, [[s * 0.42, -0.78, 0.3], [s * 0.42, -0.78, 0.7], [s * 0.42, -1.05, 0.5]], mats.metal);

  if (kind === 'laser') {
    for (const ox of [-0.13, 0.15]) {
      add(sh, cyl(0.09, 0.11, 0.7, 14), mats.metal, [s * 0.16 + ox, -0.86, 1.85], [Math.PI / 2, 0, 0]);
      add(sh, cyl(0.12, 0.12, 0.08, 14), mats.dark, [s * 0.16 + ox, -0.86, 2.2], [Math.PI / 2, 0, 0]);
      add(sh, new THREE.CircleGeometry(0.07, 16), mats.lens, [s * 0.16 + ox, -0.86, 2.25]);
    }
    add(sh, roundedBox(0.46, 0.16, 0.22, 0.03), mats.dark, [s * 0.16, -0.7, 1.55]);
  } else {
    add(sh, cyl(0.16, 0.18, 0.55, 16), mats.joint, [s * 0.16, -0.9, 1.62], [Math.PI / 2, 0, 0]);
    add(sh, cyl(0.11, 0.12, 1.15, 16), mats.metal, [s * 0.16, -0.9, 2.35], [Math.PI / 2, 0, 0]);
  add(sh, cyl(0.17, 0.17, 0.32, 16), mats.dark, [s * 0.16, -0.9, 2.98], [Math.PI / 2, 0, 0]);
  add(sh, cyl(0.075, 0.075, 0.34, 12), mats.rubber, [s * 0.16, -0.9, 3.0], [Math.PI / 2, 0, 0]);
  for (const a of [0.4, 1.2, 2.0, 2.8, 3.6, 4.4, 5.2, 6.0]) {
    add(sh, roundedBox(0.06, 0.06, 0.2, 0.012, 1), mats.metal,
      [s * 0.16 + Math.cos(a) * 0.16, -0.9 + Math.sin(a) * 0.16, 2.98]);
  }
  }
  return sh;
}

function launcher(torso, s, mats) {
  const pod = new THREE.Group();
  pod.position.set(s * 0.95, 1.48, -0.48);
  pod.rotation.set(-0.12, s * 0.04, s * -0.03);
  torso.add(pod);
  add(pod, roundedBox(1.02, 0.82, 1.45, 0.07), mats.armor);
  add(pod, roundedBox(1.06, 0.16, 1.15, 0.04), mats.armor2, [0, 0.46, -0.08]);
  add(pod, roundedBox(0.9, 0.7, 0.08, 0.03), mats.dark, [0, 0, 0.74]);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const x = (c - 1.5) * 0.2, y = (r - 1) * 0.2;
    add(pod, cyl(0.07, 0.07, 0.12, 12), mats.joint, [x, y, 0.78], [Math.PI / 2, 0, 0]);
    add(pod, cyl(0.04, 0.04, 0.13, 10), mats.rubber, [x, y, 0.8], [Math.PI / 2, 0, 0]);
  }
  // hatch cover, hinged up a little so the tubes stay visible
  add(pod, roundedBox(0.92, 0.06, 0.55, 0.02), mats.armor2, [0, 0.62, 0.18], [-1.25, 0, 0]);
  add(pod, roundedBox(0.08, 0.08, 0.7, 0.02, 1), mats.joint, [s * 0.42, 0.42, 0.1]);
  add(pod, roundedBox(0.84, 0.62, 0.08, 0.03), mats.armor2, [0, -0.02, -0.74]);
  for (let i = 0; i < 5; i++) add(pod, roundedBox(0.7, 0.025, 0.04, 0.006, 1), mats.dark, [0, -0.22 + i * 0.1, -0.79]);
  stripe(pod, mats, [s * 0.52, 0.1, 0.2], [0, Math.PI / 2, 0], 0.7, 0.07);
  rivets(pod, [[-0.4, 0.32, 0.7], [0.4, 0.32, 0.7], [-0.4, -0.32, 0.7], [0.4, -0.32, 0.7]], mats.metal);
}

export function buildTomcatHD(paintKey = 'olive') {
  const mats = matsFor(paintKey);
  const root = new THREE.Group();
  root.name = 'tomcatHD';
  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.y = HEAVY.pelvisY;
  root.add(pelvis);

  add(pelvis, roundedBox(1.55, 0.58, 1.15, 0.08), mats.armor2, [0, 0.02, 0]);
  add(pelvis, roundedBox(1.05, 0.36, 0.55, 0.06), mats.armor, [0, -0.08, 0.52], [0.25, 0, 0]);
  add(pelvis, cyl(0.42, 0.52, 0.5, 16), mats.joint, [0, 0.4, 0]);
  add(pelvis, roundedBox(0.55, 0.32, 0.42, 0.05), mats.dark, [0, -0.22, -0.42]);
  rivets(pelvis, [[-0.6, 0.22, 0.5], [0.6, 0.22, 0.5], [-0.6, -0.16, 0.5], [0.6, -0.16, 0.5]], mats.metal);

  const legs = [-1, 1].map(s => buildLeg(pelvis, s, HEAVY.legs, mats));

  const torso = new THREE.Group();
  torso.name = 'torso';
  torso.position.y = HEAVY.torsoY;
  pelvis.add(torso);

  add(torso, cyl(0.4, 0.48, 0.36, 16), mats.joint, [0, -0.26, 0]);
  add(torso, roundedBox(1.85, 0.92, 1.5, 0.1), mats.armor, [0, 0.22, -0.1], [-0.06, 0, 0]);
  add(torso, roundedBox(2.1, 0.36, 1.2, 0.08), mats.armor2, [0, 0.62, -0.26]);
  for (const s of [-1, 1]) {
    add(torso, roundedBox(0.4, 0.74, 1.2, 0.06), mats.armor2, [s * 1.02, 0.18, -0.16], [0, s * 0.16, s * 0.06]);
    add(torso, roundedBox(0.28, 0.42, 0.55, 0.05), mats.armor, [s * 1.14, 0.4, 0.28], [0, s * 0.3, 0]);
    for (let i = 0; i < 4; i++) add(torso, roundedBox(0.04, 0.28, 0.08, 0.008, 1), mats.dark, [s * 1.24, 0.16, -0.45 + i * 0.16]);
  }
  // forward nose and canopy
  add(torso, roundedBox(1.15, 0.7, 0.75, 0.09), mats.armor, [0, 0.14, 0.62], [-0.1, 0, 0]);
  add(torso, cyl(0.5, 0.58, 0.7, 18), mats.armor, [0, 0.12, 1.12], [Math.PI / 2 - 0.14, 0, 0]);
  const canopy = add(torso, new THREE.SphereGeometry(0.4, 20, 14), mats.glass, [0, 0.24, 1.42], [-0.32, 0, 0], [1.05, 0.62, 0.82]);
  canopy.castShadow = false;
  add(torso, new THREE.TorusGeometry(0.4, 0.035, 8, 20), mats.dark, [0, 0.28, 1.38], [Math.PI / 2 - 0.35, 0, 0], [1.12, 0.9, 0.7]);
  add(torso, roundedBox(0.03, 0.36, 0.03, 0.008, 1), mats.dark, [0, 0.26, 1.7], [-0.35, 0, 0]);
  add(torso, roundedBox(0.5, 0.025, 0.03, 0.006, 1), mats.dark, [0, 0.3, 1.72], [-0.35, 0, 0]);
  // searchlight and antenna
  add(torso, cyl(0.07, 0.08, 0.1, 12), mats.dark, [0.42, 0.42, 1.15], [Math.PI / 2, 0, 0]);
  add(torso, new THREE.CircleGeometry(0.055, 12), mats.lamp, [0.42, 0.42, 1.21]);
  add(torso, cyl(0.015, 0.02, 0.7, 8), mats.metal, [-0.55, 1.15, -0.85]);
  add(torso, new THREE.SphereGeometry(0.035, 8, 6), mats.accent, [-0.55, 1.5, -0.85]);
  // rear plate, exhausts, grilles
  add(torso, roundedBox(1.48, 0.66, 0.16, 0.04), mats.armor2, [0, 0.26, -0.96]);
  for (const s of [-1, 1]) {
    add(torso, cyl(0.15, 0.18, 0.22, 14), mats.dark, [s * 0.42, 0.3, -1.1], [Math.PI / 2, 0, 0]);
    add(torso, cyl(0.08, 0.08, 0.16, 12), mats.vent, [s * 0.42, 0.3, -1.18], [Math.PI / 2, 0, 0]);
  }
  for (let i = 0; i < 6; i++) add(torso, roundedBox(0.9, 0.025, 0.04, 0.006, 1), mats.dark, [0, 0.08 + i * 0.08, -1.05]);
  // unit marking plate
  add(torso, roundedBox(0.42, 0.16, 0.03, 0.01, 1), mats.armor2, [0, 0.02, 0.98], [-0.15, 0, 0]);
  rivets(torso, [
    [-0.7, 0.55, 0.55], [0.7, 0.55, 0.55], [-0.75, 0.05, 0.62], [0.75, 0.05, 0.62],
    [-0.5, 0.7, -0.7], [0.5, 0.7, -0.7],
  ], mats.metal);

  launcher(torso, -1, mats);
  launcher(torso, 1, mats);
  add(torso, roundedBox(0.46, 0.2, 0.42, 0.04), mats.armor2, [0, 1.02, -0.48]);

  const arms = {
    [-1]: buildArm(torso, -1, mats, 'laser'),
    [1]: buildArm(torso, 1, mats, 'cannon'),
  };

  root.userData.mats = mats;
  root.userData.paint = paintKey;
  return { root, pelvis, torso, legs, arms, pelvisY: HEAVY.pelvisY, mats };
}

export function countTriangles(root) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    n += tris * (o.isInstancedMesh ? o.count : 1);
  });
  return Math.round(n);
}
