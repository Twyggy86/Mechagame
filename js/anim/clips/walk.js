import { ANIM } from '../../data/anim-config.js';
import { gaitBody } from './gait.js';
import { GAIT_MARKERS, gaitSync } from './sync.js';

export const id = 'walk';
export const label = 'Chůze vpřed';
export const cyclic = true;
export const markers = GAIT_MARKERS;
export const defaults = { speed: 3.3, strideScale: 1, liftScale: 1 };
export const keys = () => ANIM.keys.walk;
export function sync(ctx) { return gaitSync(ctx); }

export function sample(t, params, ctx) {
  const pose = gaitBody(ctx, { ...defaults, ...params, amp: ctx.amp });
  pose.events = ctx.footfall ? [{ type: 'footfall' }] : [];
  return pose;
}
