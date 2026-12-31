import * as THREE from 'three';
import { MECH_SCALE } from '../data/rules.js';
import { ANIM } from '../data/anim-config.js';
import { shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { groundAt } from '../core/world.js';
import { poseLegWorld } from '../models/legs.js';
import { smooth } from './feet.js';
import { mixPose } from './mixer.js';
import { spawnSurfaceFx } from './smoke.js';
import { surfaceAt } from '../fx/surface.js';
import { applyFallRoot } from './slip/fall.js';

const _v = new THREE.Vector3();

// Applies the mixed pose to the model. Clip sampling lives in js/anim/clips.
export function poseMech(t, dt) {
  const m = rt.mech;
  const pose = mixPose(t, dt);
  const fp = smooth(THREE.MathUtils.clamp(rt.fallPose, 0, 1));
  applyFallRoot(m, fp);

  m.pelvis.position.set(pose.pelvis.x, m.pelvisY + pose.pelvis.y, pose.pelvis.z);
  m.pelvis.rotation.set(0, 0, pose.pelvisRoll);
  m.torso.rotation.set(pose.torso.pitch, pose.torso.yaw, pose.torso.roll);
  for (const L of m.legs) { L.hip.rotation.set(0, 0, 0); L.knee.rotation.set(0, 0, 0); L.ankle.rotation.set(0, 0, 0); }
  m.arms[-1].rotation.set(pose.arms[0], 0, pose.armOut?.[0] || 0);
  m.arms[1].rotation.set(pose.arms[1], 0, -(pose.armOut?.[1] || 0));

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
    if (fc) {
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
    const jump = rt.anims[0];
    if (jump?.type === 'jump' && jump.land && !rt.slipPhase) {
      applyLandingFoot(m, L, idx, jump, target);
    } else if (jump?.type === 'jump' && jump.feet?.[idx] && !rt.slipPhase) {
      applyJumpFoot(m, L, jump, jump.feet[idx], target);
    } else {
      poseLegWorld(L, target, pitch, footYaw);
    }
  });
  if (pose.stepFx && m.legs[pose.stepFx.leg] && !pose.jump) {
    // Emit after posing so the surface is resolved where this foot is actually planted.
    const idx = pose.stepFx.leg, L = m.legs[idx];
    const f = (rt.stanceLock && rt.stanceLock[idx]) ? rt.stanceLock[idx].clone() : L.ankle.getWorldPosition(new THREE.Vector3());
    f.y = groundAt(f.x, f.z);
    spawnSurfaceFx(pose.stepFx.event, f, surfaceAt(f.x, f.z), pose.stepFx.scale);
  }
  rt.lastPose = pose;
}

// Feet stay pinned in world space during ignition and push-off. Each leg releases on its own
// and blends from its release pose into the flight pose through the existing reverse-knee IK.
function applyJumpFoot(m, L, jump, pin, target, allowGroundClamp = true) {
  const J = ANIM.shared.jump || {};
  const s = jump.e - Math.max(0, J.groundHoldSec || 0);
  const pinnedYaw = shortAngle(pin.yaw - m.root.rotation.y);
  const joints = [L.hip, L.knee, L.ankle];

  if (pin.releasedAt === null) {
    poseLegWorld(L, pin.pos, pin.pitch, pinnedYaw);
    const hip = L.hip.getWorldPosition(new THREE.Vector3());
    const scale = m.root.getWorldScale(new THREE.Vector3()).x || 1;
    const full = (L.L1 + L.L2) * scale;
    const reach = hip.distanceTo(pin.pos) / full;
    const limit = THREE.MathUtils.clamp(J.liftFootReleaseReach ?? 0.97, 0, 1);
    const accel = Math.max(0, J.liftAccelSec || 0);
    if (s <= 0 || (reach < limit && s < accel)) {
      pin.lastTime = s;
      pin.lastReach = reach;
      return;
    }

    // Estimate when the threshold was crossed between frames, avoiding an over-straight release pose.
    const lastTime = Math.max(0, pin.lastTime ?? s);
    let releasedAt = s;
    if (reach >= limit && pin.lastReach != null && pin.lastReach < limit && reach > pin.lastReach) {
      const f = (limit - pin.lastReach) / (reach - pin.lastReach);
      releasedAt = lastTime + (s - lastTime) * f;
    }
    if (s >= accel) releasedAt = Math.min(releasedAt, accel);
    pin.releasedAt = releasedAt;
    pin.releaseReason = reach >= limit ? 'reach' : 'time';

    if (reach > limit) {
      const atLimit = hip.clone().add(pin.pos.clone().sub(hip).setLength(limit * full));
      poseLegWorld(L, atLimit, pin.pitch, pinnedYaw);
    }
    pin.releaseRot = joints.map(j => j.rotation.clone());
  }

  const blendSec = Math.max(0, J.liftFootReleaseBlendSec ?? 0.25);
  const release = blendSec > 0 ? smooth(THREE.MathUtils.clamp((s - pin.releasedAt) / blendSec, 0, 1)) : 1;
  const landing = THREE.MathUtils.clamp(rt.jumpLegBlend ?? 1, 0, 1);

  const configured = L.side > 0 ? (J.flightKneeAngleLeftDeg ?? 160) : (J.flightKneeAngleRightDeg ?? 145);
  const deg = THREE.MathUtils.clamp(Number.isFinite(configured) ? configured : 160, 30, 180);
  const knee = THREE.MathUtils.degToRad(deg);
  const d = Math.sqrt(Math.max(0, L.L1 * L.L1 + L.L2 * L.L2 - 2 * L.L1 * L.L2 * Math.cos(knee)));
  const base = Math.atan2(L.A[1] - L.H[1], -(L.A[0] - L.H[0]));

  L.hip.rotation.set(0, 0, 0);
  L.hip.updateWorldMatrix(true, false);
  const flight = L.hip.localToWorld(new THREE.Vector3(
    0,
    L.H[0] - d * Math.cos(base),
    L.H[1] + d * Math.sin(base),
  ));
  poseLegWorld(L, flight, 0, 0);
  const desired = joints.map(j => j.rotation.clone());

  if (landing < 1) {
    const ref = new THREE.Vector3();
    m.root.localToWorld(ref.set(L.hip.position.x, 0, L.A[1]));
    ref.y = Math.max(target.y, m.root.position.y + L.ankleH * MECH_SCALE);
    poseLegWorld(L, ref, 0, 0);
    joints.forEach((j, i) => {
      const r = j.rotation, f = desired[i];
      f.set(r.x + (f.x - r.x) * landing, r.y + (f.y - r.y) * landing, r.z + (f.z - r.z) * landing);
    });
  }

  joints.forEach((j, i) => {
    const b = pin.releaseRot[i], f = desired[i];
    j.rotation.set(b.x + (f.x - b.x) * release, b.y + (f.y - b.y) * release, b.z + (f.z - b.z) * release);
  });

  // Keep the airborne feet above the terrain, e.g. when crossing a raised hex.
  L.hip.updateWorldMatrix(true, true);
  const ankle = L.ankle.getWorldPosition(new THREE.Vector3());
  const minY = groundAt(ankle.x, ankle.z) + L.ankleH * MECH_SCALE;
  if (allowGroundClamp && ankle.y < minY) {
    ankle.y = minY;
    poseLegWorld(L, ankle, 0, pinnedYaw * (1 - release));
  }
}


