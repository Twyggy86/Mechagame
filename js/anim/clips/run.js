import { gaitBody } from './gait.js';
import { GAIT_MARKERS, gaitSync } from './sync.js';

export const id = 'run';
export const label = 'Běh';
export const cyclic = true;
export const markers = GAIT_MARKERS;
export const defaults = { speed: 5.4, strideScale: 1, liftScale: 1 };
export function sync(ctx) { return gaitSync(ctx); }

export function sample(t, params, ctx) {
  return gaitBody(ctx, { ...defaults, ...params, amp: ctx.runAmp, crouch: ctx.crouch });
}
