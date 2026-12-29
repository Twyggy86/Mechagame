import { MODES } from '../data/rules.js';
import { START, START_FACING, START_LOG } from '../data/maps/test.js';

export const S = {
  kind: 'heavy', mode: 'walk',
  pos: { ...START }, facing: START_FACING, twist: 0,
  turn: 1, spent: 0, heat: 0, moved: null, shutdown: false, shutNext: false,
  waypoints: [],            // confirmed via "Přidat průchozí bod"
  preview: null,            // destination hex being previewed
  hover: null,
  facingMode: false,
  busy: false,
  log: START_LOG,
  // walk/run rules
  lockedMode: null,      // mode locked by the first move of the turn
  holdFacing: false,     // walk: keep leg facing (backward / sideways walking)
  hexesMoved: 0,         // hexes moved this turn (defense bonus)
  movedKind: null,       // 'walk' | 'run' | 'jump' – accuracy modifier this turn
  fallen: false,         // lying on the side after a fall
  fallMode: 'walk',      // mode in which the mech fell (stand-up cost)
  fallSide: 1,
  damage: 0,             // placeholder fall damage counter
  needStand: false,      // fell last turn, must stand up first
};

export const facingLocked = () => S.lockedMode === 'run';
export const standCost = () => Math.ceil(MODES[S.fallMode].mp / 2);
export const canAct = () => !S.shutdown && !S.fallen;
export const budget = () => MODES[S.mode].mp;
export const remaining = () => Math.max(0, budget() - S.spent);
