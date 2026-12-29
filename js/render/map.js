import * as THREE from 'three';
import { R, hexToWorld, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { hexes, topY } from '../core/world.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const TOP_COLORS = {
  plain: [0x6f7d4c, 0x778454, 0x687646],
  forest: [0x4d6638, 0x526b3b],
  rubble: [0x7b746a, 0x736d64],
  water: [0x2f6f8f, 0x2c6a8a],
  rock: [0x6a6660, 0x625e59],
  building: [0x6d6a66, 0x66635f],
};
const SIDE_COLORS = [0x5a4a38, 0x6a5640, 0x77624a];

const hexGeoCache = {};
function prism(radius, h) {
  const k = radius.toFixed(3) + '_' + h.toFixed(3);
  if (!hexGeoCache[k]) hexGeoCache[k] = new THREE.CylinderGeometry(radius, radius, h, 6);
  return hexGeoCache[k];
}
function hexOutlineGeo(radius) {
  const pts = [];
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; pts.push(new THREE.Vector3(radius * Math.sin(a), 0, radius * Math.cos(a))); }
  // CylinderGeometry vertex angles: x = r sin(theta), z = r cos(theta); theta starts 0 -> vertex at +z. Good.
  return new THREE.BufferGeometry().setFromPoints(pts);
}

const matStd = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.9, ...o });

function addDecor(h, top, rnd) {
  const c = hexToWorld(h.q, h.r);
  const put = (mesh, x, z, y = 0) => { mesh.position.set(c.x + x, top + y, c.z + z); mesh.castShadow = true; mesh.receiveShadow = true; rt.deco.add(mesh); return mesh; };
  if (h.t === 'forest') {
    const n = 3;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = 0.55 + rnd() * 0.75;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const s = 0.8 + rnd() * 0.45;
      put(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.5 * s, 5), matStd(0x4a3524)), x, z, 0.25 * s);
      const col = [0x2f5a2c, 0x37662f, 0x2a4f28][Math.floor(rnd() * 3)];
      put(new THREE.Mesh(new THREE.ConeGeometry(0.55 * s, 1.25 * s, 6), matStd(col)), x, z, 0.5 * s + 0.6 * s);
      put(new THREE.Mesh(new THREE.ConeGeometry(0.42 * s, 0.95 * s, 6), matStd(col)), x, z, 0.5 * s + 1.2 * s);
    }
  } else if (h.t === 'rubble') {
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * 1.3;
      const s = 0.25 + rnd() * 0.35;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), matStd(rnd() > 0.5 ? 0x8a8178 : 0x5d5852));
      m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      put(m, Math.cos(a) * d, Math.sin(a) * d, s * 0.45);
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.5), matStd(0x9a928a));
    slab.rotation.set(0.25, rnd() * 3, 0.1); put(slab, 0.2, -0.3, 0.2);
  } else if (h.t === 'rock') {
    for (let i = 0; i < 3; i++) {
      const a = rnd() * Math.PI * 2, d = i === 0 ? 0 : 0.7 + rnd() * 0.3;
      const s = (i === 0 ? 1.15 : 0.6) + rnd() * 0.3;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), matStd(0x7d7870));
      m.rotation.set(rnd(), rnd() * 3, rnd()); m.scale.y = 1.25;
      put(m, Math.cos(a) * d, Math.sin(a) * d, s * 0.75);
    }
  } else if (h.t === 'building') {
    const wall = matStd(0x8d8680), dark = matStd(0x3a3733);
    const w = put(new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.9, 1.5), wall), -0.15, 0, 0.95);
    w.rotation.y = rnd() * 0.6 - 0.3;
    const w2 = put(new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.2, 1.5), wall), 1.05, 0.1, 0.6); w2.rotation.y = w.rotation.y;
    for (let i = 0; i < 2; i++) { const win = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.46, 0.05), dark); win.position.set(-0.5 + i * 0.7, 0.35, 0.76); w.add(win); }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, 1.1), matStd(0x5a5550)); roof.rotation.set(0.3, 0.4, 0.2); put(roof, 0.55, -0.55, 0.25);
  } else if (h.t === 'plain' && rnd() > 0.55) {
    for (let i = 0; i < 2; i++) {
      const a = rnd() * Math.PI * 2, d = 0.8 + rnd() * 0.7;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12 + rnd() * 0.12, 0), matStd(0x6b665e));
      put(m, Math.cos(a) * d, Math.sin(a) * d, 0.06);
    }
  }
}

export function buildMapMeshes() {
  for (const h of hexes.values()) {
    const rnd = rng((h.q + 10) * 131 + (h.r + 10) * 17 + 5);
    const c = hexToWorld(h.q, h.r);
    const top = topY(h);
    const bottom = -0.65;
    const height = top - bottom;
    const pal = TOP_COLORS[h.t];
    const topCol = pal[Math.floor(rnd() * pal.length)];
    const sideCol = h.t === 'water' ? 0x3d5560 : SIDE_COLORS[h.e];
    const geo = prism(R * 0.965, height);
    const mesh = new THREE.Mesh(geo, [matStd(sideCol), matStd(topCol), matStd(0x3a3028)]);
    mesh.position.set(c.x, bottom + height / 2, c.z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.hex = h;
    rt.scene.add(mesh); rt.pickables.push(mesh);
    const outline = new THREE.LineLoop(hexOutlineGeo(R * 0.965), new THREE.LineBasicMaterial({ color: 0x1a1f1a, transparent: true, opacity: 0.55 }));
    outline.position.set(c.x, top + 0.03, c.z); rt.scene.add(outline);
    const overlay = new THREE.Mesh(prism(R * 0.86, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    overlay.position.set(c.x, top + (h.t === 'water' ? 0.2 : 0.05), c.z); overlay.visible = false; rt.scene.add(overlay);
    if (h.t === 'water') {
      const w = new THREE.Mesh(prism(R * 0.9, 0.06), new THREE.MeshStandardMaterial({ color: 0x59b6d8, transparent: true, opacity: 0.55, roughness: 0.2, metalness: 0.3 }));
      w.position.set(c.x, top + 0.1, c.z); rt.scene.add(w);
    }
    // elevation label pip: small stacked marks on cliff faces are implicit; add subtle rim for elevated
    addDecor(h, top, rnd);
    rt.hexViews.set(key(h.q, h.r), { mesh, overlay, outline, top });
  }
}

export { prism };
