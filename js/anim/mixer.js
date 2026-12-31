import * as THREE from 'three';
import { MECH } from '../data/mechs.js';
import { ANIM } from '../data/anim-config.js';
import { LIMP_THRESHOLD, MECH_SCALE } from '../data/rules.js';
import { rt } from '../core/runtime.js';
import { S, legDmgIndex } from '../core/state.js';

import { smooth } from './feet.js';
import { clipById } from './clips/registry.js';
import { blendTime, matchEntry, resolveClip } from './transition.js';

// Chooses the active clip, samples it, and layers idle, bob, arms and effects.
export function mixPose(t, dt) {
  const m = rt.mech;
  const spec = MECH[m.kind];
  const bob = ANIM[m.kind];
  const stride = bob.stride * MECH_SCALE;
  const strideScale = (rt.gaitBack || rt.gaitStrafe) ? ANIM.shared.backStride : 1;
  const cyc = stride * 2 * strideScale;
  const ph = (rt.gaitDist / cyc) * Math.PI * 2 + spec.gaitPhase;
  const controlled = !!(rt.footCtl[0] || rt.footCtl[1]);
  const w = (controlled && !rt.slipPhase) ? 0 : rt.walkWeight;
  const limpIdx = m.legs.findIndex(L => S.legDmg[legDmgIndex(L.side)] >= LIMP_THRESHOLD && S.legDmg[legDmgIndex(L.side)] < 100);
  const still = S.shutdown || S.fallen || rt.fallPose > 0.15;
  if (rt.idleAmp == null) rt.idleAmp = 1;
  rt.idleAmp += ((still ? 0 : 1) - rt.idleAmp) * Math.min(1, dt / Math.max(0.05, ANIM.shared.idleFade));
  if (rt.restartJolt > 0) rt.restartJolt = Math.max(0, rt.restartJolt - dt);
  if (!rt.arcActive) rt.turnLean += (0 - (rt.turnLean || 0)) * Math.min(1, dt * bob.leanRate);

  const ctx = {
    t, dt, ph, gaitDist: rt.gaitDist, walkWeight: w, stride, scale: MECH_SCALE,
    stepLift: bob.stepLift * MECH_SCALE, amp: bob.amp, runAmp: bob.runAmp, backAmp: bob.backAmp,
    crouch: bob.crouch, turnAmp: bob.turnAmp, sides: m.legs.map(L => L.side),
    arcSide: rt.arcSide, turnLean: rt.turnLean, idleAmp: rt.idleAmp,
    limpIdx, damagedSide: limpIdx >= 0 ? m.legs[limpIdx].side : 1,
    jumpLift: rt.jumpLift, fallPose: rt.fallPose, crouchPose: rt.crouchPose,
    shutPose: rt.shutPose, shutdown: S.shutdown, restartJolt: rt.restartJolt,
    slipDrop: rt.slipDrop, slipPitch: rt.slipPitch, footfall: false, limpLand: false,
  };

  const wanted = pickClip(controlled, limpIdx, w);
  const clipId = resolveClip(wanted, ctx);
  if (clipId !== rt.clipId) {
    matchEntry(rt.clipId || clipId, clipId, ctx);
    rt.prevClip = rt.clipId;
    rt.clipId = clipId;
    rt.inertial = null;
    rt.clipBlend = 0;
    rt.needInertia = true;
    ctx.ph = (rt.gaitDist / cyc) * Math.PI * 2 + spec.gaitPhase;
  }

  const contact = Math.floor(ph / Math.PI);
  if (limpIdx < 0 && w > 0.6 && contact !== rt.lastContact) {
    rt.lastContact = contact;
    rt.landLeg = contact % 2;
    ctx.footfall = true;
    rt.lastMovedFoot = rt.landLeg;
    if (bob.shake) rt.camShake = bob.shake * MECH_SCALE;
    // Footstep surface effects are on for every mech by default; a mech kind can opt out
    // with stepFx: false or scale them with stepFxScale in ANIM[kind].
    const kindCfg = ANIM[m.kind] || {};
    if (kindCfg.stepFx !== false) {
      // The foot starting its stance at this phase boundary plants now.
      const planting = ((contact % 2) + 2) % 2 === 0 ? -1 : 1;
      const idx = m.legs.findIndex(L => (L.side > 0 ? 1 : -1) === planting);
      ctx.stepFx = { leg: idx >= 0 ? idx : 0, event: rt.gaitRun ? 'run' : 'step', scale: kindCfg.stepFxScale ?? 1 };
    }
  }
  if (limpIdx >= 0 && w > 0.05 && !controlled) {
    const u = ((rt.gaitDist / Math.max(0.2, stride)) % 1 + 1) % 1;
    const phase = u < ANIM.shared.limpPhaseA ? 'A' : 'B';
    if (rt.limpPhase !== phase && phase === 'B') {
      ctx.limpLand = true;
      rt.limpImpact = 1;
      if (bob.shake) rt.camShake = bob.shake * MECH_SCALE * 1.35;
      ctx.stepFx = (ANIM[m.kind] || {}).stepFx === false ? null : { leg: 1 - limpIdx, event: 'step', scale: 2 * ((ANIM[m.kind] || {}).stepFxScale ?? 1) }; // healthy foot lands harder while limping
      rt.sparkBurst = 8;
    }
    rt.limpPhase = phase;
    rt.limpDrag = phase === 'B';
    rt.limpCycleU = u;
  } else if (limpIdx < 0) {
    rt.limpPhase = null;
    rt.limpDrag = false;
  }

  const clip = clipById(clipId);
  const sampled = clip.sample(t, ANIM.clips?.[clipId]?.defaults || clip.defaults, ctx);
  const idle = clipById('idle').sample(t, clipById('idle').defaults, ctx);

  const pose = {
    clipId,
    pelvis: { x: 0, y: 0, z: 0 },
    pelvisRoll: rt.turnLean || 0,
    torso: { pitch: 0, roll: 0, yaw: rt.twistVis },
    arms: [0, 0],
    feet: sampled.feet,
    useFootCtl: !!sampled.useFootCtl || controlled,
    stepFx: ctx.stepFx || null,
    jump: !!sampled.jump,
    fallPose: rt.fallPose,
  };

  const slipFade = 1;
  pose.pelvis.y += idle.pelvis.y * (1 - w);
  pose.arms = idle.arms.map(v => v * (1 - w));

  if (clipId === 'limp') {
    pose.pelvis.y += sampled.pelvis.y;
    pose.pelvisRoll += sampled.pelvisRoll || 0;
    pose.torso.roll += sampled.torso.roll;
    pose.torso.pitch += sampled.torso.pitch;
    if (rt.limpImpact > 0) {
      rt.limpImpact = Math.max(0, rt.limpImpact - dt * 4.5);
      pose.pelvis.y -= (ANIM.shared.limpImpact * rt.limpImpact + 0.03 * Math.sin(rt.limpImpact * Math.PI)) * MECH_SCALE;
    }
  } else if (sampled.pelvis) {
    pose.pelvis.x += (sampled.pelvis.x || 0) * slipFade;
    pose.pelvis.y += (sampled.pelvis.y || 0) * slipFade;
    pose.pelvisRoll += sampled.torso?.roll || 0;
    pose.torso.yaw += sampled.torso?.yaw || 0;
  }

  const wantArm = bob.amp * w;
  rt.armLag += (wantArm - rt.armLag) * Math.min(1, dt / Math.max(0.02, bob.armLag));
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1;
    pose.arms[i] += Math.sin(ph + (s > 0 ? 0 : Math.PI)) * ANIM.shared.armSwing * w + rt.armLag * 0.8;
  }

  if (clipId === 'jump') pose.pelvis.y += sampled.pelvis.y;
  if (rt.jumpBrace > 0.001 && clipId === 'jump') {
    // Subtle brace while the jets burn and the mech is still on the ground.
    const J = ANIM.shared.jump || {};
    const b = rt.jumpBrace;
    pose.pelvis.y -= b * (J.braceCrouch ?? 0.05) * MECH_SCALE;
    const sh = b * (J.braceShake ?? 0.012) * MECH_SCALE;
    pose.pelvis.x += Math.sin(rt.clock.elapsedTime * 47) * sh;
    pose.pelvis.z += Math.sin(rt.clock.elapsedTime * 39 + 1.3) * sh;
  }
  if (rt.jumpLand && rt.anims[0]?.type === 'jump') {
    const J = ANIM.shared.jump || {};
    const plan = rt.jumpLand;
    const hold = Math.max(0, J.groundHoldSec || 0);
    const s = rt.anims[0].e - hold;
    const deg = Math.PI / 180;
    const reachSec = Math.max(0.01, J.landReachSec ?? 0.3);
    const firstContact = plan.contact[plan.first];
    // Lean back while the legs reach forward, easing in before the first contact.
    const leanIn = smooth(THREE.MathUtils.clamp((s - (firstContact - reachSec - 0.15)) / (reachSec + 0.15), 0, 1));
    const after = Math.max(0, s - plan.F);
    const settle = 1 - smooth(THREE.MathUtils.clamp(after / Math.max(0.05, plan.crouchSec + plan.recoverSec), 0, 1));
    const leanBack = (J.landLeanBackDeg ?? 10) * deg * leanIn * (s < plan.F ? 1 : settle);
    // Slight forward pitch during absorption, peaking at full compression.
    const tc = s - firstContact;
    let fwd = 0;
    if (tc > 0) {
      const span = plan.crouchSec + plan.recoverSec;
      const fp = Math.sin(Math.PI * THREE.MathUtils.clamp(tc / span, 0, 1));
      fwd = (J.landTorsoPitchDeg ?? 6) * deg * fp * fp;
    }
    pose.torso.pitch += fwd - leanBack;
    if (rt.jumpLandCrouch) pose.pelvis.y -= rt.jumpLandCrouch;
    // Arms lag the pelvis compression and settle afterwards.
    const lag = Math.max(0, J.landArmLagSec ?? 0.18);
    const armDrop = tc > lag ? landArmCurve(tc - lag, J) : 0;
    const armAmp = (J.landArmSwingDeg ?? 12) * deg;
    pose.arms[0] += armDrop * armAmp;
    pose.arms[1] += armDrop * armAmp;
  }
  if (clipId === 'turn') pose.pelvis.y += sampled.pelvis.y;
  if (rt.slipPhase) {
    pose.pelvis.y -= rt.slipDrop || 0;
    pose.torso.pitch += rt.slipPitch || 0;
    pose.torso.roll += rt.slipRoll || 0;
    pose.arms[0] += rt.slipArm?.[0] || 0;
    pose.arms[1] += rt.slipArm?.[1] || 0;
    pose.armOut = [rt.slipArmOut?.[0] || 0, rt.slipArmOut?.[1] || 0];
  }
  pose.pelvisRoll += rt.sway.roll;
  pose.torso.roll += rt.sway.roll * 0.8;
  pose.torso.pitch += rt.sway.pitch;

  const crouch = Math.max(S.fallen || rt.fallPose > 0.01 ? 0 : rt.shutPose, rt.crouchPose);
  pose.crouch = crouch;
  pose.crouchDrop = spec.crouchDrop;
  if (rt.fallPose > 0.001) {
    const armFall = rt.fallPose * rt.fallPose * (3 - 2 * rt.fallPose);
    pose.arms[0] -= armFall * 0.3;
    pose.arms[1] -= armFall * 0.3;
  }
  pose.walkWeight = w;
  pose.stride = stride;
  pose.limpIdx = limpIdx;
  pose.sampled = sampled;
  applyInertia(pose, dt);
  return pose;
}

