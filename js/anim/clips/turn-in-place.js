import { ANIM } from '../../data/anim-config.js';

export const id = 'turn';
export const label = 'Otáčení na místě';
export const cyclic = false;
export const markers = [{ name: 'footfallL', t: 0.25 }, { name: 'footfallR', t: 0.75 }, { name: 'exitOk', t: 1 }];
export const defaults = { lift: 0.26, shuffle: 1.4 };
export function sync(ctx) { return { phase: 0, swing: null, stance: ctx.landLeg ?? 0, cyclic: false }; }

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
