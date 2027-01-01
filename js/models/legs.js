import * as THREE from 'three';
import { Part, chamferBox, cyl, wedge } from './parts.js';

// Two-bone bird leg: hip -> back and down to the reverse knee -> forward and down to the ankle/foot.
// Side silhouette is a single backward-pointing angle (< when facing right, > when facing left).
// Points are in hip space: [y, z]; +z is forward.
export function makeLeg(parent, s, cfg, P, mat) {
  const hip = new THREE.Group(); hip.position.set(s * cfg.hipX, 0, 0); parent.add(hip);
  const H = [0, 0], K = cfg.knee, A = cfg.ankle;
  const P3 = (q) => [0, q[0], q[1]];
  const plate = (part, a, b, w, thick, off, color, shrink = 0.7) => {
    const dy = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dy, dz);
    let ny = dz / len, nz = -dy / len;
    if (off < 0) { ny = -ny; nz = -nz; }
    const o = Math.abs(off);
    const f = (1 - shrink) / 2;
    const a2 = [a[0] + dy * f, a[1] + dz * f];
    const b2 = [b[0] - dy * f, b[1] - dz * f];
    part.seg([0, a2[0] + ny * o, a2[1] + nz * o], [0, b2[0] + ny * o, b2[1] + nz * o], w, thick, color, 0.03);
  };

  // segment 1: thigh, hip -> reverse knee (backward and downward)
  const p = new Part();
  p.add(cyl(cfg.hipR, cfg.hipR, cfg.thighW * 1.05, 10), P.joint, [0, 0, 0], [0, 0, Math.PI / 2]);
  p.add(cyl(cfg.hipR * 0.5, cfg.hipR * 0.5, cfg.thighW * 1.12, 8), P.metal, [0, 0, 0], [0, 0, Math.PI / 2]);
  p.seg(P3(H), P3(K), cfg.thighW, cfg.thighD, P.armor, undefined, -0.04);
  plate(p, H, K, cfg.thighW * 0.82, 0.12, cfg.thighD * 0.5, P.armor2, 0.6); // outer/front plate
  hip.add(p.build(mat));

  // reverse knee at the back point of the angle
  const knee = new THREE.Group(); knee.position.set(...P3(K)); hip.add(knee);
  const k = new Part();
  k.add(cyl(cfg.kneeR, cfg.kneeR, cfg.thighW * 1.1, 10), P.joint, [0, 0, 0], [0, 0, Math.PI / 2]);
  k.add(cyl(cfg.kneeR * 0.5, cfg.kneeR * 0.5, cfg.thighW * 1.16, 8), P.metal, [0, 0, 0], [0, 0, Math.PI / 2]);
  k.add(chamferBox(cfg.thighW * 0.9, cfg.kneeR * 1.5, cfg.kneeR * 0.8, 0.06), P.armor2, [0, cfg.kneeR * 0.1, -cfg.kneeR * 0.8]);

  // segment 2: shin, reverse knee -> forward and down straight into the ankle/foot
  const Arel = [A[0] - K[0], A[1] - K[1]];
  k.seg([0, 0, 0], [0, Arel[0], Arel[1]], cfg.shinW, cfg.shinD, P.armor, undefined, -0.04);
  plate(k, [0, 0], Arel, cfg.shinW * 0.8, 0.1, cfg.shinD * 0.5, P.armor2, 0.58);
  if (cfg.shinAccent) {
    const f = 0.62;
    k.add(chamferBox(cfg.shinW * 1.06, 0.12, cfg.shinD * 1.06, 0.02), P.accent, [0, Arel[0] * f, Arel[1] * f],
      [Math.atan2(-(Arel[1]), Arel[0]) , 0, 0]);
  }
  knee.add(k.build(mat));

  // ankle + foot, rigidly flat on the ground in the rest pose
  const ankle = new THREE.Group(); ankle.position.set(0, Arel[0], Arel[1]); knee.add(ankle);
  const a = new Part();
  const fy = cfg.ankleH; // ankle pivot height above ground
  a.add(cyl(cfg.ankleR, cfg.ankleR, cfg.shinW * 1.1, 10), P.joint, [0, 0, 0], [0, 0, Math.PI / 2]);
  a.add(cyl(cfg.ankleR * 0.5, cfg.ankleR * 0.5, cfg.shinW * 1.16, 8), P.metal, [0, 0, 0], [0, 0, Math.PI / 2]);
  // short ankle block connecting the shin end to the foot, not a separate bone
  a.add(chamferBox(cfg.shinW * 0.9, fy * 0.9, cfg.shinD * 0.8, 0.05), P.armor, [0, -fy * 0.45, 0.02]);
  const footY = -fy + 0.035;
  a.add(chamferBox(cfg.footW, 0.22, cfg.footL, 0.05), P.armor2, [0, footY + 0.11, cfg.footL * 0.08]);
  for (const [tx, tz, ry, tl] of cfg.toes) {
    a.add(chamferBox(cfg.toeW, 0.18, tl, 0.04), P.armor, [tx, footY + 0.09, tz], [0, ry, 0]);
    a.add(wedge(cfg.toeW * 0.75, 0.12, 0.18, 0.45), P.dark, [tx + Math.sin(ry) * tl * 0.52, footY + 0.07, tz + Math.cos(ry) * tl * 0.52], [0, ry, 0]);
  }
  // rear spur, flat on the ground
  a.add(chamferBox(cfg.toeW * 0.9, 0.16, cfg.heelL, 0.03), P.armor, [0, footY + 0.08, -cfg.footL * 0.42 - cfg.heelL * 0.35]);
  a.add(wedge(cfg.toeW * 0.7, 0.11, 0.16, 0.45), P.dark, [0, footY + 0.06, -cfg.footL * 0.42 - cfg.heelL * 0.85], [0, Math.PI, 0]);
  ankle.add(a.build(mat));

  const L1 = Math.hypot(K[0] - H[0], K[1] - H[1]);
  const L2 = Math.hypot(A[0] - K[0], A[1] - K[1]);
  return { hip, knee, ankle, side: s, H, K, A, L1, L2, ankleH: fy,
    a1: Math.atan2(K[1] - H[1], -(K[0] - H[0])),
    a2: Math.atan2(A[1] - K[1], -(A[0] - K[0])) };
}

