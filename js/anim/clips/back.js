import { ANIM } from '../../data/anim-config.js';
import { gaitBody } from './gait.js';

export const id = 'back';
export const label = 'Couvání';
export const defaults = { speedScale: 0.6, strideScale: 0.62, liftScale: 0.45 };

export function sample(t, params, ctx) {
  const p = { ...defaults, ...params, strideScale: ANIM.shared.backStride, liftScale: ANIM.shared.backLift, amp: ctx.backAmp };
  return gaitBody(ctx, p);
}
