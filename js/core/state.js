import { LIMP_THRESHOLD, LIMP_WALK_DIV, MECH_ARMOR, MODES } from '../data/rules.js';
import { START, START_FACING, START_LOG } from '../data/maps/test.js';

export const S = {
  kind: 'heavy', mode: 'walk',
  pos: { ...START }, facing: START_FACING, twist: 0,
  turn: 1, spent: 0, heat: 0, moved: null, shutdown: false, shutNext: false,
  manualShut: false,       // voluntary reactor shutdown; forced overheat wins over this
  manualShutTurn: 0,       // turn when the reactor was shut down; restart is offered from the next turn
  restartPenalty: false,   // extra −10 % accuracy on the turn the reactor is restarted
  endFacing: null,         // facing chosen for the end of the previewed route, or null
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
  landingSide: 'side',   // 'front' | 'back' | 'side'
  armor: { ...MECH_ARMOR.heavy },
  lastSlipOutcome: null,
  damage: 0,             // total falls counter
  needStand: false,      // fell last turn, must stand up first
  legDmg: [0, 0],        // left, right leg damage 0-100, pilot view facing forward
  facePreview: null,     // facing arrow waiting for a second click
  restartedTurn: false,  // jump blocked on the turn the reactor was restarted
};

// Model forward is +Z, so the pilot's left leg is local +X (side > 0).
export function legDmgIndex(side) {
  return side > 0 ? 0 : 1;
}
export function limping() {
  return S.legDmg.some(d => d >= LIMP_THRESHOLD && d < 100);
}
export function damagedLeg() {
  if (S.legDmg[0] >= LIMP_THRESHOLD && S.legDmg[0] < 100) return 0;
  if (S.legDmg[1] >= LIMP_THRESHOLD && S.legDmg[1] < 100) return 1;
  return -1;
}

export const facingLocked = () => S.lockedMode === 'run';
export const standCost = () => Math.ceil(MODES[S.fallMode].mp / 2);
export const canAct = () => !S.shutdown && !S.fallen;
export function turnSteps(from, to) {
  const d = Math.abs(to - from) % 6;
  return Math.min(d, 6 - d);
}
export const budget = () => {
  const mp = MODES[S.mode].mp;
  if (S.mode === 'walk' && limping()) return Math.max(1, Math.floor(mp / LIMP_WALK_DIV));
  return mp;
};
export const remaining = () => Math.max(0, budget() - S.spent);

export function resetArmor(kind = S.kind) {
  const base = MECH_ARMOR[kind] || MECH_ARMOR.heavy;
  S.armor = { front: base.front, rear: base.rear };
}

export function applyArmorDamage(front = 0, rear = 0) {
  if (!S.armor) resetArmor();
  S.armor.front = Math.max(0, S.armor.front - Math.max(0, front));
  S.armor.rear = Math.max(0, S.armor.rear - Math.max(0, rear));
}
