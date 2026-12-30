import { rt } from '../../core/runtime.js';
import { releaseFeet } from '../feet.js';
import { buildSlipContext } from './entry.js';
import { applyCatch, applyFallSequence, applyLoss, applyRecover } from './phases.js';
import { clearSlipFx } from './terrain.js';

export const id = 'slip';
export const label = 'Uklouznutí';
export const cyclic = false;
export const markers = [{ name: 'footfall', t: 0 }, { name: 'apex', t: 0.35 }, { name: 'exitOk', t: 1 }];
export const defaults = { blend: 0.22, loss: 0.42, catch: 0.28, recover: 0.3 };
export function sync(ctx) { return { phase: 0, swing: null, stance: ctx.landLeg ?? 0, cyclic: false }; }

export function sample() {
  return {
    pelvis: { x: 0, y: 0, z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: null,
    arms: [0, 0],
    events: [],
    useFootCtl: true,
  };
}

function clearSlipPose() {
  rt.slipPhase = null;
  rt.slipDrop = 0;
  rt.slipPitch = 0;
  rt.slipRoll = 0;
  rt.slipBlend = 0;
  rt.slipArm = [0, 0];
  rt.slipArmOut = [0, 0];
  rt.slipArmLag = [0, 0];
}

export function startSlip(a = {}) {
  const ctx = buildSlipContext(a);
  rt.slipCtx = ctx;
  rt.slipSlide = ctx.dir.clone();
  rt.slipPhase = 'loss';
  rt.slipBlend = 1;
  rt.landLeg = ctx.slipFoot;
  rt.lastMovedFoot = ctx.slipFoot;
  a.ctx = ctx;
  a.planned = true;
  return ctx;
}

export function updateSlip(dt) {
  const ctx = rt.slipCtx;
  if (!ctx) return true;
  ctx._dt = dt;
  ctx.t += dt;
  rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
  const t = ctx.t;

  if (ctx.outcome === 'fall') {
    if (!applyFallSequence(ctx, t)) return false;
    rt.fallPose = 1;
    rt.slipDrop = 0;
    rt.slipPitch = 0;
    rt.slipRoll = 0;
    rt.slipArm = [0, 0];
    rt.slipArmOut = [0, 0];
    rt.slipPhase = null;
    rt.mech.root.rotation.y = ctx.yaw1;
    rt.slipCtx = null;
    return true;
  }

  if (t < ctx.lossT) {
    applyLoss(ctx, t / Math.max(1e-4, ctx.lossT), t);
    return false;
  }

  const afterLoss = t - ctx.lossT;
  if (afterLoss < ctx.catchT) {
    applyCatch(ctx, afterLoss / Math.max(1e-4, ctx.catchT), t);
    return false;
  }

  const rec = afterLoss - ctx.catchT;
  if (rec < ctx.recoverT) {
    applyRecover(ctx, rec / Math.max(1e-4, ctx.recoverT), t);
    return false;
  }

  rt.mech.root.rotation.y = ctx.yaw1;
  clearSlipPose();
  releaseFeet();
  rt.slipCtx = null;
  return true;
}

export function abortSlip() {
  clearSlipPose();
  rt.slipCtx = null;
  clearSlipFx();
}

export { buildSlipContext } from './entry.js';
export { updateSlipFx, spawnSlipFx } from './terrain.js';
export { applyFallRoot, updateStandaloneFall, updateStandup, finishStandup } from './fall.js';
export const SLIP_DUR = 2.3;
