import { ANIM } from '../../data/anim-config.js';

export const id = 'slip';
export const label = 'Uklouznutí';
export const defaults = { blend: 0.28, slide: 0.65, hold: 0.5, recover: 1.15, pitch: 0.32 };

export function sample(t, params, ctx) {
  return {
    pelvis: { x: 0, y: -(ctx.slipDrop || 0), z: 0 },
    torso: { pitch: ctx.slipPitch || 0, roll: 0, yaw: 0 },
    feet: null,
    arms: [0, 0],
    events: [],
    useFootCtl: true,
    blend: ANIM.shared.slipBlend,
  };
}

export { updateSlip, SLIP_DUR } from '../slip.js';
