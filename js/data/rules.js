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
// Movement restriction: a limping mech moves and turns only within the 180° healthy-leg semicircle
// (straight ahead and straight back included); front/back-damaged directions and turns toward the
// damaged side are disallowed.
export const LIMP_THRESHOLD = 80;
export const LIMP_TEST_DMG = 85;
export const LIMP_WALK_DIV = 2;    // walk MP halved, rounded down, minimum 1
export const LIMP_RISK = 10;       // extra slip/fall risk % on each hex while limping
export const LIMP_DEFENSE_DIV = 2; // movement defense bonus halved

// Animation numbers live in anim-config.js and are read live from ANIM.
export { ANIM, ANIM_DEFAULT } from './anim-config.js';
import { ANIM } from './anim-config.js';
export const BOB = ANIM;

export const RISK_OVERHEAT = 10;   // extra risk % when heat > HEAT_WARN
export const RISK_LIGHT = 3;       // light mech subtracts this from risk
export const RISK_DOWNHILL = 10;   // extra run risk when entering a lower hex
export const RISK_FALL_FRACTION = 1 / 3; // roll below chance/3 = fall, else slip

// Slip & fall v2 outcome probabilities (deterministic seeded RNG per event).
// Only running and jump landings can displace the mech; all other gaits stay on their hex.
export const SLIP_RUN_DISPLACE_CHANCE = 0.35;    // run/jump slip: moderate chance to slide 1 hex
export const SLIP_TURN_CHANCE = 0.45;            // slip: chance of ±60° facing shift (max 60°)

export const FALL_RUN_DISPLACE_CHANCE = 0.65;    // run/jump fall: likely displaced 1 hex along momentum
export const FALL_WALK_ROTATE_CHANCE = 0.45;     // walk fall: chance to rotate (±60° or ±120°)
export const FALL_RUN_ROTATE_CHANCE = 0.80;      // run/jump fall: chance to rotate up to 180°
export const SLIP_SLOPE_DISPLACE_BONUS = 0.20;   // downhill slope bonus to displacement chance
export const SLIP_WATER_DISPLACE_BONUS = 0.15;   // shallow water bonus to displacement chance

// Minimal armor & fall/impact damage model (front & rear armor per mech kind).
export const MECH_ARMOR = {
  heavy: { front: 60, rear: 30 },
  light: { front: 35, rear: 18 },
};
export const FALL_BASE_DAMAGE = { heavy: 6, light: 4 };      // base fall damage by mech weight
export const FALL_RUN_BONUS_DAMAGE = 2;                       // extra fall damage when running/jumping
export const FALL_DROP_DAMAGE_PER_LEVEL = 4;                  // extra damage per elevation level dropped
export const SLIP_IMPACT_DAMAGE = { heavy: 5, light: 3 };     // impact damage when displacement hits obstacle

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
