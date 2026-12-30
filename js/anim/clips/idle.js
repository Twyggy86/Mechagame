import { ANIM } from '../../data/anim-config.js';

export const id = 'idle';
export const label = 'Klid';
export const cyclic = true;
export const markers = [{ name: 'exitOk', t: 0 }, { name: 'midStanceL', t: 0.5 }];
export const defaults = { freq: 1.6, amp: 0.03, fade: 1 };
export function sync() { return { phase: 0, swing: null, stance: null, cyclic: true }; }

export function sample(t, params, ctx) {
  const p = { ...defaults, ...params, freq: ANIM.shared.idleFreq, amp: ANIM.shared.idleAmp };
  const b = Math.sin(t * p.freq) * (ctx.idleAmp ?? 1);
  return {
    pelvis: { x: 0, y: b * p.amp, z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: [{ lift: 0, slide: 0, pitch: 0 }, { lift: 0, slide: 0, pitch: 0 }],
    arms: [Math.sin(t * p.freq + 0.8) * 0.03, Math.sin(t * p.freq + 0.8) * 0.03],
    events: [],
  };
}
