// Shared gait phase helpers. Cyclic clips use these so a switch keeps the same foot in swing.
export function footPhase(ctx, idx) {
  const side = ctx.sides?.[idx] ?? (idx === 0 ? -1 : 1);
  return (((ctx.ph + (side > 0 ? Math.PI : 0)) / (Math.PI * 2)) % 1 + 1) % 1;
}

export function swingFoot(ctx) {
  return footPhase(ctx, 0) >= 0.5 ? 0 : 1;
}

export const GAIT_MARKERS = [
  { name: 'footfallL', t: 0 },
  { name: 'midStanceL', t: 0.25 },
  { name: 'apex', t: 0.35 },
  { name: 'footfallR', t: 0.5 },
  { name: 'midStanceR', t: 0.75 },
  { name: 'exitOk', t: 0.98 },
];

export function gaitSync(ctx) {
  const phase = ((ctx.gaitDist / Math.max(0.2, (ctx.stride || 1) * 2)) % 1 + 1) % 1;
  const swing = swingFoot(ctx);
  return { phase, swing, stance: 1 - swing, cyclic: true };
}
