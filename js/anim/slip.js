import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, mechTime } from '../data/rules.js';
import { dirAngle, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { groundAt } from '../core/world.js';
import { captureFeet, releaseFeet, restFootWorld, smooth } from './feet.js';

export const SLIP_DUR = 2.3;

function footY(idx, x, z) {
  return groundAt(x, z) + rt.mech.legs[idx].ankleH * MECH_SCALE;
}

function placeOnGround(pos, idx) {
  pos.y = footY(idx, pos.x, pos.z);
  return pos;
}

// Drop the hips just enough that both planted feet stay inside the two-bone reach.
// Uses the undropped hip height so the pose does not pop back up on the next frame.
function dropForFeet() {
  const m = rt.mech;
  m.root.updateMatrixWorld(true);
  let drop = (m.kind === 'light' ? 0.26 : 0.22) * MECH_SCALE;
  const restHipY = m.root.position.y + m.pelvisY * MECH_SCALE;
  for (let i = 0; i < 2; i++) {
    const L = m.legs[i];
    const hip = new THREE.Vector3();
    L.hip.getWorldPosition(hip);
    const foot = rt.footCtl[i].pos;
    const horiz = Math.hypot(foot.x - hip.x, foot.z - hip.z);
    const maxD = (L.L1 + L.L2) * MECH_SCALE * 0.96;
    const vert = restHipY - foot.y;
    if (horiz >= maxD - 0.02 * MECH_SCALE) {
      drop = Math.max(drop, vert - 0.08 * MECH_SCALE);
      continue;
    }
    const dist = Math.hypot(horiz, vert);
    if (dist > maxD) {
      const needVert = Math.sqrt(Math.max(0.04 * MECH_SCALE, maxD * maxD - horiz * horiz));
      drop = Math.max(drop, vert - needVert + 0.05 * MECH_SCALE);
    }
  }
  const maxDrop = (m.kind === 'light' ? 0.9 : 0.75) * MECH_SCALE;
  // pelvis.position is in the unscaled local frame; root scale turns this back into the world drop.
  return Math.min(maxDrop, Math.max(0, drop)) / MECH_SCALE;
}

function captureCurrentFeet() {
  rt.footCtl = [0, 1].map(i => {
    const p = new THREE.Vector3();
    rt.mech.legs[i].ankle.getWorldPosition(p);
    return { pos: p, yaw: rt.mech.root.rotation.y, pitch: 0 };
  });
}

function planSlip(a) {
  captureCurrentFeet();
  a.fromFeet = rt.footCtl.map(f => f.pos.clone());
  // Capture the pose that was actually rendered, including walk bob.
  a.fromBob = rt.mech.pelvis.position.y - rt.mech.pelvisY;
  a.fromPitch = rt.mech.torso.rotation.x;
  a.fromRoll = rt.mech.torso.rotation.z;
  a.fromDrop = rt.slipDrop;
  rt.slipHoldBob = a.fromBob;
  rt.slipHoldPitch = a.fromPitch;
  rt.slipHoldRoll = a.fromRoll;
  a.blend = ANIM.shared.slipBlend;
  a.runSlide = a.fromRun ? ANIM.shared.slipRunSlide * MECH_SCALE : 0;
  a.root0 = rt.mech.root.position.clone();
  a.yaw0 = rt.mech.root.rotation.y;
  a.yaw1 = dirAngle(S.facing);
  a.slideLeg = rt.landLeg === 0 || rt.landLeg === 1 ? rt.landLeg : (a.shift > 0 ? 1 : 0);
  a.rearLeg = 1 - a.slideLeg;
  a.slideStart = rt.footCtl[a.slideLeg].pos.clone();
  a.rearPos = rt.footCtl[a.rearLeg].pos.clone();
  const fwd = new THREE.Vector3(Math.sin(a.yaw0), 0, Math.cos(a.yaw0));
  a.fwd = fwd;
  const dist = (rt.mech.kind === 'light' ? 1.35 : 1.15) * MECH_SCALE;
  a.slideEnd = a.slideStart.clone().addScaledVector(fwd, dist);
  placeOnGround(a.slideEnd, a.slideLeg);
  a.slideT = mechTime(ANIM.shared.slipSlide);
  a.holdT = mechTime(ANIM.shared.slipHold);
  a.recoverT = mechTime(ANIM.shared.slipRecover);
  a.dur = a.slideT + a.holdT + a.recoverT;
  a.planned = true;
  a.recover = null;
}

function setFoot(idx, pos, yaw, pitch = 0) {
  const f = rt.footCtl[idx];
  f.pos.copy(pos);
  f.yaw = yaw;
  f.pitch = pitch;
}

function planRecover(a) {
  const yawMid = a.yaw0 + shortAngle(a.yaw1 - a.yaw0) * 0.45;
  a.recover = {
    rearFrom: rt.footCtl[a.rearLeg].pos.clone(),
    rearTo: restFootWorld(a.rearLeg, a.yaw1),
    slideFrom: rt.footCtl[a.slideLeg].pos.clone(),
    slideTo: restFootWorld(a.slideLeg, a.yaw1),
    yawMid,
  };
}

function stepFoot(from, to, q, idx, yaw) {
  const sq = smooth(q);
  const pos = from.clone().lerp(to, sq);
  const lift = Math.sin(Math.PI * q);
  pos.y = from.y + (to.y - from.y) * sq + 0.22 * MECH_SCALE * lift * lift;
  setFoot(idx, pos, yaw, -0.1 * Math.sin(Math.PI * q));
}

function applySlipCurve(a, drop, pitch, roll) {
  rt.slipDrop = drop;
  rt.slipPitch = pitch;
  rt.slipRoll = roll;
}

export function updateSlip(a, dt) {
  if (!a.planned) planSlip(a);
  a.t += dt;
  const t = a.t;
  // One ease from the captured pose to the slip pose. Blend only slows the start.
  const enterT = a.blend + a.slideT;
  const startDrop = -(a.fromBob || 0);
  rt.slipBlend = 1;
  rt.slipPhase = 'slide';

  if (t < enterT) {
    const u = smooth(Math.min(1, t / Math.max(1e-4, enterT)));
    const footU = t < a.blend ? 0 : smooth((t - a.blend) / Math.max(1e-4, a.slideT));
    for (let i = 0; i < 2; i++) {
      const from = a.fromFeet[i];
      const to = i === a.slideLeg ? a.slideStart.clone().lerp(a.slideEnd, footU) : a.rearPos;
      const pos = from.clone().lerp(to, t < a.blend ? smooth(t / Math.max(1e-4, a.blend)) : 1);
      if (i === a.slideLeg && t >= a.blend) placeOnGround(pos, i);
      setFoot(i, pos, a.yaw0);
    }
    if (a.runSlide) rt.mech.root.position.copy(a.root0).addScaledVector(a.fwd, a.runSlide * u);
    rt.mech.root.rotation.y = a.yaw0;
    applySlipCurve(
      a,
      startDrop + (dropForFeet() - startDrop) * u,
      a.fromPitch + (ANIM.shared.slipPitch - a.fromPitch) * u,
      a.fromRoll * (1 - u),
    );
    return false;
  }

  const ts = t - enterT;
  if (ts < a.holdT) {
    rt.slipPhase = 'hold';
    setFoot(a.slideLeg, a.slideEnd, a.yaw0);
    setFoot(a.rearLeg, a.rearPos, a.yaw0);
    rt.mech.root.rotation.y = a.yaw0;
    applySlipCurve(a, dropForFeet(), ANIM.shared.slipPitch, 0);
  } else {
    rt.slipPhase = 'recover';
    if (!a.recover) planRecover(a);
    const u = Math.min(1, (ts - a.holdT) / a.recoverT);
    const e = smooth(u);
    const yaw = a.yaw0 + shortAngle(a.yaw1 - a.yaw0) * e;
    rt.mech.root.rotation.y = yaw;
    if (u < 0.5) {
      const q = u / 0.5;
      stepFoot(a.recover.rearFrom, a.recover.rearTo, q, a.rearLeg, yaw);
      const hold = a.slideEnd.clone();
      placeOnGround(hold, a.slideLeg);
      setFoot(a.slideLeg, hold, a.yaw0);
    } else {
      const rear = a.recover.rearTo.clone();
      placeOnGround(rear, a.rearLeg);
      setFoot(a.rearLeg, rear, yaw);
      stepFoot(a.recover.slideFrom, a.recover.slideTo, (u - 0.5) / 0.5, a.slideLeg, yaw);
    }
    applySlipCurve(a, dropForFeet() * (1 - e), ANIM.shared.slipPitch * (1 - e), 0);
  }

  if (ts >= a.holdT + a.recoverT) {
    rt.mech.root.rotation.y = a.yaw1;
    applySlipCurve(a, 0, 0, 0);
    rt.slipPhase = null;
    rt.slipBlend = 0;
    releaseFeet();
    return true;
  }
  return false;
}
