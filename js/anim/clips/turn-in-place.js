import { ANIM } from '../../data/anim-config.js';

export const id = 'turn';
export const label = 'Otáčení na místě';
export const defaults = { lift: 0.26, shuffle: 1.4 };

export function sample(t, params, ctx) {
  return {
    pelvis: { x: 0, y: -(0.04 + Math.abs(Math.sin(t * 7)) * (ctx.turnAmp || 0.06)), z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: null,
    arms: [0, 0],
    events: [],
    useFootCtl: true,
    shuffleLift: ANIM.shared.shuffleLift,
  };
}
