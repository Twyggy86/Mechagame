import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { smooth } from './feet.js';

const SEC_PER_60 = 0.4;

export function updateTwist(dt) {
  const target = S.twist;
  if (!rt.twistEase || Math.abs(rt.twistEase.target - target) > 1e-6) {
    const from = rt.twistVis;
    const delta = Math.abs(target - from);
    rt.twistEase = {
      from,
      target,
      t: 0,
      dur: Math.max(0.08, SEC_PER_60 * (delta / (Math.PI / 3))),
    };
  }
  const e = rt.twistEase;
  if (e.t >= e.dur) {
    rt.twistVis = e.target;
    return;
  }
  e.t = Math.min(e.dur, e.t + dt);
  const u = smooth(e.t / e.dur);
  rt.twistVis = e.from + (e.target - e.from) * u;
}
