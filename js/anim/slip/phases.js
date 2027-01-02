import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE } from '../../data/rules.js';
import { R } from '../../core/hex.js';
import { rt } from '../../core/runtime.js';
import { groundAt } from '../../core/world.js';
import { smooth } from '../feet.js';
import { restFootAt, setUnshiftedRoot, unshiftedRoot } from './fall.js';
import { counterLean, frictionCurve, keyPose, slideAxes, smoother, yawToward } from './poses.js';
import { spawnImpactFx, spawnSlipFx } from './terrain.js';

function footY(idx, x, z) {
  return groundAt(x, z) + rt.mech.legs[idx].ankleH * MECH_SCALE;
}

function plant(idx, pos, yaw, pitch = 0) {
  const f = rt.footCtl[idx];
  f.pos.copy(pos);
  f.pos.y = footY(idx, f.pos.x, f.pos.z);
  f.yaw = yaw;
  f.pitch = pitch;
}

function stepFoot(from, to, q, idx, yaw, liftAmt = 0.20) {
  const sq = smooth(q);
  const pos = from.clone().lerp(to, sq);
  const lift = Math.sin(Math.PI * q);
  pos.y = from.y + (to.y - from.y) * sq + liftAmt * MECH_SCALE * lift * lift;
  const f = rt.footCtl[idx];
  f.pos.copy(pos);
  if (q > 0.92) f.pos.y = footY(idx, pos.x, pos.z);
  f.yaw = yaw;
  f.pitch = -0.12 * Math.sin(Math.PI * q);
}

function writeBody(ctx, drop, pitch, roll, flail, t) {
  const lag = Math.max(0.04, ANIM[rt.mech.kind].armLag * (rt.mech.kind === 'light' ? 0.65 : 1.2));
  const wave = Math.sin(t * (ctx.feel.flailFreq || (rt.mech.kind === 'light' ? 15 : 8.5)));
  const want0 = flail * (0.55 + 0.45 * wave);
  const want1 = flail * (0.55 - 0.45 * wave);
  if (!rt.slipArmLag) rt.slipArmLag = [0, 0];
  const k = Math.min(1, (ctx._dt || 0.016) / lag);
  rt.slipArmLag[0] += (want0 - rt.slipArmLag[0]) * k;
  rt.slipArmLag[1] += (want1 - rt.slipArmLag[1]) * k;
  rt.slipDrop = drop;
  rt.slipPitch = pitch;
  rt.slipRoll = roll;
  rt.slipArm = [rt.slipArmLag[0] * 0.35, rt.slipArmLag[1] * 0.35];
  rt.slipArmOut = [rt.slipArmLag[0], rt.slipArmLag[1]];
  ctx._lastBody = { drop, pitch, roll, flail };
}

