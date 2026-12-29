import { COOL_BASE, COOL_MANUAL, COOL_MANUAL_WATER, COOL_WATER, HEAT_MAX, STAND_HEAT } from '../data/rules.js';
import { S } from '../core/state.js';
import { H } from '../core/world.js';

export function addHeat(amount) {
  S.heat = Math.min(HEAT_MAX, S.heat + amount);
}

export function coolingAt(hex, manual = false) {
  if (manual) return hex.t === 'water' ? COOL_MANUAL_WATER : COOL_MANUAL;
  return COOL_BASE + (hex.t === 'water' ? COOL_WATER : 0);
}

export function applyTurnCooling() {
  const here = H(S.pos.q, S.pos.r);
  // Forced overheat keeps the normal cooling. Manual shutdown uses the stronger cooling
  // only while the reactor is still voluntarily off and heat has not reached 100 %.
  const manual = S.manualShut && !S.shutNext && S.heat < HEAT_MAX;
  const cool = coolingAt(here, manual);
  S.heat = Math.max(0, S.heat - cool);
  return cool;
}

export function triggerShutdown() {
  // Forced overheat wins over a manual shutdown: smoke, skipped next turn, normal cooling.
  S.shutdown = true;
  S.shutNext = true;
  S.manualShut = false;
  S.facingMode = false;
}

export function canManualShutdown() {
  if (S.busy || S.shutdown || S.fallen || S.heat >= HEAT_MAX) return false;
  // Standing or walking only. Once combat exists, this replaces firing that turn.
  return S.movedKind !== 'run' && S.movedKind !== 'jump';
}

export function manualShutdown() {
  if (!canManualShutdown()) return false;
  S.manualShut = true;
  S.manualShutTurn = S.turn;
  S.shutdown = true;
  S.shutNext = false;
  S.preview = null;
  S.waypoints = [];
  S.facingMode = false;
  S.endFacing = null;
  const water = H(S.pos.q, S.pos.r).t === 'water';
  S.log = 'Reaktor odstaven. Příští tah chlazení −' + (water ? COOL_MANUAL_WATER : COOL_MANUAL) + ' %. Nahození stojí 2 BP. Mech je nehybný cíl, nepřátelé +25 % na zásah.';
  return true;
}

export function applyStandHeat() {
  addHeat(STAND_HEAT);
}

export function shutdownMessage() {
  if (S.manualShut && !S.shutNext && S.heat < HEAT_MAX) {
    return 'Reaktor je odstavený. Mech je nehybný cíl (zranitelnost +25 % na zásah, obrana z pohybu 0). Nahodit reaktor stojí 2 BP, nebo nech vypnutý a příští tah znovu chladí víc.';
  }
  if (S.shutNext) return 'Mech je vypnutý kvůli přehřátí a vynechá i příští tah.';
  return S.heat >= HEAT_MAX ? 'Mech je stále přehřátý a vypnutý a tento tah vynechá.' : 'Mech je vypnutý kvůli přehřátí a tento tah vynechá. Příští tah se znovu zapne.';
}
