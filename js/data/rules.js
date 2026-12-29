// Tunable rules: movement points, heat, cooling, risk, accuracy and defense.

export const TERRAIN = {
  plain:  { name: 'Rovina', cost: 1, note: '' },
  forest: { name: 'Les', cost: 2, note: 'kryt' },
  rubble: { name: 'Trosky', cost: 2, note: '' },
  water:  { name: 'Mělká voda', cost: 2, note: 'chladí navíc' },
  rock:   { name: 'Skály', cost: Infinity, note: 'neprůchodné' },
  building: { name: 'Budova', cost: Infinity, note: 'neprůchodné' },
};

export const MODES = {
  walk: { name: 'Chůze', mp: 4, heat: 2 },   // heat % per MP spent
  run: { name: 'Běh', mp: 6, heat: 4 },     // heat % per MP spent
  jump: { name: 'Skok', mp: 6, heat: 10 },  // heat % per hex jumped
};

export const WALK_MP = 4;          // walking allowance; run hexes beyond this are "run only"
export const JUMP_RANGE = 3;       // max jump distance in hexes
export const MAX_CLIMB = 1;        // elevation difference of 2+ is impassable on foot

export const HEAT_MAX = 100;
export const HEAT_WARN = 80;       // above this, accuracy drops and risk rises
export const COOL_BASE = 20;       // % cooled at the start of a new turn
export const COOL_WATER = 10;      // extra cooling when standing in shallow water
export const STAND_HEAT = 5;       // heat added when standing up after a fall

export const RISK_OVERHEAT = 10;   // extra risk % when heat > HEAT_WARN
export const RISK_LIGHT = 3;       // light mech subtracts this from risk
export const RISK_DOWNHILL = 10;   // extra run risk when entering a lower hex
export const RISK_FALL_FRACTION = 1 / 3; // roll below chance/3 = fall, else slip

export const RUN_RISK = { forest: 5, rubble: 10, water: 15 };
export const JUMP_RISK = { forest: 5, rubble: 10, water: 15 };

export const ACC_WALK = '−10 %';
export const ACC_RUN_JUMP = '−30 %';
export const ACC_NONE = '0 %';

export const DEFENSE_HEXES_PER_BONUS = 2;

// Visual size of both mechs relative to the terrain. 1 = original prototype size.
export const MECH_SCALE_MIN = 0.5;
export const MECH_SCALE_MAX = 1;
export const MECH_SCALE_STEP = 0.05;
export const MECH_SCALE_DEFAULT = 0.75;
export let MECH_SCALE = MECH_SCALE_DEFAULT;

export function setMechScaleValue(v) {
  const n = Math.round(Number(v) / MECH_SCALE_STEP) * MECH_SCALE_STEP;
  MECH_SCALE = Math.min(MECH_SCALE_MAX, Math.max(MECH_SCALE_MIN, n));
  return MECH_SCALE;
}

// Movement-speed slider. Multiplies the size-derived speed; it does not replace it.
export const MOVE_SPEED_MIN = 0.25;
export const MOVE_SPEED_MAX = 1;
export const MOVE_SPEED_STEP = 0.05;
export const MOVE_SPEED_DEFAULT = 0.75;
export let MOVE_SPEED = MOVE_SPEED_DEFAULT;

export function setMoveSpeedValue(v) {
  const n = Math.round(Number(v) / MOVE_SPEED_STEP) * MOVE_SPEED_STEP;
  MOVE_SPEED = Math.min(MOVE_SPEED_MAX, Math.max(MOVE_SPEED_MIN, n));
  return MOVE_SPEED;
}

// Final tempo = size × speed slider. Smaller or slower mechs take longer.
export function mechTempo() { return MECH_SCALE * MOVE_SPEED; }
export function mechTime(seconds) { return seconds / mechTempo(); }
