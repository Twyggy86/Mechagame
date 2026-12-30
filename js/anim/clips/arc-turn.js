import { gaitBody } from './gait.js';
import { GAIT_MARKERS, gaitSync } from './sync.js';

export const id = 'arc';
export const label = 'Zatáčka';
export const cyclic = true;
export const markers = GAIT_MARKERS;
export const defaults = { half: 0.5, inner: 0.72, outer: 1.22 };
export function sync(ctx) { return gaitSync(ctx); }

export function sample(t, params, ctx) {
  return gaitBody(ctx, { ...params, amp: ctx.amp });
}