function channels(pose) {
  const feet = pose.feet || [{ dz: 0, lift: 0 }, { dz: 0, lift: 0 }];
  return [
    pose.pelvis.x, pose.pelvis.y, pose.pelvis.z, pose.pelvisRoll,
    pose.torso.pitch, pose.torso.roll, pose.torso.yaw,
    pose.arms[0], pose.arms[1],
    feet[0]?.dz || 0, feet[0]?.lift || 0, feet[1]?.dz || 0, feet[1]?.lift || 0,
  ];
}

function writeChannels(pose, v) {
  pose.pelvis.x = v[0]; pose.pelvis.y = v[1]; pose.pelvis.z = v[2]; pose.pelvisRoll = v[3];
  pose.torso.pitch = v[4]; pose.torso.roll = v[5]; pose.torso.yaw = v[6];
  pose.arms[0] = v[7]; pose.arms[1] = v[8];
  if (pose.feet) {
    // Planted feet stay where the gait put them. Inertialization must not slide them.
    if ((pose.feet[0].lift || 0) >= 0.01) { pose.feet[0].dz = v[9]; pose.feet[0].lift = Math.max(0, v[10]); }
    if ((pose.feet[1].lift || 0) >= 0.01) { pose.feet[1].dz = v[11]; pose.feet[1].lift = Math.max(0, v[12]); }
  }
}