// Soft floor: a descending foot eases onto the ground and arrives with zero vertical speed,
// instead of being clamped the frame it crosses the terrain.
function softFloorY(y, floor, h0) {
  const d = y - floor;
  if (d >= h0) return y;
  // Hold the foot above the descending flight path and ease it onto the ground
  // after the unconstrained path would have crossed, arriving with zero vertical speed.
  const h1 = h0;
  if (d <= -h1) return floor;
  const u = (d + h1) / (h0 + h1);
  const m = (h0 + h1) / h0;
  const q = (u * u * u - u * u) * m + u * u * (3 - 2 * u);
  return floor + h0 * q;
}

// Landing: legs reach from the flight pose to the final stance targets, then stay pinned there.
function applyLandingFoot(m, L, idx, jump, target) {
  const J = ANIM.shared.jump || {};
  const plan = jump.land;
  const hold = Math.max(0, J.groundHoldSec || 0);
  const s = jump.e - hold;
  const goal = plan.feet[idx];
  const joints = [L.hip, L.knee, L.ankle];
  const goalYaw = shortAngle(goal.yaw - m.root.rotation.y);

  if (s >= plan.contact[idx]) {
    poseLegWorld(L, goal.pos, 0, goalYaw);
    return;
  }

  // Current flight pose, without the terrain clamp: the reach itself eases the foot onto the ground.
  const pin = jump.feet[idx];
  applyJumpFoot(m, L, jump, pin, target, false);
  const reachSec = Math.max(0.01, J.landReachSec ?? 0.3);
  const reachStart = plan.contact[idx] - reachSec;
  const ankle = L.ankle.getWorldPosition(new THREE.Vector3());
  const minY = groundAt(ankle.x, ankle.z) + L.ankleH * MECH_SCALE;
  const softH = 0.55 * MECH_SCALE;
  const softY = softFloorY(ankle.y, minY, softH);
  if (s <= reachStart) {
    if (softY !== ankle.y) {
      ankle.y = softY;
      poseLegWorld(L, ankle, 0, shortAngle(pin.yaw - m.root.rotation.y));
    }
    return;
  }
  const w = smooth(THREE.MathUtils.clamp((s - reachStart) / reachSec, 0, 1));
  // World-space blend. Smoothstep has zero slope at both ends, so the foot keeps the
  // flight velocity when the reach starts and arrives at the stance with zero velocity.
  const fromY = softY;
  const pos = ankle.clone();
  pos.x += (goal.pos.x - ankle.x) * w;
  pos.z += (goal.pos.z - ankle.z) * w;
  pos.y = fromY + (goal.pos.y - fromY) * w;
  const floor = groundAt(pos.x, pos.z) + L.ankleH * MECH_SCALE;
  if (pos.y < floor) pos.y = floor;
  poseLegWorld(L, pos, 0, goalYaw);
}
