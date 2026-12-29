import { COOL_BASE, COOL_WATER, HEAT_MAX, STAND_HEAT } from '../data/rules.js';
import { S } from '../core/state.js';
import { H } from '../core/world.js';

export function addHeat(amount) {
  S.heat = Math.min(HEAT_MAX, S.heat + amount);
}

export function coolingAt(hex) {
  return COOL_BASE + (hex.t === 'water' ? COOL_WATER : 0);
}

export function applyTurnCooling() {
  const here = H(S.pos.q, S.pos.r);
  const cool = coolingAt(here);
  S.heat = Math.max(0, S.heat - cool);
  return cool;
}

export function triggerShutdown() {
  S.shutdown = true;
  S.shutNext = true;
  S.facingMode = false;
}

export function applyStandHeat() {
  addHeat(STAND_HEAT);
}

export function shutdownMessage() {
  if (S.shutNext) return 'Mech je vypnutý kvůli přehřátí a vynechá i příští tah.';
  return S.heat >= HEAT_MAX ? 'Mech je stále přehřátý a vypnutý a tento tah vynechá.' : 'Mech je vypnutý kvůli přehřátí a tento tah vynechá. Příští tah se znovu zapne.';
}