// Steer root (x, y, z) and yaw continuously from captured state to rolled target hex & facing.
// Uses C1 Hermite interpolation from (fromRoot, fromVel) -> (targetRoot, 0) for inertialization continuity.
export function steerRoot(ctx, t) {
  const total = Math.max(1e-4, ctx.totalT);
  const u = Math.max(0, Math.min(1, t / total));
  const dt = ctx._dt || 0.016;

  let x, z;
  if (ctx.blocked) {
    // Slide out toward the hex edge against the obstacle, impact, then settle at hex center.
    const hitU = 0.55;
    const edgeDist = 0.42 * R;
    const ex = ctx.fromRoot.x + ctx.dir.x * edgeDist;
    const ez = ctx.fromRoot.z + ctx.dir.z * edgeDist;
    if (u < hitU) {
      const f = frictionCurve(u / hitU, ctx.friction, ctx.jerk);
      x = ctx.fromRoot.x + (ex - ctx.fromRoot.x) * f;
      z = ctx.fromRoot.z + (ez - ctx.fromRoot.z) * f;
    } else {
      if (!ctx.obstacleHitOnce) {
        ctx.obstacleHitOnce = true;
        rt.camShake = ctx.feel.shake * MECH_SCALE * 1.9;
        spawnImpactFx(ctx.terrain, new THREE.Vector3(ex, ctx.curY, ez), ctx.dir, 1.15);
      }
      const s = smoother((u - hitU) / (1 - hitU));
      x = ex + (ctx.targetRoot.x - ex) * s;
      z = ez + (ctx.targetRoot.z - ez) * s;
    }
  } else {
    // C1 Hermite: p(0)=fromRoot, p'(0)=v0, p(1)=targetRoot, p'(1)=0.
    const maxV0 = 0.75 * R;
    const v0x = ctx.fromVel.x * total;
    const v0z = ctx.fromVel.z * total;
    const vLen = Math.hypot(v0x, v0z);
    const scale = vLen > maxV0 ? maxV0 / vLen : 1;
    const mx = v0x * scale, mz = v0z * scale;
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    x = h00 * ctx.fromRoot.x + h10 * mx + h01 * ctx.targetRoot.x;
    z = h00 * ctx.fromRoot.z + h10 * mz + h01 * ctx.targetRoot.z;
  }

  const targetY = groundAt(x, z);
  // Smooth vertical drop when sliding into a lower hex.
  ctx.curY += (targetY - ctx.curY) * Math.min(1, dt * 14);
  if (u >= 0.999) ctx.curY = targetY;
  setUnshiftedRoot(x, ctx.curY, z);

  // Smooth yaw integration toward rolled finalFacing (never snaps).
  const lossEnd = ctx.lossT / total;
  const uYaw = u <= lossEnd * 0.4 ? 0 : (u - lossEnd * 0.4) / Math.max(1e-4, 1 - lossEnd * 0.4);
  const spin = ctx.profile.spinYaw * Math.sin(Math.PI * Math.min(1, u / Math.max(0.2, lossEnd + 0.25))) * (ctx.slipFoot === 0 ? 1 : -1);
  const yaw = yawToward(ctx.yaw0, ctx.yaw1, smoother(uYaw)) + spin;
  rt.mech.root.rotation.y = yaw;
  return yaw;
}

// Phase 1: Loss of footing (~0.2 s).
// Slipping foot slides along momentum + friction; COM leaves support; torso counter-leans.
export function applyLoss(ctx, u, t, yaw) {
  const f = frictionCurve(u, ctx.friction, ctx.jerk);
  const e = smooth(u);
  const pose = keyPose('loss', ctx.feel);
  const lean = counterLean(ctx.dir, yaw, pose.pitch, pose.roll);
  const { side } = slideAxes(ctx.dir);

  const slipStart = ctx.fromFeet[ctx.slipFoot];
  const latSign = ctx.slipFoot === 0 ? 1 : -1;
  const slipPos = slipStart.clone()
    .addScaledVector(ctx.dir, ctx.dist * 0.65 * f)
    .addScaledVector(side, ctx.profile.splitLat * MECH_SCALE * latSign * e);
  plant(ctx.slipFoot, slipPos, yaw, 0.10 * e);
  plant(ctx.braceFoot, ctx.fromFeet[ctx.braceFoot], yaw, 0);

  const targetDrop = pose.drop + pose.brace * 0.35 + ctx.profile.buckleDrop * MECH_SCALE;
  const targetPitch = lean.pitch + ctx.profile.pitchBias * 0.55;
  const targetRoll = lean.roll + ctx.profile.rollBias * 0.6 * (ctx.fallSide || 1);

  const drop = (-(ctx.fromBob || 0)) * (1 - e) + targetDrop * e;
  const pitch = ctx.fromPitch + (targetPitch - ctx.fromPitch) * e;
  const roll = ctx.fromRoll + (targetRoll - ctx.fromRoll) * e;
  writeBody(ctx, drop, pitch, roll, pose.flail * e, t);
  rt.slipPhase = 'loss';

  if (!ctx.fxOnce && u > 0.08) {
    ctx.fxOnce = true;
    spawnSlipFx(ctx.terrain, rt.footCtl[ctx.slipFoot].pos, ctx.dir, 1);
  }
}