function decay(x0, v0, t, T) {
  if (t >= T || T <= 0) return 0;
  const omega = 5 / T;
  return (x0 + (v0 + omega * x0) * t) * Math.exp(-omega * t);
}

function applyInertia(pose, dt) {
  const now = channels(pose);
  if (rt.needInertia && rt.rendered) {
    rt.needInertia = false;
    const prev = rt.rendered;
    const prev2 = rt.renderedPrev || prev;
    rt.inertial = {
      t: 0,
      T: blendTime(rt.prevClip, pose.clipId),
      x0: now.map((v, i) => prev[i] - v),
      v0: now.map((v, i) => ((prev[i] - prev2[i]) / Math.max(dt, 1e-3)) - 0),
    };
  }
  if (rt.inertial) {
    rt.inertial.t += dt;
    const out = now.map((v, i) => v + decay(rt.inertial.x0[i], rt.inertial.v0[i], rt.inertial.t, rt.inertial.T));
    writeChannels(pose, out);
    if (rt.inertial.t >= rt.inertial.T) rt.inertial = null;
  }
  rt.renderedPrev = rt.rendered;
  rt.rendered = channels(pose);
}

function pickClip(controlled, limpIdx, w) {
  if (rt.slipPhase || rt.anims[0]?.type === 'slip') return 'slip';
  if (rt.fallPose > 0.01 || S.fallen || rt.anims[0]?.type === 'fall' || rt.anims[0]?.type === 'standup') return 'fall';
  if (rt.jumpLift > 0 || rt.anims[0]?.type === 'jump') return 'jump';
  if (rt.shuffleActive || controlled) return 'turn';
  if (S.shutdown || rt.shutPose > 0.01) return 'shutdown';
  if (limpIdx >= 0 && w > 0.001) return 'limp';
  if (rt.arcActive) return 'arc';
  if (rt.gaitStrafe) return 'strafe';
  if (rt.gaitBack) return 'back';
  if (rt.gaitRun && w > 0.001) return 'run';
  if (w > 0.001) return 'walk';
  return 'idle';
}

function landArmCurve(tc, J) {
  if (tc <= 0) return 0;
  const down = Math.max(0.02, J.landArmDropSec ?? 0.35);
  const back = Math.max(0.02, J.landArmRecoverSec ?? 1.0);
  if (tc < down) { const a = tc / down; return a * a * (3 - 2 * a); }
  const r = (tc - down) / back;
  if (r >= 1) return 0;
  return 1 - r * r * (3 - 2 * r);
}
