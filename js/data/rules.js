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
export const COOL_MANUAL = 45;     // cooling after a voluntary reactor shutdown
export const COOL_MANUAL_WATER = 60; // manual shutdown cooling in shallow water
export const STAND_HEAT = 5;       // heat added when standing up after a fall
export const RESTART_BP = 2;       // BP to restart the reactor after a manual shutdown
export const RESTART_ACC = 10;     // extra accuracy penalty % on the restart turn
export const MANUAL_VULN = 25;     // info only: enemies +25 % to hit a shut-down mech
export const TURN_BP = 1;          // BP per 60° when the legs do not follow the last step

// Limp: a leg at or above this damage drags. 100 % is out of action and is not handled in this batch.
export const LIMP_THRESHOLD = 80;
export const LIMP_TEST_DMG = 85;
export const LIMP_WALK_DIV = 2;    // walk MP halved, rounded down, minimum 1
export const LIMP_RISK = 10;       // extra slip/fall risk % on each hex while limping
export const LIMP_DEFENSE_DIV = 2; // movement defense bonus halved

// Gait bob. Sizes are multiplied by MECH_SCALE in the poser.
export const BOB = {
  heavy: { amp: 0.11, runAmp: 0.16, turnAmp: 0.06, backAmp: 0.07, crouch: 0.10, roll: 0.032, armLag: 0.14, shake: 0.045, leanWalk: 0.062, leanRun: 0.12, leanBack: 0.028, leanRate: 4.2 },
  light: { amp: 0.07, runAmp: 0.11, turnAmp: 0.04, backAmp: 0.045, crouch: 0.07, roll: 0.024, armLag: 0.08, shake: 0, leanWalk: 0.055, leanRun: 0.11, leanBack: 0.024, leanRate: 8.5 },
};
export const ARC_HALF = 0.5;       // arc starts and ends this fraction of a hex from the turn
export const SLIP_BLEND = 0.28;    // seconds to blend the current pose into the slip
export const SLIP_RUN_SLIDE = 0.55; // forward slide after a running slip, before MECH_SCALE
export const BACK_SPEED = 0.60;    // backward walk speed relative to forward walk
export const STRAFE_SPEED = 0.70;  // strafe speed relative to forward walk
export const LIMP_ROLL_DEG = 10;   // torso roll toward the damaged leg during the healthy step
export const LIMP_PHASE_A = 0.36;  // fraction of the limp cycle spent on the healthy step
export const LIMP_SHUFFLE = 1.4;   // turn-in-place duration multiplier while limping
export const SPARK_CAP = 28;       // max live knee sparks
export const WISP_CAP = 8;         // max live knee smoke wisps
export const SPARK_SIZE = 0.42;    // spark size before MECH_SCALE
export const IDLE_FADE = 1.0;      // seconds to fade idle motion out or in
export const FALL_LIFT = 0.72;     // raise the fallen body so it rests on the hex, before MECH_SCALE

export const RISK_OVERHEAT = 10;   // extra risk % when heat > HEAT_WARN
export const RISK_LIGHT = 3;       // light mech subtracts this from risk
export const RISK_DOWNHILL = 10;   // extra run risk when entering a lower hex
export const RISK_FALL_FRACTION = 1 / 3; // roll below chance/3 = fall, else slip

export const RUN_RISK = { forest: 5, rubble: 10, water: 15 };
export const JUMP_RISK = { forest: 5, rubble: 10, water: 15 };

export const ACC_WALK = '−10 %';
export const ACC_RUN_JUMP = '−30 %';
export const ACC_NONE = '0 %';

// Reach highlight. Tuned to contrast olive and brown terrain.
export const REACH_WALK = 0x3ee6ff;
export const REACH_RUN = 0xffb020;
export const REACH_JUMP = 0xc77dff;
export const REACH_FILL = 0.30;
export const REACH_DIM = 0.62;     // unreachable hex colour multiplier while a reach set is shown
export const RISK_STRIPE = 0xff6a3a;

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
export const MOVE_SPEED_DEFAULT = 0.5;
export let MOVE_SPEED = MOVE_SPEED_DEFAULT;

export function setMoveSpeedValue(v) {
  const n = Math.round(Number(v) / MOVE_SPEED_STEP) * MOVE_SPEED_STEP;
  MOVE_SPEED = Math.min(MOVE_SPEED_MAX, Math.max(MOVE_SPEED_MIN, n));
  return MOVE_SPEED;
}

// Final tempo = size × speed slider. Smaller or slower mechs take longer.
export function mechTempo() { return MECH_SCALE * MOVE_SPEED; }
export function mechTime(seconds) { return seconds / mechTempo(); }
