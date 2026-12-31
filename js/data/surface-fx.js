// Surface particle presets for jump ignition/landing and walking/running footsteps.
//
// To add a surface:
//   1. Add one entry here, with "ignite", "land", "step" and "run" presets (optional "drag").
//   2. Map terrain types to it in TERRAIN_TO_SURFACE in js/fx/surface.js.
//
// Preset fields (all optional, defaults match the old ground dust):
//   kind      'dust' swirling puffs, 'stepdust' original walking dust, 'spray' droplets with gravity, 'mist' slow steam
//   colors    list of hex colors; each particle picks a random blend between neighbours
//   count     particles per burst (capped for mobile)
//   radius    how far particles spread (mech units)
//   lifetime  seconds until faded
//   rise      upward speed (mech units/s)
//   swirl     swirl around the burst centre (rad/s, dust only)
//   gravity   downward acceleration (mech units/s^2); droplets fall back, sand falls faster
//   size      [min, max] particle size (mech units)
//   opacity   starting opacity
//   fade      'linear' or 'late' (holds, then fades near the end)
//   drift     sideways wander (snow)
//   ring      optional flat expanding ring on the surface: { color, radius, lifetime, opacity, width }
//   steam     optional extra mist layer (ignition jets hitting water): { colors, count, lifetime, rise, size, opacity }

