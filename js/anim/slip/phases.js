import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE } from '../../data/rules.js';
import { rt } from '../../core/runtime.js';
import { groundAt } from '../../core/world.js';
import { restFootWorld, smooth } from '../feet.js';
import { counterLean, keyPose, yawToward } from './poses.js';
import { spawnSlipFx } from './terrain.js';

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

function stepFoot(from, to, q, idx, yaw) {
  const sq = smooth(q);
  const pos = from.clone().lerp(to, sq);
  const lift = Math.sin(Math.PI * q);
  pos.y = from.y + (to.y - from.y) * sq + 0.18 * MECH_SCALE * lift * lift;
  const f = rt.footCtl[idx];
  f.pos.copy(pos);
  if (q > 0.92) f.pos.y = footY(idx, pos.x, pos.z);
  f.yaw = yaw;
  f.pitch = -0.1 * Math.sin(Math.PI * q);
}

function writeBody(ctx, drop, pitch, roll, flail, t) {
  const lag = Math.max(0.04, ANIM[rt.mech.kind].armLag * (rt.mech.kind === 'light' ? 0.7 : 1.15));
  const wave = Math.sin(t * (rt.mech.kind === 'light' ? 14 : 9));
  const want0 = flail * (0.55 + 0.45 * wave);
  const want1 = flail * (0.55 - 0.45 * wave);
  if (!rt.slipArmLag) rt.slipArmLag = [0, 0];
  rt.slipArmLag[0] += (want0 - rt.slipArmLag[0]) * Math.min(1, (ctx._dt || 0.016) / lag);
  rt.slipArmLag[1] += (want1 - rt.slipArmLag[1]) * Math.min(1, (ctx._dt || 0.016) / lag);
  rt.slipDrop = drop;
  rt.slipPitch = pitch;
  rt.slipRoll = roll;
  rt.slipArm = [rt.slipArmLag[0] * 0.35, rt.slipArmLag[1] * 0.35];
  rt.slipArmOut = [rt.slipArmLag[0], rt.slipArmLag[1]];
}

function slideFoot(ctx, u) {
  const start = ctx.fromFeet[ctx.slipFoot];
  const pos = start.clone().addScaledVector(ctx.dir, ctx.dist * u);
  plant(ctx.slipFoot, pos, ctx.yaw0, 0.08 * u);
  plant(ctx.braceFoot, ctx.fromFeet[ctx.braceFoot], ctx.yaw0);
}

export function applyLoss(ctx, u, t) {
  const e = smooth(u);
  const pose = keyPose('loss', ctx.feel);
  const lean = counterLean(ctx.dir, ctx.yaw0, pose.pitch, pose.roll);
  slideFoot(ctx, e);
  const drop = (-(ctx.fromBob || 0)) * (1 - e) + (pose.drop + pose.brace * 0.35) * e;
  const pitch = ctx.fromPitch + (lean.pitch - ctx.fromPitch) * e;
  const roll = ctx.fromRoll + (lean.roll - ctx.fromRoll) * e;
  writeBody(ctx, drop, pitch, roll, pose.flail * e, t);
  rt.slipPhase = 'loss';
  rt.mech.root.rotation.y = ctx.yaw0;
  if (!ctx.fxOnce && u > 0.08) {
    ctx.fxOnce = true;
    spawnSlipFx(ctx.terrain, rt.footCtl[ctx.slipFoot].pos, ctx.dir, 1);
  }
}

