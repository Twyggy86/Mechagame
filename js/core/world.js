import { TERRAIN } from '../data/rules.js';
import { TEST_HEX, buildTestMap } from '../data/maps/test.js';
import { STEP, key, worldToHex } from './hex.js';

export const hexes = buildTestMap();

export const H = (q, r) => hexes.get(key(q, r));

export const passable = h => !!h && TERRAIN[h.t].cost < Infinity;

export function topY(h) { return h.e * STEP - (h.t === 'water' ? 0.14 : 0); }

export function groundAt(x, z) {
  const c = worldToHex(x, z);
  const h = H(c.q, c.r);
  return h ? topY(h) : 0;
}

export const testKind = h => TEST_HEX[key(h.q, h.r)] || null;
