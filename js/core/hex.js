import * as THREE from 'three';

// Hex grid (pointy-top, axial coordinates). Facing 0 = +z (south on screen
// when the camera looks from the south-east); facings increase clockwise.
export const R = 2.3;                       // hex circumradius
export const STEP = 0.85;                   // height of one elevation level
export const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
export const DIR_NAMES = ['V', 'JV', 'JZ', 'Z', 'SZ', 'SV'];

export const key = (q, r) => q + ',' + r;

export function hexToWorld(q, r) {
  return new THREE.Vector3(R * Math.sqrt(3) * (q + r / 2), 0, R * 1.5 * r);
}

export function dirVec(i) {
  const [dq, dr] = DIRS[i];
  return hexToWorld(dq, dr).normalize();
}

export function dirAngle(i) {
  const v = dirVec(i);
  return Math.atan2(v.x, v.z);
}

export function hexDist(a, b) {
  return (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
}

export function worldToHex(x, z) {
  const q = (Math.sqrt(3) / 3 * x - 1 / 3 * z) / R, r = (2 / 3 * z) / R;
  let cx = q, cz = r, cy = -q - r;
  let rx = Math.round(cx), ry = Math.round(cy), rz = Math.round(cz);
  const dx = Math.abs(rx - cx), dy = Math.abs(ry - cy), dz = Math.abs(rz - cz);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
  return { q: rx, r: rz };
}

export function shortAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function nearestDir(ang) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < 6; i++) {
    const d = Math.abs(shortAngle(dirAngle(i) - ang));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

export function dirBetween(a, b) {
  const dq = b.q - a.q, dr = b.r - a.r;
  return DIRS.findIndex(d => d[0] === dq && d[1] === dr);
}
