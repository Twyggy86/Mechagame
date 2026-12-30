import { ANIM } from '../../data/anim-config.js';

export const id = 'slip';
export const label = 'Uklouznutí';
export const cyclic = false;
export const markers = [{ name: 'footfall', t: 0 }, { name: 'apex', t: 0.35 }, { name: 'exitOk', t: 1 }];
export const defaults = { blend: 0.28, slide: 0.65, hold: 0.5, recover: 1.15, pitch: 0.32 };
export function sync(ctx) { return { phase: 0, swing: null, stance: ctx.landLeg ?? 0, cyclic: false }; }

export function sample(t, params, ctx) {
  return {
    pelvis: { x: 0, y: 0, z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: null,
    arms: [0, 0],
    events: [],
    useFootCtl: true,
    blend: ANIM.shared.slipBlend,
  };
}

export { updateSlip, SLIP_DUR } from '../slip.js';
