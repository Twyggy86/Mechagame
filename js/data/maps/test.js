import { key } from '../../core/hex.js';

// Designed test map, radius 5 (91 hexes).
export const MAP_R = 5;
export const START = { q: 0, r: 2 };
export const START_FACING = 4;
export const START_LOG = 'Vyber hex v dosahu. Vedle startu jsou testovací pole: vpravo (1, 2) „Test: uklouznutí“, šikmo vpravo nahoru (1, 1) „Test: pád“ – při vstupu vždy uklouzneš / spadneš, v dalším tahu z nich můžeš odejít.';

// test hexes: entering always causes a slip / fall (any mode), only on entry
export const TEST_HEX = { '1,2': 'slip', '1,1': 'fall' };

export function buildTestMap() {
  const hexes = new Map();
  for (let q = -MAP_R; q <= MAP_R; q++) for (let r = -MAP_R; r <= MAP_R; r++) {
    if (Math.abs(q + r) > MAP_R) continue;
    hexes.set(key(q, r), { q, r, t: 'plain', e: 0 });
  }
  function set(list, t, e) {
    for (const [q, r] of list) {
      const h = hexes.get(key(q, r));
      if (h) { if (t) h.t = t; if (e !== undefined) h.e = e; }
    }
  }
  // forest west of the start
  set([[-1, 2], [-2, 2], [-1, 1], [-2, 3], [-3, 3], [-2, 1], [-3, 2]], 'forest');
  // rubble south
  set([[0, 3], [1, 3], [-1, 3], [1, 4], [0, 4]], 'rubble');
  // shallow water north-west
  set([[0, 1], [1, 0], [0, 0], [-1, 0], [1, -1]], 'water');
  // eastern hill: level 1 slope, level 2 plateau
  set([[2, 1], [3, 2]], null, 1);
  set([[3, 1], [4, 0], [3, 0], [4, 1], [2, 0]], null, 2);
  // northern ridge reached across the water
  set([[-1, -2], [0, -2], [1, -2]], null, 1);
  set([[0, -3], [-1, -3], [1, -3], [0, -4]], null, 2);
  // obstacles
  set([[3, -1], [4, -2], [-4, 1]], 'rock');
  set([[-3, 0], [-2, -1], [2, 3]], 'building');
  set([[-4, 4], [-5, 4], [5, -4], [-4, -1], [4, 2]], 'rock');
  set([[5, -2], [-5, 2]], 'building');
  set([[-3, -2], [-2, -2], [2, -3]], 'forest');
  set([[4, -1], [5, -3]], null, 1);
  set([[-4, 2], [-5, 3], [-4, 3]], null, 1);
  set([[3, -2], [2, -2]], 'rubble');
  set([[-2, 4], [-3, 5], [-1, 4]], 'forest');
  set([[2, 4], [3, 3]], 'rubble');
  set([[-5, 5], [4, -4]], null, 1);
  return hexes;
}
