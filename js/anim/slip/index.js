import { rt } from '../../core/runtime.js';
import { ANIM } from '../../data/anim-config.js';
import { releaseFeet } from '../feet.js';
import { buildSlipContext } from './entry.js';
import { setUnshiftedRoot } from './fall.js';
import { applyImpact, applyLoss, applyRecover, applyStruggle, steerRoot } from './phases.js';
import { clearSlipFx } from './terrain.js';

export const id = 'slip';
export const label = 'Uklouznutí';
export const cyclic = false;
export const markers = [{ name: 'footfall', t: 0 }, { name: 'apex', t: 0.35 }, { name: 'exitOk', t: 1 }];
export const defaults = { blend: 0.22, loss: 0.20, catch: 0.55, recover: 0.32 };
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

// Stretch fall phases relative to the original timeline. Slips are not retimed.
// The playback rate changes smoothly across the boundary between stumbling and falling.
const joinRate = 0.625;
function phaseCurve(x, d0, d1) {
  x = Math.max(0, Math.min(1, x));
  const x2 = x * x, x3 = x2 * x;
  return (x3 - 2 * x2 + x) * d0 + (-2 * x3 + 3 * x2) + (x3 - x2) * d1;
}
function fallAnimationTime(ctx, real) {
  const cfg = ANIM.shared.slip || {};
  const balance = cfg.fallStruggleTimeScale ?? (4 / 3);
  const down = cfg.fallTimeScale ?? 2;
  if (real < ctx.lossT * balance) return real / balance;
  real -= ctx.lossT * balance;
  if (real < ctx.struggleT * balance) {
    return ctx.lossT + ctx.struggleT * phaseCurve(real / (ctx.struggleT * balance), 1, joinRate * balance);
  }
  real -= ctx.struggleT * balance;
  const start = ctx.lossT + ctx.struggleT;
  if (real < ctx.impactT * down) {
    return start + ctx.impactT * phaseCurve(real / (ctx.impactT * down), joinRate * down, 1);
  }
  return ctx.totalT + (real - ctx.impactT * down) / down;
}

export function updateSlip(dt) {
  const ctx = rt.slipCtx;
  if (!ctx) return true;
  if (ctx.outcome === 'fall') {
    ctx.realT = (ctx.realT || 0) + dt;
    dt = fallAnimationTime(ctx, ctx.realT) - ctx.t;
  }
  ctx._dt = dt;
  ctx.t += dt;
  rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
  const t = ctx.t;
  const yaw = steerRoot(ctx, t);

  if (t < ctx.lossT) {
    applyLoss(ctx, t / Math.max(1e-4, ctx.lossT), t, yaw);
    return false;
  }

  const afterLoss = t - ctx.lossT;
  if (afterLoss < ctx.struggleT) {
    applyStruggle(ctx, afterLoss / Math.max(1e-4, ctx.struggleT), t, yaw);
    return false;
  }

  const finalT = afterLoss - ctx.struggleT;
  if (ctx.outcome === 'fall') {
    const u = Math.min(1, finalT / Math.max(1e-4, ctx.impactT));
    applyImpact(ctx, u, t, yaw);
    if (u < 1) return false;
    rt.fallPose = 1;
    setUnshiftedRoot(ctx.targetRoot.x, ctx.targetRoot.y, ctx.targetRoot.z);
    rt.mech.root.rotation.y = ctx.yaw1;
    rt.slipDrop = 0;
    rt.slipPitch = 0;
    rt.slipRoll = 0;
    rt.slipArm = [0, 0];
    rt.slipArmOut = [0, 0];
    rt.slipPhase = null;
    rt.slipCtx = null;
    return true;
  }

  const u = Math.min(1, finalT / Math.max(1e-4, ctx.recoverT));
  applyRecover(ctx, u, t, yaw);
  if (u < 1) return false;

  setUnshiftedRoot(ctx.targetRoot.x, ctx.targetRoot.y, ctx.targetRoot.z);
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
export { updateSlipFx, spawnSlipFx, spawnImpactFx } from './terrain.js';
export { applyFallRoot, updateStandaloneFall, updateStandup, finishStandup, unshiftedRoot, setUnshiftedRoot } from './fall.js';
export const SLIP_DUR = 1.6;