export const SURFACE_FX = {
  ground: {
    ignite: {
      kind: 'dust',
      colors: [0xb9a98c],
      count: 18,
      radius: 1.5,
      lifetime: 1.5,
      rise: 0.8,
      swirl: 1.4,
      gravity: 0,
      size: [0.16, 0.30],
      opacity: 0.65,
      fade: 'linear',
    },
    land: {
      kind: 'dust',
      colors: [0xb9a98c],
      count: 30,
      radius: 2.3,
      lifetime: 1.7,
      rise: 1.0,
      swirl: 0.5,
      gravity: 0,
      size: [0.20, 0.38],
      opacity: 0.65,
      fade: 'linear',
    },
    // Footsteps: walk, back, strafe and turns use step; run is stronger. Limp landing reuses step at a larger scale.
    step: { kind: 'stepdust', colors: [0xb9a98c], count: 2, radius: 0.8, lifetime: 1.2, rise: 0.5, swirl: 0, gravity: 0, size: [0.20, 0.40], opacity: 0.6, fade: 'linear' },
    run:  { kind: 'stepdust', colors: [0xb9a98c], count: 4, radius: 0.8, lifetime: 1.2, rise: 0.5, swirl: 0, gravity: 0, size: [0.20, 0.40], opacity: 0.6, fade: 'linear' },
  },

  water: {
    ignite: {
      kind: 'spray',
      colors: [0xcfe9ff, 0xffffff],
      count: 14,
      radius: 1.1,
      lifetime: 0.9,
      rise: 2.2,
      swirl: 0,
      gravity: 5.5,
      size: [0.05, 0.11],
      opacity: 0.85,
      fade: 'late',
      ring: { color: 0xe8f6ff, radius: 1.3, lifetime: 0.8, opacity: 0.55, width: 0.08 },
      steam: { colors: [0xffffff, 0xf4fbff], count: 8, lifetime: 1.3, rise: 0.7, size: [0.16, 0.28], opacity: 0.38 },
    },
    land: {
      kind: 'spray',
      colors: [0xcfe9ff, 0xffffff],
      count: 26,
      radius: 1.9,
      lifetime: 1.15,
      rise: 3.4,
      swirl: 0,
      gravity: 6.0,
      size: [0.06, 0.14],
      opacity: 0.9,
      fade: 'late',
      ring: { color: 0xf2fbff, radius: 2.2, lifetime: 1.05, opacity: 0.65, width: 0.12 },
    },
    step: { kind: 'spray', colors: [0xcfe9ff, 0xffffff], count: 4, radius: 0.40, lifetime: 0.55, rise: 1.25, swirl: 0, gravity: 5.5, size: [0.04, 0.08], opacity: 0.8, fade: 'late',
            ring: { color: 0xe8f6ff, radius: 0.75, lifetime: 0.7, opacity: 0.5, width: 0.10 } },
    run:  { kind: 'spray', colors: [0xcfe9ff, 0xffffff], count: 7, radius: 0.60, lifetime: 0.65, rise: 1.8, swirl: 0, gravity: 5.8, size: [0.045, 0.10], opacity: 0.85, fade: 'late',
            ring: { color: 0xf2fbff, radius: 1.0, lifetime: 0.8, opacity: 0.6, width: 0.12 } },
    // Optional: replaces the dragged leg's sparks and wisps on this surface.
    drag: { kind: 'spray', colors: [0xcfe9ff, 0xffffff], count: 2, radius: 0.30, lifetime: 0.5, rise: 0.9, swirl: 0, gravity: 5.5, size: [0.035, 0.07], opacity: 0.75, fade: 'late',
            ring: { color: 0xe8f6ff, radius: 0.55, lifetime: 0.55, opacity: 0.4, width: 0.10 } },
  },

  sand: {
    ignite: {
      kind: 'dust',
      colors: [0xd8c08a, 0xe6d3a1, 0xc9a86a],
      count: 16,
      radius: 1.2,
      lifetime: 1.2,
      rise: 0.45,
      swirl: 0.6,
      gravity: 2.4,
      size: [0.14, 0.26],
      opacity: 0.7,
      fade: 'linear',
    },
    land: {
      kind: 'dust',
      colors: [0xd8c08a, 0xe6d3a1, 0xc9a86a],
      count: 26,
      radius: 1.8,
      lifetime: 1.35,
      rise: 0.6,
      swirl: 0.3,
      gravity: 2.8,
      size: [0.16, 0.30],
      opacity: 0.75,
      fade: 'linear',
    },
    step: { kind: 'dust', colors: [0xd8c08a, 0xe6d3a1, 0xc9a86a], count: 2, radius: 0.40, lifetime: 0.75, rise: 0.35, swirl: 0.2, gravity: 2.4, size: [0.12, 0.22], opacity: 0.65, fade: 'linear' },
    run:  { kind: 'dust', colors: [0xd8c08a, 0xe6d3a1, 0xc9a86a], count: 4, radius: 0.60, lifetime: 0.85, rise: 0.50, swirl: 0.2, gravity: 2.8, size: [0.14, 0.25], opacity: 0.7, fade: 'linear' },
  },

  snow: {
    ignite: {
      kind: 'dust',
      colors: [0xffffff, 0xf4f7fb, 0xe7eef6],
      count: 16,
      radius: 1.4,
      lifetime: 2.4,
      rise: 0.55,
      swirl: 0.8,
      gravity: 0.35,
      drift: 0.35,
      size: [0.12, 0.24],
      opacity: 0.7,
      fade: 'late',
    },
    land: {
      kind: 'dust',
      colors: [0xffffff, 0xf4f7fb, 0xe7eef6],
      count: 28,
      radius: 2.1,
      lifetime: 2.8,
      rise: 0.7,
      swirl: 0.4,
      gravity: 0.4,
      drift: 0.45,
      size: [0.14, 0.28],
      opacity: 0.75,
      fade: 'late',
    },
    step: { kind: 'dust', colors: [0xffffff, 0xf4f7fb, 0xe7eef6], count: 3, radius: 0.45, lifetime: 1.4, rise: 0.35, swirl: 0.2, gravity: 0.3, drift: 0.2, size: [0.10, 0.18], opacity: 0.7, fade: 'late' },
    run:  { kind: 'dust', colors: [0xffffff, 0xf4f7fb, 0xe7eef6], count: 5, radius: 0.65, lifetime: 1.6, rise: 0.50, swirl: 0.2, gravity: 0.35, drift: 0.3, size: [0.11, 0.20], opacity: 0.75, fade: 'late' },
  },
};
