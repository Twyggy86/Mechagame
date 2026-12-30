export const id = 'shutdown';
export const label = 'Odstavení + nahození';
export const cyclic = false;
export const markers = [{ name: 'exitOk', t: 1 }];
export const defaults = { fade: 1, sag: 0.06, pitch: 0.52 };
export function sync(ctx) { return { phase: ctx.shutPose || 0, swing: null, stance: null, cyclic: false }; }

export function sample(t, params, ctx) {
  const crouch = ctx.shutPose || 0;
  const e = crouch * crouch * (3 - 2 * crouch);
  const jolt = ctx.restartJolt > 0 ? Math.sin(ctx.restartJolt * 18) * 0.04 * ctx.scale : 0;
  return {
    pelvis: { x: 0, y: jolt - (ctx.shutdown ? 0.06 * (1 - (ctx.idleAmp ?? 1)) : 0), z: 0 },
    torso: { pitch: 0, roll: 0, yaw: 0 },
    feet: null,
    arms: [0, 0],
    events: [],
    crouch: e,
  };
}
