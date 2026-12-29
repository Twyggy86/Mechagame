import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

export function chamferBox(w, h, d, c) {
  c = Math.min(c ?? Math.min(w, h, d) * 0.18, w / 2 - 1e-3, h / 2 - 1e-3);
  const hw = w / 2, hh = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hh); s.lineTo(hw - c, -hh); s.lineTo(hw, -hh + c);
  s.lineTo(hw, hh - c); s.lineTo(hw - c, hh); s.lineTo(-hw + c, hh);
  s.lineTo(-hw, hh - c); s.lineTo(-hw, -hh + c); s.closePath();
  const bev = Math.min(c * 0.6, d * 0.2);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 1 });
  g.translate(0, 0, -(d - 2 * bev) / 2);
  return g.toNonIndexed();
}

// tapered box: front face (z+) scaled by fs, back by bs — gives wedges
export function wedge(w, h, d, frontScale = 0.7, backScale = 1) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1).toNonIndexed();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i); const f = z > 0 ? frontScale : backScale;
    p.setX(i, p.getX(i) * f); p.setY(i, p.getY(i) * f);
  }
  g.computeVertexNormals();
  return g;
}

export function box(w, h, d) { return new THREE.BoxGeometry(w, h, d).toNonIndexed(); }
export function cyl(rt, rb, h, seg = 8) { return new THREE.CylinderGeometry(rt, rb, h, seg).toNonIndexed(); }
export function sph(r, seg = 8) { return new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg / 2))).toNonIndexed(); }

export class Part {
  constructor() { this.list = []; }
  add(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    let g = geo.clone();
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    g.applyMatrix4(m);
    this.list.push({ g, mat });
    return this;
  }
  seg(a, b, w, d, mat, c, ext = 0) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const dir = B.clone().sub(A); const len = dir.length() + ext;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
    const e = new THREE.Euler().setFromQuaternion(q);
    const mid = A.clone().add(B).multiplyScalar(0.5);
    return this.add(chamferBox(w, len, d, c), mat, mid.toArray(), [e.x, e.y, e.z]);
  }
  build(material) {
    const geos = [], mats = [];
    for (const { g, mat } of this.list) {
      let idx = mats.indexOf(mat);
      if (idx < 0) { mats.push(mat); idx = mats.length - 1; }
      const n = g.attributes.position.count;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const col = new THREE.Color(mat);
      const arr = g.attributes.color.array;
      for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
      geos.push(g);
    }
    if (!geos.length) return null;
    const merged = mergeGeometries(geos, false);
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }
}

export function applyMissingArm(armGroup, torso, s, P, mat, glowMat, socketX) {
  armGroup.visible = false;
  const y = armGroup.position.y, z = armGroup.position.z;
  const p = new Part();
  p.add(cyl(0.3, 0.34, 0.26, 8), P.dark, [s * socketX, y, z], [0, 0, Math.PI / 2]);
  p.add(cyl(0.17, 0.17, 0.32, 6), 0x121212, [s * (socketX + 0.06), y, z], [0, 0, Math.PI / 2]);
  p.add(cyl(0.03, 0.03, 0.55, 5), 0x1a1a1a, [s * (socketX + 0.12), y - 0.32, z + 0.06], [0.25, 0, s * 0.35]);
  p.add(cyl(0.025, 0.025, 0.42, 5), 0x4a3322, [s * (socketX + 0.1), y - 0.28, z - 0.12], [-0.25, 0, s * 0.25]);
  // scorched armor around socket
  p.add(chamferBox(0.08, 0.55, 0.7, 0.02), 0x1e1b18, [s * (socketX - 0.12), y - 0.05, z + 0.05]);
  p.add(chamferBox(0.5, 0.08, 0.6, 0.02), 0x1e1b18, [s * (socketX - 0.35), y + 0.36, z]);
  torso.add(p.build(mat));
  const spark = new THREE.Mesh(sph(0.07, 6), glowMat);
  spark.position.set(s * (socketX + 0.16), y - 0.02, z + 0.04);
  spark.name = 'spark';
  torso.add(spark);
}