function ensureCatchPlan(ctx, yaw) {
  if (ctx.catchPlan) return ctx.catchPlan;
  const base = unshiftedRoot();
  const { side } = slideAxes(ctx.dir);
  const stepDist = Math.max(0.28, ctx.feel.stagger * 1.1) * MECH_SCALE;
  const bFrom = rt.footCtl[ctx.braceFoot].pos.clone();
  const sFrom = rt.footCtl[ctx.slipFoot].pos.clone();
  // Catch step 1: support foot steps toward the moving COM / fall direction.
  const bTo = restFootAt(ctx.braceFoot, yaw, new THREE.Vector3(), base)
    .addScaledVector(ctx.dir, stepDist * 0.75)
    .addScaledVector(side, (ctx.braceFoot === 0 ? 0.15 : -0.15) * MECH_SCALE);
  // Catch step 2 (run/arc/jump): slipping foot tries a second stumbling step.
  const sTo = restFootAt(ctx.slipFoot, yaw, new THREE.Vector3(), base)
    .addScaledVector(ctx.dir, stepDist * 1.05)
    .addScaledVector(side, (ctx.slipFoot === 0 ? 0.18 : -0.18) * MECH_SCALE);

  ctx.lossEnd = { ...(ctx._lastBody || { drop: 0.25, pitch: 0, roll: 0, flail: 0.3 }) };
  ctx.catchPlan = { bFrom, bTo, sFrom, sTo, steps: ctx.profile.catchSteps || 1 };
  return ctx.catchPlan;
}

// Phase 2: Balance struggle (0.4–0.8 s).
// 1 or 2 catch steps toward the fall direction, counter-leaning torso, flailing arms.
export function applyStruggle(ctx, u, t, yaw) {
  const plan = ensureCatchPlan(ctx, yaw);
  const pose = keyPose(plan.steps >= 2 && u > 0.5 ? 'stagger' : 'catch', ctx.feel);
  const lean = counterLean(ctx.dir, yaw, pose.pitch, pose.roll);

  if (plan.steps >= 2) {
    if (u < 0.5) {
      const q = u / 0.5;
      stepFoot(plan.bFrom, plan.bTo, q, ctx.braceFoot, yaw, 0.22);
      plant(ctx.slipFoot, plan.sFrom, yaw, 0.06 * (1 - q));
      if (!ctx.stepFxOnce[0] && q > 0.85) {
        ctx.stepFxOnce[0] = true;
        rt.camShake = ctx.feel.shake * MECH_SCALE * 0.7;
        spawnSlipFx(ctx.terrain, rt.footCtl[ctx.braceFoot].pos, ctx.dir, 0.65);
      }
    } else {
      const q = (u - 0.5) / 0.5;
      plant(ctx.braceFoot, plan.bTo, yaw, 0);
      stepFoot(plan.sFrom, plan.sTo, q, ctx.slipFoot, yaw, 0.24);
      if (!ctx.stepFxOnce[1] && q > 0.85) {
        ctx.stepFxOnce[1] = true;
        rt.camShake = ctx.feel.shake * MECH_SCALE * 0.9;
        spawnSlipFx(ctx.terrain, rt.footCtl[ctx.slipFoot].pos, ctx.dir, 0.75);
      }
    }
  } else {
    const q = Math.min(1, u / 0.85);
    stepFoot(plan.bFrom, plan.bTo, q, ctx.braceFoot, yaw, 0.19);
    // Slipping foot finishes decelerating along the ground.
    const f = frictionCurve(u, ctx.friction, ctx.jerk);
    const sPos = plan.sFrom.clone().addScaledVector(ctx.dir, ctx.dist * 0.25 * f);
    plant(ctx.slipFoot, sPos, yaw, 0.05 * (1 - u));
    if (!ctx.stepFxOnce[0] && q > 0.88) {
      ctx.stepFxOnce[0] = true;
      rt.camShake = ctx.feel.shake * MECH_SCALE * 0.8;
      spawnSlipFx(ctx.terrain, rt.footCtl[ctx.braceFoot].pos, ctx.dir, 0.65);
    }
  }

  // Smoothly blend from lossEnd into dynamic balance struggle (no jump at phase boundary).
  const blendIn = smooth(Math.min(1, u / 0.35));
  const sway = Math.sin(u * Math.PI * (plan.steps >= 2 ? 2 : 1.5)) * 0.14;
  const wantDrop = pose.drop + pose.brace * (1 - u * 0.2) + ctx.profile.buckleDrop * 0.5 * MECH_SCALE;
  const wantPitch = lean.pitch + ctx.profile.pitchBias * 0.4 + sway * 0.5;
  const wantRoll = lean.roll + ctx.profile.rollBias * 0.55 * (ctx.fallSide || 1) + sway * (ctx.fallSide || 1);
  const wantFlail = pose.flail * (1.0 - 0.15 * u);

  const L0 = ctx.lossEnd;
  const drop = L0.drop + (wantDrop - L0.drop) * blendIn;
  const pitch = L0.pitch + (wantPitch - L0.pitch) * blendIn;
  const roll = L0.roll + (wantRoll - L0.roll) * blendIn;
  const flail = L0.flail + (wantFlail - L0.flail) * blendIn;
  writeBody(ctx, drop, pitch, roll, flail, t);
  rt.slipPhase = 'catch';
}

