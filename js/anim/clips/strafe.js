import { ANIM } from '../../data/anim-config.js';
import { gaitBody } from './gait.js';

export const id = 'strafe';
export const label = 'Úkrok bokem';
export const defaults = { speedScale: 0.7, strideScale: 0.62, liftScale: 0.45 };

export function sample(t, params, ctx) {
  return gaitBody(ctx, { ...defaults, ...params, strideScale: ANIM.shared.backStride, liftScale: ANIM.shared.backLift, amp: ctx.backAmp });
}
