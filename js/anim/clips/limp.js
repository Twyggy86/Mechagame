import { ANIM, sampleKeys } from '../../data/anim-config.js';

export const id = 'limp';
export const label = 'Kulhání';
export const cyclic = true;
export const markers = [
  { name: 'footfall', t: 0.36 },
  { name: 'midStance', t: 0.62 },
  { name: 'apex', t: 0.16 },
  { name: 'exitOk', t: 0.98 },
];
export const defaults = { phaseA: 0.36, rollDeg: 10, drag: 0.42, impact: 0.1 };
export const keys = () => ANIM.keys.limp;
export function sync(ctx) {
  const phase = ((ctx.gaitDist / Math.max(0.2, ctx.stride || 1)) % 1 + 1) % 1;
  const swing = phase < ANIM.shared.limpPhaseA ? (ctx.limpIdx === 0 ? 1 : 0) : null;
  return { phase, swing, stance: swing == null ? null : 1 - swing, cyclic: true };
}

export function sample(t, params, ctx) {
  const u = ((ctx.gaitDist / Math.max(0.2, ctx.stride)) % 1 + 1) % 1;
  const damaged = ctx.limpIdx;
  const feet = [0, 1].map(idx => {
    const healthy = idx !== damaged;
    const lift = sampleKeys(ANIM.keys.limp, u, healthy ? 'healthyLift' : 'damagedLift');
    const fwd = sampleKeys(ANIM.keys.limp, u, healthy ? 'healthyFwd' : 'damagedFwd');
    return { dz: fwd * ctx.stride, lift: Math.max(0, lift) * ctx.scale, pitch: healthy ? -0.12 * Math.max(0, lift) : 0, slide: fwd };
  });
  const rollDeg = sampleKeys(ANIM.keys.limp, u, 'roll') * (ANIM.shared.limpRollDeg / 10);
  const roll = -(ctx.damagedSide || 1) * (rollDeg * Math.PI / 180);
  const events = [];
  if (ctx.limpLand) events.push({ type: 'spark', n: 8 }, { type: 'dust', n: 4 });
  else if (u >= ANIM.shared.limpPhaseA) events.push({ type: 'drag' });
  return {
    pelvis: { x: 0, y: sampleKeys(ANIM.keys.limp, u, 'pelvis') * ctx.walkWeight, z: 0 },
    torso: { pitch: sampleKeys(ANIM.keys.limp, u, 'pitch'), roll, yaw: 0 },
    pelvisRoll: roll * 0.45,
    feet,
    arms: [0, 0],
    events,
    limpU: u,
  };
}
