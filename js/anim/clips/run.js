import { gaitBody } from './gait.js';

export const id = 'run';
export const label = 'Běh';
export const defaults = { speed: 5.4, strideScale: 1, liftScale: 1 };

export function sample(t, params, ctx) {
  return gaitBody(ctx, { ...defaults, ...params, amp: ctx.runAmp, crouch: ctx.crouch });
}