function captureStruggleEnd(ctx) {
  if (ctx.struggleEnd) return ctx.struggleEnd;
  ctx.struggleEnd = {
    ...(ctx._lastBody || { drop: 0.2, pitch: 0, roll: 0, flail: 0.2 }),
    feet: [rt.footCtl[0].pos.clone(), rt.footCtl[1].pos.clone()],
  };
  return ctx.struggleEnd;
}

// Phase 3a (slip): Successful catch -> smoothly recover to rest stance on target hex & facing.
export function applyRecover(ctx, u, t, yaw) {
  const end = captureStruggleEnd(ctx);
  const e = smoother(u);
  const base = unshiftedRoot();
  const slipTo = restFootAt(ctx.slipFoot, yaw, new THREE.Vector3(), base);
  const braceTo = restFootAt(ctx.braceFoot, yaw, new THREE.Vector3(), base);

  if (u < 0.5) {
    plant(ctx.slipFoot, end.feet[ctx.slipFoot], yaw, 0.03 * (1 - u * 2));
    stepFoot(end.feet[ctx.braceFoot], braceTo, u / 0.5, ctx.braceFoot, yaw, 0.14);
  } else {
    plant(ctx.braceFoot, braceTo, yaw, 0);
    stepFoot(end.feet[ctx.slipFoot], slipTo, (u - 0.5) / 0.5, ctx.slipFoot, yaw, 0.14);
  }

  writeBody(ctx, end.drop * (1 - e), end.pitch * (1 - e), end.roll * (1 - e), end.flail * (1 - e), t);
  rt.slipPhase = 'recover';
}

// Phase 3b (fall): Failed catch -> seamless collapse into rolled landingSide ('front' | 'back' | 'side').
export function applyImpact(ctx, u, t, yaw) {
  const end = captureStruggleEnd(ctx);
  const fallE = u * u; // gravity acceleration into ground impact
  const fallS = smoother(u);
  const base = unshiftedRoot();

  // Fallen foot target depends on landingSide.
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const footShift = ctx.landingSide === 'front' ? -0.35 * MECH_SCALE
    : ctx.landingSide === 'back' ? 0.38 * MECH_SCALE
    : 0;
  for (let i = 0; i < 2; i++) {
    const rest = restFootAt(i, yaw, new THREE.Vector3(), base).addScaledVector(fwd, footShift);
    const pos = end.feet[i].clone().lerp(rest, fallS);
    plant(i, pos, yaw, ctx.landingSide === 'front' ? -0.25 * fallS : 0);
  }

  writeBody(ctx, end.drop * (1 - fallS), end.pitch * (1 - fallS), end.roll * (1 - fallS), end.flail * (1 - fallS), t);
  rt.fallPose = fallE;
  rt.slipSlide = ctx.dir.clone();
  rt.slipPhase = 'fall';

  if (!ctx.impactOnce && u >= 0.72) {
    ctx.impactOnce = true;
    rt.camShake = ctx.feel.shake * MECH_SCALE * 1.75;
    spawnImpactFx(ctx.terrain, base, ctx.dir, 1.35);
  }
}
