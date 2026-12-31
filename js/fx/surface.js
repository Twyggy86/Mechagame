import { worldToHex } from '../core/hex.js';
import { H } from '../core/world.js';
import { SURFACE_FX } from '../data/surface-fx.js';

// Terrain type (hex.t) -> SURFACE_FX key. Unknown terrain falls back to 'ground'.
// Sand and snow are ready here; uncomment when those terrain types exist.
export const TERRAIN_TO_SURFACE = {
  plain: 'ground',
  forest: 'ground',
  rubble: 'ground',
  water: 'water',
  rock: 'ground',
  building: 'ground',
  // sand: 'sand',
  // snow: 'snow',
};

// Set true, or window.__fxDebug = true, to log which surface effect fires.
export let FX_DEBUG = false;

export function setFxDebug(on) { FX_DEBUG = !!on; }

function debugOn() {
  return FX_DEBUG || (typeof window !== 'undefined' && window.__fxDebug);
}

export function surfaceOfHex(hex) {
  const terrain = hex && hex.t ? hex.t : 'plain';
  const key = TERRAIN_TO_SURFACE[terrain] || 'ground';
  return SURFACE_FX[key] ? key : 'ground';
}

export function surfaceAt(x, z) {
  const c = worldToHex(x, z);
  return surfaceOfHex(H(c.q, c.r));
}

export function hexAt(x, z) {
  const c = worldToHex(x, z);
  return H(c.q, c.r) || null;
}

export function logSurfaceFx(event, surface, hex) {
  if (!debugOn()) return;
  const where = hex ? ' hex=(' + hex.q + ',' + hex.r + ')' : '';
  console.log('[fx] ' + event + ' surface=' + surface + where);
}