export function applyCatch(ctx, u, t) {
  const e = smooth(u);
  const pose = keyPose(ctx.stagger && u > 0.45 ? 'stagger' : 'catch', ctx.feel);
  const lean = counterLean(ctx.dir, ctx.yaw0, pose.pitch, pose.roll);
  plant(ctx.slipFoot, ctx.fromFeet[ctx.slipFoot].clone().addScaledVector(ctx.dir, ctx.dist), ctx.yaw0, 0.06);
  if (ctx.stagger && u > 0.35) {
    if (!ctx.staggerFrom) {
      ctx.staggerFrom = rt.footCtl[ctx.braceFoot].pos.clone();
      ctx.staggerTo = ctx.staggerFrom.clone().addScaledVector(ctx.dir, -ctx.feel.stagger * MECH_SCALE);
    }
    const q = Math.min(1, (u - 0.35) / 0.65);
    stepFoot(ctx.staggerFrom, ctx.staggerTo, q, ctx.braceFoot, ctx.yaw0);
  } else {
    plant(ctx.braceFoot, ctx.fromFeet[ctx.braceFoot], ctx.yaw0);
  }
  writeBody(ctx, pose.drop + pose.brace * (1 - e * 0.25), lean.pitch, lean.roll, pose.flail, t);
  rt.slipPhase = 'catch';
  rt.mech.root.rotation.y = ctx.yaw0;
  if (!ctx.impactOnce && u > 0.2) {
    ctx.impactOnce = true;
    rt.camShake = ctx.feel.shake * MECH_SCALE;
    spawnSlipFx(ctx.terrain, rt.footCtl[ctx.braceFoot].pos, ctx.dir, 0.6);
  }
}

export function applyRecover(ctx, u, t) {
  const e = smooth(u);
  const yaw = yawToward(ctx.yaw0, ctx.yaw1, e);
  rt.mech.root.rotation.y = yaw;
  const slipFrom = ctx.fromFeet[ctx.slipFoot].clone().addScaledVector(ctx.dir, ctx.dist);
  const braceFrom = (ctx.staggerTo || ctx.fromFeet[ctx.braceFoot]).clone();
  const slipTo = restFootWorld(ctx.slipFoot, ctx.yaw1);
  const braceTo = restFootWorld(ctx.braceFoot, ctx.yaw1);
  if (u < 0.5) {
    plant(ctx.slipFoot, slipFrom, ctx.yaw0, 0.04);
    stepFoot(braceFrom, braceTo, u / 0.5, ctx.braceFoot, yaw);
  } else {
    plant(ctx.braceFoot, braceTo, yaw);
    stepFoot(slipFrom, slipTo, (u - 0.5) / 0.5, ctx.slipFoot, yaw);
  }
  const pose = keyPose('catch', ctx.feel);
  const lean = counterLean(ctx.dir, yaw, pose.pitch, pose.roll);
  writeBody(ctx, (pose.drop + pose.brace) * (1 - e), lean.pitch * (1 - e), lean.roll * (1 - e), pose.flail * (1 - e), t);
  rt.slipPhase = 'recover';
}

export function applyFallPhase(ctx, u, t) {
  const e = smooth(u);
  const pose = keyPose('fall', ctx.feel);
  const lean = counterLean(ctx.dir, ctx.yaw0, pose.pitch, pose.roll);
  const extra = ctx.dist * (1 + 0.2 * e);
  plant(ctx.slipFoot, ctx.fromFeet[ctx.slipFoot].clone().addScaledVector(ctx.dir, extra), ctx.yaw0);
  plant(ctx.braceFoot, ctx.fromFeet[ctx.braceFoot].clone().addScaledVector(ctx.dir, extra * 0.25), ctx.yaw0);
  writeBody(ctx, pose.drop * (1 - e * 0.4), lean.pitch * (1 - e), lean.roll, pose.flail * (1 - e * 0.5), t);
  rt.slipPhase = 'fall';
  rt.fallPose = e * e;
  rt.slipSlide = ctx.dir.clone();
  if (!ctx.impactOnce && u > 0.55) {
    ctx.impactOnce = true;
    rt.camShake = ctx.feel.shake * MECH_SCALE * 1.6;
    spawnSlipFx(ctx.terrain, rt.mech.root.position, ctx.dir, 1.3);
  }
}