const _hv = new THREE.Vector3();
const _qz = new THREE.Quaternion(), _qx = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1), _xAxis = new THREE.Vector3(1, 0, 0);
// Solve the two-bone chain so the ankle reaches a WORLD target, knee bending backward.
// Uses the hip's actual world transform (bob, sway, tilt).
// Lateral targets (strafing, shuffle) are reached by rolling the hip sideways (hip.rotation.z);
// footYaw turns the foot around the vertical axis relative to the leg (radians, leg frame).
export function poseLegWorld(L, targetWorld, footPitch = 0, footYaw = 0, precise = false) {
  L.hip.rotation.set(0, 0, 0);
  L.knee.rotation.set(0, 0, 0);
  L.ankle.rotation.set(0, 0, 0);
  L.hip.updateWorldMatrix(true, false);
  const local = L.hip.worldToLocal(_hv.copy(targetWorld));
  let dy = local.y - L.H[0], dz = local.z - L.H[1];
  const dx = local.x;
  // roll the hip so the leg plane contains the target
  let roll = 0;
  if (Math.abs(dx) > 1e-4) {
    roll = Math.atan2(dx, Math.max(0.05, -dy));
    roll = THREE.MathUtils.clamp(roll, -1.1, 1.1);
  }
  const down = Math.hypot(dx, dy);
  dy = dy < 0 ? -down : down;
  let d = Math.hypot(dy, dz);
  const maxD = (L.L1 + L.L2) * 0.999, minD = Math.abs(L.L1 - L.L2) + 0.001;
  if (d > maxD) { dy *= maxD / d; dz *= maxD / d; d = maxD; }
  if (d < minD) { dy *= minD / d; dz *= minD / d; d = minD; }
  const base = Math.atan2(dz, -dy);
  const c = THREE.MathUtils.clamp((L.L1 * L.L1 + d * d - L.L2 * L.L2) / (2 * L.L1 * d), -1, 1);
  const t1 = base - Math.acos(c); // knee behind the hip-ankle line
  const ky = L.H[0] - L.L1 * Math.cos(t1), kz = L.H[1] + L.L1 * Math.sin(t1);
  const t2 = Math.atan2(dz - kz, -(dy - ky));
  L.hip.rotation.x = -(t1 - L.a1);
  L.hip.rotation.z = roll;
  if (precise) {
    // The solver bends in the leg plane first, then rolls that plane sideways.
    // Default XYZ Euler order does the reverse, which shifts planted feet.
    _qz.setFromAxisAngle(_zAxis, roll);
    _qx.setFromAxisAngle(_xAxis, L.hip.rotation.x);
    _qz.multiply(_qx);
    L.hip.rotation.setFromQuaternion(_qz, L.hip.rotation.order);
  }
  L.knee.rotation.x = -((t2 - t1) - (L.a2 - L.a1));
  // keep the foot level in the hip's frame, plus optional swing pitch
  L.ankle.rotation.x = -(L.hip.rotation.x + L.knee.rotation.x) + footPitch;
  L.ankle.rotation.z = -roll;
  L.ankle.rotation.y = footYaw;
}
