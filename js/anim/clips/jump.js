import { ANIM } from '../../data/anim-config.js';

export const id = 'jump';
export const label = 'Skok';
export const defaults = { lift: 0.35 };

export function sample(t, params, ctx) {
  const lift = (ctx.jumpLift || 0) * ANIM.shared.jumpLift * ctx.scale;
  return {
    pelvis: { x: 0, y: 0.1 * (ctx.jumpLift || 0), z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: [{ lift, back: 0.25 * ctx.scale * (ctx.jumpLift || 0) }, { lift, back: 0.25 * ctx.scale * (ctx.jumpLift || 0) }],
    arms: [0, 0],
    events: [],
    jump: true,
  };
}
