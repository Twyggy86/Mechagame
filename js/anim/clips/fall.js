export const id = 'fall';
export const label = 'Pád + vstávání';
export const cyclic = false;
export const markers = [{ name: 'apex', t: 0.45 }, { name: 'exitOk', t: 1 }];
export const defaults = { lift: 0.72, fallDur: 1, standDur: 1.6, roll: 1.42 };
export function sync(ctx) { return { phase: ctx.fallPose || 0, swing: null, stance: ctx.landLeg ?? 0, cyclic: false }; }

export function sample(t, params, ctx) {
  const fp = ctx.fallPose || 0;
  return {
    pelvis: { x: 0, y: 0, z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: null,
    arms: [-fp * 0.3, -fp * 0.3],
    events: [],
    fallPose: fp,
    crouch: ctx.crouchPose || 0,
  };
}

export { applyFallRoot, updateStandaloneFall, updateStandup, finishStandup } from '../slip/fall.js';
