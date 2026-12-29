import { JUMP_RANGE, MAX_CLIMB, MODES, TERRAIN, TURN_BP, WALK_MP } from '../data/rules.js';
import { DIRS, dirAngle, dirBetween, hexDist, hexToWorld, key, nearestDir } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, budget, remaining, turnSteps } from '../core/state.js';
import { H, hexes, passable } from '../core/world.js';
import { testKind } from '../core/world.js';

export function stepCost(a, b) {
  if (!passable(b)) return Infinity;
  const de = Math.abs(a.e - b.e);
  if (de >= MAX_CLIMB + 1) return Infinity;
  return TERRAIN[b.t].cost + de;
}

// Dijkstra: returns Map key -> {cost, prev}
export function dijkstra(from, budgetMp) {
  const res = new Map();
  const start = H(from.q, from.r);
  res.set(key(start.q, start.r), { cost: 0, prev: null });
  const open = [start];
  while (open.length) {
    open.sort((a, b) => res.get(key(a.q, a.r)).cost - res.get(key(b.q, b.r)).cost);
    const cur = open.shift();
    const cc = res.get(key(cur.q, cur.r)).cost;
    for (const [dq, dr] of DIRS) {
      const n = H(cur.q + dq, cur.r + dr);
      if (!n) continue;
      const c = stepCost(cur, n);
      if (!isFinite(c)) continue;
      const nc = cc + c;
      if (nc > budgetMp + 1e-6) continue;
      const k = key(n.q, n.r);
      if (!res.has(k) || res.get(k).cost > nc) { res.set(k, { cost: nc, prev: cur }); open.push(n); }
    }
  }
  return res;
}

export function pathFrom(res, to) {
  const out = [];
  let cur = H(to.q, to.r);
  while (cur) { out.push(cur); const p = res.get(key(cur.q, cur.r)); cur = p ? p.prev : null; }
  return out.reverse();
}

// Route planning: chain from current pos through waypoints.
// Returns { segments: [{hexes:[..], jump:bool, cost}], cost, ok }
export function planRoute(dest) {
  const nodes = [H(S.pos.q, S.pos.r), ...S.waypoints, ...(dest ? [dest] : [])];
  const segments = [];
  let total = 0;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    if (a === b) continue;
    if (S.mode === 'jump') {
      const d = hexDist(a, b);
      if (d > JUMP_RANGE || !passable(b)) return { segments, cost: total, ok: false };
      segments.push({ hexes: [a, b], jump: true, cost: d }); total += d;
    } else {
      const res = dijkstra(a, 99);
      const k = key(b.q, b.r);
      if (!res.has(k)) return { segments, cost: total, ok: false };
      const p = pathFrom(res, b);
      const cost = res.get(k).cost;
      segments.push({ hexes: p, jump: false, cost }); total += cost;
    }
  }
  return { segments, cost: total, ok: true };
}

// flatten a route into entered hexes [{from, to, jump, cost, cum, hexes}] and cut it at the first
// test hex (entering it always stops the movement there)
export function routeEntries(route) {
  const out = [];
  let cum = 0;
  for (const seg of route.segments) {
    if (seg.jump) {
      const a = seg.hexes[0], b = seg.hexes[1];
      cum += seg.cost;
      out.push({ from: a, to: b, jump: true, cost: seg.cost, cum, hexes: hexDist(a, b) });
    } else {
      for (let i = 1; i < seg.hexes.length; i++) {
        const a = seg.hexes[i - 1], b = seg.hexes[i];
        const c = stepCost(a, b);
        cum += c;
        out.push({ from: a, to: b, jump: false, cost: c, cum, hexes: 1 });
      }
    }
  }
  return out;
}

export function planRouteCut(dest) {
  const route = planRoute(dest);
  const entries = routeEntries(route);
  let cut = -1;
  for (let i = 0; i < entries.length; i++) if (testKind(entries[i].to)) { cut = i; break; }
  route.entries = entries;
  route.cut = false;
  if (cut >= 0 && cut < entries.length - 1) {
    route.cut = true;
    route.entries = entries.slice(0, cut + 1);
    route.cost = entries[cut].cum;
    route.endHex = entries[cut].to;
  } else if (entries.length) route.endHex = entries[entries.length - 1].to;
  return route;
}

export function routeCostSoFar() { return planRouteCut(null).cost; }

// Facing after the path itself, before any paid final turn.
// Walk forward: last step direction, free. Hold facing: unchanged, free.
// Run: last step, locked. Jump: landing faces the jump direction; a later paid turn is allowed.
export function plannedFinalFacing(route) {
  const en = route.entries;
  if (!en || !en.length) return S.facing;
  const last = en[en.length - 1];
  if (S.mode === 'walk' && S.holdFacing) return S.facing;
  if (last.jump) {
    const pa = hexToWorld(last.from.q, last.from.r), pb = hexToWorld(last.to.q, last.to.r);
    return nearestDir(Math.atan2(pb.x - pa.x, pb.z - pa.z));
  }
  const d = dirBetween(last.from, last.to);
  return d >= 0 ? d : S.facing;
}

export function facingTurnCost(fromFacing, toFacing) {
  if (S.lockedMode === 'run') return toFacing === fromFacing ? 0 : Infinity;
  return turnSteps(fromFacing, toFacing) * TURN_BP;
}

// Path cost plus a paid final facing, if the player picked one different from the free arrival facing.
export function routeTotalCost(route) {
  if (!route || !route.ok) return Infinity;
  let cost = route.cost;
  if (S.endFacing != null && S.mode !== 'run') {
    const base = plannedFinalFacing(route);
    const extra = facingTurnCost(base, S.endFacing);
    if (!isFinite(extra)) return Infinity;
    cost += extra;
  }
  return cost;
}

// reachable from last waypoint with remaining MP
export function computeReach() {
  rt.reach = new Map();
  const origin = S.waypoints.length ? S.waypoints[S.waypoints.length - 1] : H(S.pos.q, S.pos.r);
  let left = remaining() - routeCostSoFar();
  if (S.preview && S.endFacing != null && S.lockedMode !== 'run') {
    const route = planRouteCut(S.preview);
    const extra = facingTurnCost(plannedFinalFacing(route), S.endFacing);
    if (isFinite(extra)) left -= extra;
  }
  if (S.shutdown || S.busy || S.fallen) return;
  if (S.mode === 'jump') {
    for (const h of hexes.values()) {
      const d = hexDist(origin, h);
      if (d >= 1 && d <= JUMP_RANGE && d <= left && passable(h)) rt.reach.set(key(h.q, h.r), { cost: d, kind: 'jump' });
    }
    return;
  }
  rt.reachRes = dijkstra(origin, Math.max(0, left));
  for (const [k, v] of rt.reachRes) {
    if (v.cost <= 0) continue;
    rt.reach.set(k, { cost: v.cost, kind: (S.mode === 'run' && v.cost > 4 - Math.min(S.spent, 4) && false) ? 'run' : 'walk' });
  }
  if (S.mode === 'run') {
    // run-only: reachable in run but not within the walking allowance that remains
    const walkLeft = Math.max(0, WALK_MP - S.spent) - routeCostSoFar();
    for (const [k, v] of rt.reach) if (v.cost > walkLeft) v.kind = 'run';
  }
}

export { budget, dirAngle };
