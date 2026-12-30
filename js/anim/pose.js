import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE } from '../data/rules.js';
import { shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { groundAt } from '../core/world.js';
import { poseLegWorld } from '../models/legs.js';
import { smooth } from './feet.js';
import { mixPose } from './mixer.js';

const _v = new THREE.Vector3();
const fallOffset = new THREE.Vector3();

// Applies the mixed pose to the model. Clip sampling lives in js/anim/clips.
export function poseMech(t, dt) {
  const m = rt.mech;
  const pose = mixPose(t, dt);
  m.root.rotation.order = 'YXZ';
  const fp = smooth(THREE.MathUtils.clamp(rt.fallPose, 0, 1));
  const roll = fp * 1.42 * S.fallSide;
  m.root.rotation.z = roll;
  m.root.rotation.x = fp * 0.12;
  const py = m.pelvisY * MECH_SCALE;
  const shiftLocal = py * Math.sin(roll) * 0.8;
  const yaw = m.root.rotation.y;
  if (!m.root.userData.basePos) m.root.userData.basePos = new THREE.Vector3();
  const bp = m.root.userData.basePos;
  if (!m.root.userData.shifted) bp.copy(m.root.position);
  else bp.copy(m.root.position).sub(fallOffset);
  fallOffset.set(Math.cos(yaw) * shiftLocal, fp * ANIM.shared.fallLift * MECH_SCALE, -Math.sin(yaw) * shiftLocal);
  m.root.position.copy(bp).add(fallOffset);
  m.root.userData.shifted = true;

  m.pelvis.position.set(pose.pelvis.x, m.pelvisY + pose.pelvis.y, pose.pelvis.z);
  m.pelvis.rotation.set(0, 0, pose.pelvisRoll);
  m.torso.rotation.set(pose.torso.pitch, pose.torso.yaw, pose.torso.roll);
  for (const L of m.legs) { L.hip.rotation.set(0, 0, 0); L.knee.rotation.set(0, 0, 0); L.ankle.rotation.set(0, 0, 0); }
  m.arms[-1].rotation.set(pose.arms[0], 0, 0);
  m.arms[1].rotation.set(pose.arms[1], 0, 0);

  if (pose.crouch > 0.001) {
    const e = pose.crouch * pose.crouch * (3 - 2 * pose.crouch);
    m.pelvis.position.y -= e * pose.crouchDrop;
    m.pelvis.position.z -= e * 0.12;
    m.torso.rotation.x += e * 0.52;
    for (const sd of [-1, 1]) m.arms[sd].rotation.x += e * 0.25 + (S.shutdown ? 0.35 * (1 - rt.idleAmp) : 0);
  }
  m.root.updateMatrixWorld(true);

  m.legs.forEach((L, idx) => {
    const rest = new THREE.Vector3();
    _v.set(L.hip.position.x, 0, L.A[1]);
    m.root.localToWorld(rest.copy(_v));
    rest.y = groundAt(rest.x, rest.z) + L.ankleH * MECH_SCALE;
    let target = rest.clone();
    let pitch = 0, footYaw = 0;
    const fc = rt.footCtl[idx];
    if (fc && fp < 0.01) {
      target = fc.pos.clone();
      pitch = fc.pitch || 0;
      footYaw = shortAngle(fc.yaw - m.root.rotation.y);
    } else if (pose.jump) {
      const foot = pose.sampled.feet[idx];
      target.y += foot.lift;
      target.add(new THREE.Vector3(0, 0, -foot.back).applyQuaternion(m.root.quaternion));
    } else if (pose.feet && pose.walkWeight > 0.001) {
      const foot = pose.feet[idx];
      const gait = rest.clone().addScaledVector(rt.gaitAxis, foot.dz || 0);
      gait.y = groundAt(gait.x, gait.z) + L.ankleH * MECH_SCALE + (foot.lift || 0);
      const dragged = pose.clipId === 'limp' && idx === pose.limpIdx;
      const planted = !dragged && (foot.lift || 0) < 0.01;
      if (!rt.stanceLock) rt.stanceLock = [null, null];
      if (planted) {
        if (!rt.stanceLock[idx]) {
          rt.stanceLock[idx] = gait.clone();
          rt.stanceLock[idx].y = groundAt(gait.x, gait.z) + L.ankleH * MECH_SCALE;
        }
        target = rt.stanceLock[idx].clone();
      } else {
        rt.stanceLock[idx] = null;
        target = rest.clone().lerp(gait, pose.walkWeight);
      }
      pitch = (foot.pitch || 0) * pose.walkWeight;
    } else if (rt.stanceLock) {
      rt.stanceLock[idx] = null;
    }
    poseLegWorld(L, target, pitch, footYaw);
  });
  rt.lastPose = pose;
}
