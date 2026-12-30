import { gaitBody } from './gait.js';

export const id = 'arc';
export const label = 'Zatáčka';
export const defaults = { half: 0.5, inner: 0.72, outer: 1.22 };

export function sample(t, params, ctx) {
  const pose = gaitBody(ctx, { ...params, amp: ctx.amp });
  pose.torso.roll += ctx.turnLean || 0;
  return pose;
}
