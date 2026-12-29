import * as THREE from 'three';
import { MECH } from '../data/mechs.js';
import { BOB, FALL_LIFT, IDLE_FADE, LIMP_PHASE_A, LIMP_ROLL_DEG, LIMP_THRESHOLD, MECH_SCALE } from '../data/rules.js';
import { spawnDust } from './smoke.js';
import { restFootWorld } from './feet.js';
import { shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { groundAt } from '../core/world.js';
import { poseLegWorld } from '../models/legs.js';
import { smooth } from './feet.js';

const _v = new THREE.Vector3();
const fallOffset = new THREE.Vector3();

export function poseMech(t, dt) {
  const m = rt.mech;
  m.root.rotation.order = 'YXZ';
  // fallen: lie on the side; keep the body near the hex centre by shifting the root
  const fp = smooth(THREE.MathUtils.clamp(rt.fallPose, 0, 1));
  const roll = fp * 1.42 * S.fallSide;
  m.root.rotation.z = roll;
  m.root.rotation.x = fp * 0.12;
  // pelvis local (0, py, 0) after roll z: x' = -py sin(roll). Shift root so it stays centred.
  const py = m.pelvisY * MECH_SCALE;
  const shiftLocal = py * Math.sin(roll) * 0.8;
  const yaw = m.root.rotation.y;
  m.root.position.x += 0; // offsets applied via a child-free root shift below
  // apply horizontal shift in root frame (x axis rotated by yaw)
  if (!m.root.userData.basePos) m.root.userData.basePos = new THREE.Vector3();
  // root.position is set by animations; store base and add shift each frame without accumulating
  const bp = m.root.userData.basePos;
  if (!m.root.userData.shifted) bp.copy(m.root.position);
  else bp.copy(m.root.position).sub(fallOffset);
  fallOffset.set(Math.cos(yaw) * shiftLocal, fp * FALL_LIFT * MECH_SCALE, -Math.sin(yaw) * shiftLocal);
  m.root.position.copy(bp).add(fallOffset);
  m.root.userData.shifted = true;

  m.pelvis.position.y = m.pelvisY;
  m.pelvis.position.x = 0;
  m.pelvis.position.z = 0;
  m.pelvis.rotation.set(0, 0, 0);
  m.torso.rotation.set(0, rt.twistVis, 0);
  for (const L of m.legs) { L.hip.rotation.set(0, 0, 0); L.knee.rotation.set(0, 0, 0); L.ankle.rotation.set(0, 0, 0); }
  for (const s of [-1, 1]) m.arms[s].rotation.set(0, 0, 0);

  const spec = MECH[m.kind];
  const bob = BOB[m.kind];
  const stride = spec.stride * MECH_SCALE;
  const cyc = stride * 2; // distance per full gait cycle
  const ph = (rt.gaitDist / cyc) * Math.PI * 2 + spec.gaitPhase;
  const controlled = !!(rt.footCtl[0] || rt.footCtl[1]);
  const w = (controlled && !rt.slipPhase) ? 0 : rt.walkWeight;
  const running = rt.gaitRun;
  const backing = rt.gaitBack;
  const limpIdx = m.legs.findIndex(L => S.legDmg[L.side < 0 ? 0 : 1] >= LIMP_THRESHOLD && S.legDmg[L.side < 0 ? 0 : 1] < 100);
  const still = S.shutdown || S.fallen || rt.fallPose > 0.15;
  if (rt.idleAmp == null) rt.idleAmp = 1;
  rt.idleAmp += ((still ? 0 : 1) - rt.idleAmp) * Math.min(1, dt / IDLE_FADE);
  if (rt.restartJolt > 0) rt.restartJolt = Math.max(0, rt.restartJolt - dt);
  const b = Math.sin(t * 1.6) * rt.idleAmp;
  // Continuous bob: two dips per cycle, soft overshoot, C1 across the cycle.
  const wave = 0.5 + 0.5 * Math.cos(2 * ph);
  const overshoot = 0.12 * Math.max(0, Math.cos(2 * ph + 0.7));
  const drop = wave + overshoot;
  const amp = (running ? bob.runAmp : backing ? bob.backAmp : bob.amp);
  const contact = Math.floor(ph / Math.PI);
  if (limpIdx < 0 && w > 0.6 && contact !== rt.lastContact) {
    rt.lastContact = contact;
    rt.landLeg = contact % 2;
    if (bob.shake) rt.camShake = bob.shake * MECH_SCALE;
    if (m.kind === 'heavy') spawnDust(2);
  }
  if (limpIdx < 0) { rt.limpPhase = null; rt.limpDrag = false; rt.limpPlant = [null, null]; }
  else if (w > 0.05 && !controlled) updateLimpCycle(limpIdx, stride, w, bob, dt);
  else if (!rt.shuffleActive) { rt.limpDrag = false; }
  const slipFade = rt.slipPhase ? Math.max(0, 1 - (rt.slipBlend || 0)) : 1;
  m.pelvis.position.y += b * 0.03 * (1 - w) - drop * amp * w * slipFade - (running ? bob.crouch * w : 0);
  if (rt.restartJolt > 0) m.pelvis.position.y += Math.sin(rt.restartJolt * 18) * 0.04 * MECH_SCALE;
  if (S.shutdown) m.pelvis.position.y -= 0.06 * (1 - rt.idleAmp);
  const support = Math.sin(ph);
  m.pelvis.position.x = support * 0.05 * w * slipFade;
  m.pelvis.rotation.z += support * bob.roll * w * slipFade;
  if (limpIdx >= 0 && (w > 0.05 || rt.shuffleActive)) {
    const damagedSide = m.legs[limpIdx].side;
    const roll = -(damagedSide) * (LIMP_ROLL_DEG * Math.PI / 180) * limpRollEnvelope();
    m.pelvis.rotation.z += roll * 0.45;
    m.torso.rotation.z += roll;
    if (rt.limpImpact > 0) {
      rt.limpImpact = Math.max(0, rt.limpImpact - dt * 4.5);
      const hit = rt.limpImpact;
      m.pelvis.position.y -= (0.10 * hit + 0.03 * Math.sin(hit * Math.PI)) * MECH_SCALE;
    }
  }
  m.torso.rotation.z += (rt.turnLean || 0);
  // Arms lag the torso; missile pods stay rigid on the torso.
  const wantArm = drop * amp * w;
  rt.armLag += (wantArm - rt.armLag) * Math.min(1, dt / Math.max(0.02, bob.armLag));
  m.torso.rotation.y += Math.sin(ph) * 0.06 * w;
  for (const s of [-1, 1]) m.arms[s].rotation.x = Math.sin(t * 1.6 + 0.8) * 0.03 * (1 - w) + Math.sin(ph + (s > 0 ? 0 : Math.PI)) * 0.1 * w + rt.armLag * 0.8;
  if (rt.jumpLift > 0) { m.pelvis.position.y += 0.1 * rt.jumpLift; }
  // shuffle: slight bob
  if (controlled && rt.shuffleActive) m.pelvis.position.y -= 0.04 + Math.abs(Math.sin(t * 7)) * bob.turnAmp;
  if (rt.slipDrop > 0) m.pelvis.position.y -= rt.slipDrop;
  if (rt.slipPitch) m.torso.rotation.x += rt.slipPitch;
  if (rt.slipPhase && (rt.slipBlend || 0) < 1) {
    const keep = 1 - (rt.slipBlend || 0);
    m.pelvis.position.y += (rt.slipHoldBob || 0) * keep;
    m.torso.rotation.x += (rt.slipHoldPitch || 0) * keep;
    m.torso.rotation.z += (rt.slipHoldRoll || 0) * keep;
  }
  m.pelvis.rotation.z += rt.sway.roll;
  m.torso.rotation.z += rt.sway.roll * 0.8;
  m.torso.rotation.x += rt.sway.pitch;
  // overheat shutdown: crouch down in the legs, torso pitches ~30 deg forward (not while lying after a fall)
  const crouch = Math.max(S.fallen || rt.fallPose > 0.01 ? 0 : rt.shutPose, rt.crouchPose);
  if (crouch > 0.001) {
    const e = crouch * crouch * (3 - 2 * crouch);
    m.pelvis.position.y -= e * spec.crouchDrop;
    m.pelvis.position.z -= e * 0.12;
    m.torso.rotation.x += e * 0.52;
    for (const sd of [-1, 1]) m.arms[sd].rotation.x += e * 0.25 + (S.shutdown ? 0.35 * (1 - rt.idleAmp) : 0);
  }
  if (fp > 0.001) {
    // lying: arms relaxed
    for (const sd of [-1, 1]) m.arms[sd].rotation.x -= fp * 0.3;
  }
  m.root.updateMatrixWorld(true);

  m.legs.forEach((L, idx) => {
    const side = L.side;
    // rest ankle in world
    const rest = new THREE.Vector3();
    _v.set(L.hip.position.x, 0, L.A[1]);
    m.root.localToWorld(rest.copy(_v));
    const groundRest = groundAt(rest.x, rest.z);
    rest.y = groundRest + L.ankleH * MECH_SCALE;

    let target = rest.clone();
    let pitch = 0, footYaw = 0;
    const fc = rt.footCtl[idx];
    if (fc && fp < 0.01) {
      target = fc.pos.clone();
      pitch = fc.pitch || 0;
      footYaw = shortAngle(fc.yaw - m.root.rotation.y);
    } else if (rt.jumpLift > 0) {
      target.y += 0.35 * MECH_SCALE * rt.jumpLift;
      const back = new THREE.Vector3(0, 0, -0.25 * MECH_SCALE * rt.jumpLift).applyQuaternion(m.root.quaternion);
      target.add(back);
    } else if (limpIdx >= 0 && w > 0.001) {
      target = limpFootTarget(idx, limpIdx, rest, stride, spec, w);
      pitch = idx === limpIdx ? 0 : target.pitch || 0;
      target = target.pos;
    } else if (w > 0.001) {
      const u = (((ph + (side > 0 ? Math.PI : 0)) / (Math.PI * 2)) % 1 + 1) % 1;
      let amp = stride / 2;
      if (rt.arcSide) amp *= (side === rt.arcSide ? 0.72 : 1.22);
      if (backing) amp *= 0.62;
      const fwd = rt.gaitAxis;
      let dz, lift = 0;
      if (u < 0.5) {
        dz = amp * (1 - 4 * u); // stance: foot moves back along the travel axis with ground speed
      } else {
        const q = (u - 0.5) / 0.5;
        const sm = q * q * (3 - 2 * q);
        dz = -amp + 2 * amp * sm;
        const s2 = Math.sin(Math.PI * q);
        lift = spec.stepLift * MECH_SCALE * s2 * s2;
        pitch = -0.18 * Math.sin(2 * Math.PI * q) * s2 * s2;
        if (backing) lift *= 0.45;
      }
      const gait = rest.clone().addScaledVector(fwd, dz);
      gait.y = groundAt(gait.x, gait.z) + L.ankleH * MECH_SCALE + lift;
      target = rest.clone().lerp(gait, w);
      pitch *= w;
    }
    poseLegWorld(L, target, pitch, footYaw);
  });
}

function limpRollEnvelope() {
  const u = rt.limpCycleU || 0;
  if (rt.shuffleActive) return 0.55 + 0.45 * Math.abs(Math.sin(u * Math.PI));
  if (rt.limpPhase === 'A') return smooth(Math.min(1, u / Math.max(0.05, LIMP_PHASE_A)));
  if (rt.limpPhase === 'B') {
    const p = (u - LIMP_PHASE_A) / Math.max(0.05, 1 - LIMP_PHASE_A);
    return 1 - smooth(Math.min(1, Math.max(0, p)));
  }
  return 0;
}

function plantFoot(idx) {
  const p = new THREE.Vector3();
  rt.mech.legs[idx].ankle.getWorldPosition(p);
  p.y = groundAt(p.x, p.z) + rt.mech.legs[idx].ankleH * MECH_SCALE;
  rt.limpPlant[idx] = p;
  return p;
}

function updateLimpCycle(limpIdx, stride, w, bob, dt) {
  const cycle = Math.max(0.2, stride);
  const u = ((rt.gaitDist / cycle) % 1 + 1) % 1;
  rt.limpCycleU = u;
  const phase = u < LIMP_PHASE_A ? 'A' : 'B';
  const healthy = 1 - limpIdx;
  if (!rt.limpPlant[0] || !rt.limpPlant[1]) {
    plantFoot(0); plantFoot(1);
    rt.limpPhase = phase;
  }
  if (rt.limpPhase !== phase) {
    if (phase === 'B') {
      plantFoot(healthy);
      const d = new THREE.Vector3();
      rt.mech.legs[limpIdx].ankle.getWorldPosition(d);
      rt.limpDragFrom = d;
      rt.limpImpact = 1;
      rt.landLeg = healthy;
      if (bob.shake) rt.camShake = bob.shake * MECH_SCALE * 1.35;
      spawnDust(4);
      rt.sparkBurst = 8;
      rt.limpDrag = true;
    } else {
      plantFoot(limpIdx);
      const h = new THREE.Vector3();
      rt.mech.legs[healthy].ankle.getWorldPosition(h);
      rt.limpSwingFrom = h;
      const land = restFootWorld(healthy, rt.mech.root.rotation.y);
      land.addScaledVector(rt.gaitAxis, stride * 0.42);
      land.y = groundAt(land.x, land.z) + rt.mech.legs[healthy].ankleH * MECH_SCALE;
      rt.limpLand = land;
      rt.limpDrag = false;
    }
    rt.limpPhase = phase;
  }
  if (phase === 'A' && !rt.limpLand) {
    const h = new THREE.Vector3();
    rt.mech.legs[healthy].ankle.getWorldPosition(h);
    rt.limpSwingFrom = h;
    const land = restFootWorld(healthy, rt.mech.root.rotation.y);
    land.addScaledVector(rt.gaitAxis, stride * 0.42);
    land.y = groundAt(land.x, land.z) + rt.mech.legs[healthy].ankleH * MECH_SCALE;
    rt.limpLand = land;
  }
  if (phase === 'B') {
    rt.limpDrag = true;
    rt.dragSpark += dt;
  }
}

function limpFootTarget(idx, limpIdx, rest, stride, spec, w) {
  const healthy = idx !== limpIdx;
  const u = rt.limpCycleU || 0;
  let pos = rest.clone();
  let pitch = 0;
  if (rt.limpPhase === 'A' && healthy) {
    const q = Math.min(1, u / Math.max(0.05, LIMP_PHASE_A));
    const from = rt.limpSwingFrom || rest;
    const to = rt.limpLand || rest;
    pos = from.clone().lerp(to, smooth(q));
    const s2 = Math.sin(Math.PI * q);
    pos.y = groundAt(pos.x, pos.z) + rt.mech.legs[idx].ankleH * MECH_SCALE + spec.stepLift * MECH_SCALE * s2 * s2;
    pitch = -0.18 * Math.sin(2 * Math.PI * q) * s2 * s2;
  } else if (rt.limpPhase === 'B' && !healthy) {
    const q = Math.min(1, Math.max(0, (u - LIMP_PHASE_A) / Math.max(0.05, 1 - LIMP_PHASE_A)));
    const from = rt.limpDragFrom || rt.limpPlant[idx] || rest;
    pos = from.clone().lerp(rest, smooth(q));
    pos.y = groundAt(pos.x, pos.z) + rt.mech.legs[idx].ankleH * MECH_SCALE;
  } else {
    const plant = rt.limpPlant[idx] || rest;
    pos = plant.clone();
    pos.y = groundAt(pos.x, pos.z) + rt.mech.legs[idx].ankleH * MECH_SCALE;
  }
  return { pos: rest.clone().lerp(pos, w), pitch };
}
