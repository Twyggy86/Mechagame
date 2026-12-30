import { ANIM, sampleKeys } from '../../data/anim-config.js';

// Shared foot cycle used by walk, run, back, strafe and arc clips.
export function gaitFeet(ctx, params) {
  const feet = [];
  for (let idx = 0; idx < 2; idx++) {
    const side = ctx.sides[idx];
    const u = (((ctx.ph + (side > 0 ? Math.PI : 0)) / (Math.PI * 2)) % 1 + 1) % 1;
    let amp = ctx.stride / 2;
    if (ctx.arcSide) amp *= (side === ctx.arcSide ? ANIM.shared.arcInner : ANIM.shared.arcOuter);
    amp *= params.strideScale ?? 1;
    let dz = 0, lift = 0, pitch = 0;
    if (u < 0.5) dz = amp * (1 - 4 * u);
    else {
      const q = (u - 0.5) / 0.5;
      const sm = q * q * (3 - 2 * q);
      dz = -amp + 2 * amp * sm;
      const s2 = Math.sin(Math.PI * q);
      lift = ctx.stepLift * s2 * s2 * (params.liftScale ?? 1);
      pitch = -0.18 * Math.sin(2 * Math.PI * q) * s2 * s2;
    }
    feet.push({ dz, lift, pitch, slide: dz });
  }
  return feet;
}

export function gaitBody(ctx, params) {
  const cycleU = ((ctx.gaitDist / Math.max(0.2, ctx.stride * 2)) % 1 + 1) % 1;
  const pelvis = sampleKeys(ANIM.keys.walk, cycleU, 'pelvis') * ((params.amp ?? ctx.amp) / 0.11);
  const roll = sampleKeys(ANIM.keys.walk, cycleU, 'roll');
  return {
    pelvis: { x: Math.sin(ctx.ph) * ANIM.shared.lateral * ctx.walkWeight, y: pelvis * ctx.walkWeight - (params.crouch || 0) * ctx.walkWeight, z: 0 },
    torso: { pitch: 0, roll: roll * ctx.walkWeight, yaw: Math.sin(ctx.ph) * 0.06 * ctx.walkWeight },
    feet: gaitFeet(ctx, params),
    arms: [0, 0],
    events: [],
  };
}
