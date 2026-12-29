// Mech parameters used by models, animation and spawning.

export const PAL = {
  heavy: { armor: 0x77804a, armor2: 0x5b6439, dark: 0x2b2e31, metal: 0x5d6166, accent: 0xc07a2c, glass: 0x16323a, glow: 0xff8a33, rear: 0x4c5431, joint: 0x3b3e41, worn: 0x6a5a3c },
  light: { armor: 0x62798a, armor2: 0x485c6d, dark: 0x23272b, metal: 0x70767c, accent: 0xd0a84c, glass: 0x10242c, glow: 0x3fd6ff, rear: 0x3a4a57, joint: 0x32373b, worn: 0x5a5548 },
};

export const HEAVY = {
  kind: 'heavy',
  pelvisY: 2.55,
  torsoY: 0.68,
  stride: 1.05,
  gaitPhase: 0,
  stepLift: 0.40,
  crouchDrop: 0.8,
  thrusterColor: 0xffa040,
  thrusterX: 0.42,
  legs: {
    ankleH: 0.36, hipX: 0.86, hipR: 0.36, knee: [-1.05, -1.12], ankle: [-2.19, 0.32],
    thighW: 0.66, thighD: 0.82, kneeR: 0.36, shinW: 0.54, shinD: 0.64, ankleR: 0.26,
    footW: 0.98, footL: 1.05, toeW: 0.3, heelL: 0.5,
    toes: [[-0.33, 0.78, -0.26, 0.62], [0, 0.86, 0, 0.68], [0.33, 0.78, 0.26, 0.62]],
  },
};

export const LIGHT = {
  kind: 'light',
  pelvisY: 2.95,
  torsoY: 0.58,
  stride: 1.35,
  gaitPhase: 0.6,
  stepLift: 0.46,
  crouchDrop: 0.95,
  thrusterColor: 0x5fe0ff,
  thrusterX: 0.34,
  legs: {
    ankleH: 0.32, hipX: 0.62, hipR: 0.27, knee: [-1.28, -1.42], ankle: [-2.63, 0.42],
    thighW: 0.42, thighD: 0.54, kneeR: 0.25, shinW: 0.34, shinD: 0.42, ankleR: 0.18,
    footW: 0.58, footL: 0.8, toeW: 0.2, heelL: 0.58, shinAccent: true,
    toes: [[-0.3, 0.62, -0.6, 0.74], [0, 0.74, 0, 0.82], [0.3, 0.62, 0.6, 0.74]],
  },
};

export const MECH = { heavy: HEAVY, light: LIGHT };
