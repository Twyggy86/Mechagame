import { JUMP_RANGE, MAX_CLIMB, MODES, TERRAIN, TURN_BP, WALK_MP } from '../data/rules.js';
import { DIRS, dirAngle, dirBetween, hexDist, hexToWorld, key, nearestDir } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, budget, damagedLeg, remaining, turnSteps } from '../core/state.js';
import { H, hexes, passable } from '../core/world.js';
import { testKind } from '../core/world.js';

export function stepCost(a, b) {
  if (!passable(b)) return Infinity;
  const de = Math.abs(a.e - b.e);
  if (de >= MAX_CLIMB + 1) return Infinity;
  return TERRAIN[b.t].cost + de;
}

// A limping mech (dmgLeg 0 = left damaged, 1 = right damaged) cannot step or turn
// into the two hex directions on its damaged side (front-damaged, back-damaged).
export function isDamagedSideDir(facing, dir, dmgLeg = damagedLeg()) {
  if (dmgLeg < 0 || dir < 0) return false;
  const diff = (dir - facing + 6) % 6;
  // DIRS increase clockwise: diff 1,2 = right side; diff 4,5 = left side.
  return dmgLeg === 0 ? (diff === 4 || diff === 5) : (diff === 1 || diff === 2);
}

export function limpAllowedDirs(facing, dmgLeg = damagedLeg()) {
  const out = [];
  for (let d = 0; d < 6; d++) {
    if (!isDamagedSideDir(facing, d, dmgLeg)) out.push(d);
  }
  return out;
}

// Healthy-side 60° path turn: left damaged -> right (+1), right damaged -> left (+5). Healthy: both.
function healthyTurnDeltas(dmgLeg) {
  if (dmgLeg === 0) return [1];
  if (dmgLeg === 1) return [5];
  return [1, 5];
}

// Back-diagonal travel directions of a reverse arc: straight back (facing+3) and the back-healthy
// diagonal. A limping mech only has the back-healthy diagonal; a healthy mech has both.
function reverseDirs(facing, dmgLeg) {
  const out = [(facing + 3) % 6];
  if (dmgLeg !== 1) out.push((facing + 2) % 6);
  if (dmgLeg !== 0) out.push((facing + 4) % 6);
  return out;
}

const mod6 = d => ((d % 6) + 6) % 6;

// Search over (hex, facing, gait) states.
// gait: 'start' (before the first step), 'fwd' (walk/run forward, facing = step dir),
// 'hold' (sidestep / straight reverse keeping the facing), 'rev' (reverse arc, facing = step dir + 3).
// opts: { facing, dmgLeg, run, allowHold, allowReverse, freeFirst, budgetMp }
// Returns { states, best } where best maps hexKey -> cheapest state reaching that hex.
function searchStates(origins, opts) {
  const dmg = opts.dmgLeg ?? -1;
  const run = !!opts.run;
  const allowHold = !run && opts.allowHold !== false;
  const allowReverse = !run && opts.allowReverse !== false;
  const budgetMp = opts.budgetMp ?? 99;
  const deltas = healthyTurnDeltas(dmg);
  const states = new Map();
  const open = [];
  const sKey = (h, f, g) => h.q + ',' + h.r + ':' + f + ':' + g;
  const hexKeyOf = h => key(h.q, h.r);
  const relax = (hex, facing, gait, cost, prev, step, travel) => {
    if (cost > budgetMp + 1e-6) return;
    const k = sKey(hex, facing, gait);
    const old = states.get(k);
    if (old && old.cost <= cost + 1e-9) return;
    states.set(k, { key: k, hex, facing, gait, cost, prev, step, travel, chain: prev ? null : (originsChain.get(hexKeyOf(hex) + ':' + facing + ':' + gait) || []) });
    open.push(k);
  };
  const originsChain = new Map();
  for (const o of origins) originsChain.set(key(o.hex.q, o.hex.r) + ':' + o.facing + ':' + (o.gait || 'start'), o.chain || []);
  for (const o of origins) relax(o.hex, o.facing, o.gait || 'start', o.cost || 0, null, null, o.travel ?? null);

  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (states.get(open[i]).cost < states.get(open[bi]).cost) bi = i;
    const cur = states.get(open.splice(bi, 1)[0]);
    if (!cur) continue;
    const tryStep = (d, facing, gait, style, travel, pivotCost = 0) => {
      const [dq, dr] = DIRS[d];
      const n = H(cur.hex.q + dq, cur.hex.r + dr);
      if (!n) return;
      const c = stepCost(cur.hex, n);
      if (!isFinite(c)) return;
      const step = { from: cur.hex, to: n, dir: d, style };
      if (pivotCost > 0) { step.pivotCost = pivotCost; step.pivotFacing = facing; }
      relax(n, facing, gait, cur.cost + c + pivotCost, cur.key, step, travel);
    };
    // Healthy mechs: free path turns are at most 60°. A sharper turn while walking stops and
    // turns in place at the normal in-place cost. Running cannot make sharper turns.
    const healthyPivot = (from, d) => {
      const steps = turnSteps(from, d);
      if (steps <= 1) return 0;
      return run ? Infinity : steps * TURN_BP;
    };
    const first = cur.gait === 'start';
    // Forward: first step may freely face any allowed direction; later steps go straight or
    // turn 60° (limping: only toward the healthy side).
    for (let d = 0; d < 6; d++) {
      let ok;
      let pivotCost = 0;
      if (first) ok = !isDamagedSideDir(cur.facing, d, dmg);
      else if (cur.gait === 'fwd') {
        if (dmg < 0) { pivotCost = healthyPivot(cur.facing, d); ok = isFinite(pivotCost); }
        else ok = d === cur.facing || deltas.some(t => d === (cur.facing + t) % 6);
      }
      else ok = false;
      if (ok) tryStep(d, d, 'fwd', 'fwd', undefined, pivotCost);
    }
    // Hold facing: sidesteps and straight reverse, facing unchanged. Only from the start or
    // continuing a hold path.
    if (allowHold && (first || cur.gait === 'hold')) {
      for (let d = 0; d < 6; d++) {
        if (isDamagedSideDir(cur.facing, d, dmg)) continue;
        tryStep(d, cur.facing, 'hold', 'hold');
      }
    }
    // Reverse arc: first reverse step goes straight back or to a back-diagonal; the facing becomes
    // the opposite of the travel direction (back-diagonal rotates it 60° toward that side).
    // Later reverse steps continue straight or turn 60° (limping: healthy side only).
    if (allowReverse && (first || cur.gait === 'rev')) {
      if (first) {
        for (const d of reverseDirs(cur.facing, dmg)) tryStep(d, mod6(d + 3), 'rev', 'rev', d);
      } else {
        const t = cur.travel;
        const nexts = [t, ...deltas.map(x => mod6(t + x))];
        for (const d of nexts) tryStep(d, mod6(d + 3), 'rev', 'rev', d);
        if (dmg < 0 && !run) {
          for (let d = 0; d < 6; d++) {
            if (nexts.includes(d)) continue;
            const pivotCost = healthyPivot(t, d);
            if (isFinite(pivotCost)) tryStep(d, mod6(d + 3), 'rev', 'rev', d, pivotCost);
          }
        }
      }
    }
  }
  const best = new Map();
  for (const st of states.values()) {
    const hk = key(st.hex.q, st.hex.r);
    if (!best.has(hk) || best.get(hk).cost > st.cost) best.set(hk, st);
  }
  return { states, best };
}

function statePath(res, st) {
  const steps = [];
  let cur = st;
  let chain = [];
  while (cur) {
    if (cur.step) steps.push(cur.step);
    if (!cur.prev) { chain = cur.chain || []; break; }
    cur = res.states.get(cur.prev);
  }
  steps.reverse();
  const all = [...chain, ...steps];
  const hexesOut = [];
  if (all.length) hexesOut.push(all[0].from);
  for (const s of all) hexesOut.push(s.to);
  if (!all.length) hexesOut.push(st.hex);
  return { hexes: hexesOut, steps: all };
}

// Legacy hex-only view (kept for callers that only need hex costs).
export function dijkstra(from, budgetMp, opts = null) {
  const start = H(from.q, from.r);
  const res = new Map();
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

function searchOpts(facing, extra = {}) {
  const run = S.mode === 'run';
  return {
    facing,
    dmgLeg: damagedLeg(),
    run,
    allowHold: !run,
    allowReverse: !run,
    ...extra,
  };
}

// Route planning: chain from current pos through waypoints.
// Each segment carries (hex, facing, gait) states, so different move types can reach the same
// hex with different facings. Returns { segments, cost, ok, endStates }.
export function planRoute(dest) {
  const nodes = [H(S.pos.q, S.pos.r), ...S.waypoints, ...(dest ? [dest] : [])];
  const segments = [];
  let total = 0;
  let frontier = [{ hex: nodes[0], facing: S.facing, gait: 'start', cost: 0 }];
  let endStates = null;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    if (a === b) continue;
    if (S.mode === 'jump') {
      const d = hexDist(a, b);
      if (d > JUMP_RANGE || !passable(b)) return { segments, cost: total, ok: false };
      segments.push({ hexes: [a, b], jump: true, cost: d }); total += d;
      frontier = [{ hex: b, facing: S.facing, gait: 'start', cost: 0 }];
    } else {
      const res = searchStates(frontier, searchOpts(S.facing));
      const hk = key(b.q, b.r);
      const cands = [...res.states.values()].filter(st => st.hex === b || key(st.hex.q, st.hex.r) === hk);
      if (!cands.length) return { segments, cost: total, ok: false, endStates: null };
      // Keep one cheapest state per (facing, gait) at the waypoint.
      const per = new Map();
      for (const st of cands) {
        const k = st.facing + ':' + st.gait;
        if (!per.has(k) || per.get(k).st.cost > st.cost) per.set(k, { st, res });
      }
      let bestC = null;
      for (const { st } of per.values()) if (!bestC || st.cost < bestC.st.cost) bestC = { st };
      const cheapest = [...per.values()].sort((x, y) => x.st.cost - y.st.cost)[0];
      const p = statePath(cheapest.res, cheapest.st);
      const cost = cheapest.st.cost - (frontier[0]?.cost || 0);
      segments.push({ hexes: p.hexes, steps: p.steps, jump: false, cost, variants: [...per.values()] });
      total += cost;
      endStates = [...per.values()];
      // Continue from the reached states; a later segment starts a new gait choice only if the
      // waypoint was reached, keeping its gait so path-turn rules continue.
      frontier = [...per.values()].map(({ st }) => ({ hex: b, facing: st.facing, gait: st.gait === 'start' ? 'start' : st.gait, cost: st.cost, travel: st.travel, chain: statePath(res, st).steps }));
    }
  }
  return { segments, cost: total, ok: true, endStates };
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
      const steps = seg.steps || [];
      for (let i = 1; i < seg.hexes.length; i++) {
        const a = seg.hexes[i - 1], b = seg.hexes[i];
        const st = steps[i - 1];
        const c = stepCost(a, b) + (st?.pivotCost || 0);
        cum += c;
        const entry = { from: a, to: b, jump: false, cost: c, cum, hexes: 1, style: st ? st.style : 'fwd' };
        if (st?.pivotCost) { entry.pivotCost = st.pivotCost; entry.pivotFacing = st.pivotFacing; }
        out.push(entry);
      }
    }
  }
  return out;
}

function entriesFromSteps(steps) {
  const out = [];
  let cum = 0;
  for (const st of steps) {
    const c = stepCost(st.from, st.to) + (st.pivotCost || 0);
    cum += c;
    const entry = { from: st.from, to: st.to, jump: false, cost: c, cum, hexes: 1, style: st.style };
    if (st.pivotCost) { entry.pivotCost = st.pivotCost; entry.pivotFacing = st.pivotFacing; }
    out.push(entry);
  }
  return out;
}

// Facings reachable at the end of the route, keyed by facing:
// { facing, cost, moveCost, turnCost, arrivalFacing, steps, gait }
// cost = movement + paid in-place turn at the end (only where allowed).
export function routeFacingOptions(route) {
  const out = new Map();
  if (!route || !route.ok || !route.endStates || S.mode === 'jump') return out;
  const consider = (facing, cand) => {
    const old = out.get(facing);
    if (!old || cand.cost < old.cost - 1e-9) out.set(facing, cand);
  };
  for (const { st, res } of route.endStates) {
    const p = statePath(res, st);
    consider(st.facing, { facing: st.facing, cost: st.cost, moveCost: st.cost, turnCost: 0, arrivalFacing: st.facing, steps: p.steps, gait: st.gait });
  }
  if (S.mode !== 'run' && S.lockedMode !== 'run') {
    for (const { st, res } of route.endStates) {
      for (let f = 0; f < 6; f++) {
        if (f === st.facing) continue;
        const tc = facingTurnCost(st.facing, f);
        if (!isFinite(tc)) continue;
        const p = statePath(res, st);
        consider(f, { facing: f, cost: st.cost + tc, moveCost: st.cost, turnCost: tc, arrivalFacing: st.facing, steps: p.steps, gait: st.gait });
      }
    }
  }
  return out;
}

// Default end facing: the current default behaviour. Hold facing -> keep facing if reachable;
// otherwise the forward-walk arrival; otherwise the cheapest.
export function defaultEndFacing(route, options = null) {
  const opts = options || routeFacingOptions(route);
  if (!opts.size) return plannedFinalFacingLegacy(route);
  const list = [...opts.values()].sort((a, b) => a.cost - b.cost);
  const cheapest = list[0].cost;
  const ties = list.filter(o => o.cost <= cheapest + 1e-9);
  if (S.mode === 'walk' && S.holdFacing) {
    const hold = ties.find(o => o.gait === 'hold' && o.turnCost === 0 && o.facing === S.facing) || list.find(o => o.gait === 'hold' && o.turnCost === 0 && o.facing === S.facing);
    if (hold) return hold.facing;
  }
  if (S.mode !== 'jump') {
    const fwd = ties.find(o => o.gait === 'fwd' && o.turnCost === 0);
    if (fwd) return fwd.facing;
    const rev = ties.find(o => o.turnCost === 0);
    if (rev) return rev.facing;
  }
  return ties[0].facing;
}

function applyFacingChoice(route, want) {
  if (!route.ok || !route.endStates || S.mode === 'jump') return route;
  const opts = routeFacingOptions(route);
  route.facingOptions = opts;
  if (!opts.size) return route;
  const def = defaultEndFacing(route, opts);
  route.defaultFacing = def;
  const pick = want != null && opts.has(want) ? opts.get(want) : opts.get(def);
  if (!pick) return route;
  route.chosen = pick;
  // Replace the last segment's hexes/steps by the chosen variant.
  const lastSeg = [...route.segments].reverse().find(s => !s.jump);
  if (lastSeg && route.segments.length === 1) {
    const hexes = [];
    if (pick.steps.length) hexes.push(pick.steps[0].from);
    for (const s of pick.steps) hexes.push(s.to);
    if (hexes.length) lastSeg.hexes = hexes;
    lastSeg.steps = pick.steps;
    lastSeg.cost = pick.moveCost;
    route.cost = pick.moveCost;
  } else if (lastSeg) {
    // Multi-segment (waypoints): the chosen variant chain already spans all segments.
    route.chosenSteps = pick.steps;
  }
  return route;
}

export function planRouteCut(dest, wantFacing = undefined) {
  const route = planRoute(dest);
  applyFacingChoice(route, wantFacing === undefined ? (dest ? S.endFacing : null) : wantFacing);
  let entries;
  if (route.chosenSteps && route.chosenSteps.length) entries = entriesFromSteps(route.chosenSteps);
  else entries = routeEntries(route);
  let cut = -1;
  for (let i = 0; i < entries.length; i++) if (testKind(entries[i].to)) { cut = i; break; }
  route.entries = entries;
  route.cut = false;
  if (cut >= 0 && cut < entries.length - 1) {
    route.cut = true;
    route.entries = entries.slice(0, cut + 1);
    route.cost = entries[cut].cum;
    route.endHex = entries[cut].to;
    route.chosen = null;
  } else if (entries.length) route.endHex = entries[entries.length - 1].to;
  return route;
}

export function routeCostSoFar() { return planRouteCut(null).cost; }

function plannedFinalFacingLegacy(route) {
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

// Facing after the path itself, before any paid final turn.
export function plannedFinalFacing(route) {
  if (route && route.chosen && !route.cut) return route.chosen.arrivalFacing;
  return plannedFinalFacingLegacy(route);
}

// Final facing the route ends with, including the chosen end facing.
export function routeEndFacing(route) {
  if (route && route.chosen && !route.cut) return route.chosen.facing;
  return plannedFinalFacingLegacy(route);
}

// Cost of turning in place from one facing to another; Infinity when impossible.
export function facingTurnCost(fromFacing, toFacing) {
  if (S.lockedMode === 'run') return toFacing === fromFacing ? 0 : Infinity;
  if (toFacing === fromFacing) return 0;
  const dmg = damagedLeg();
  if (dmg >= 0 && isDamagedSideDir(fromFacing, toFacing, dmg)) return Infinity;
  return turnSteps(fromFacing, toFacing) * TURN_BP;
}

// Total cost of the previewed route including the chosen end facing.
export function routeTotalCost(route) {
  if (!route || !route.ok) return Infinity;
  if (route.chosen && !route.cut && S.mode !== 'jump') return route.chosen.cost;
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
  let left = remaining();
  if (S.shutdown || S.busy || S.fallen) return;
  if (S.mode === 'jump') {
    left -= routeCostSoFar();
    for (const h of hexes.values()) {
      const d = hexDist(origin, h);
      if (d >= 1 && d <= JUMP_RANGE && d <= left && passable(h)) rt.reach.set(key(h.q, h.r), { cost: d, kind: 'jump' });
    }
    return;
  }
  let frontier = [{ hex: H(S.pos.q, S.pos.r), facing: S.facing, gait: 'start', cost: 0 }];
  if (S.waypoints.length) {
    const soFar = planRouteCut(null);
    if (soFar.ok && soFar.endStates) {
      frontier = soFar.endStates.map(({ st }) => ({ hex: origin, facing: st.facing, gait: st.gait, cost: 0, travel: st.travel }));
      left -= soFar.cost;
    } else left -= routeCostSoFar();
  }
  left = Math.max(0, left);
  const res = searchStates(frontier, searchOpts(S.facing, { budgetMp: left }));
  rt.reachRes = res;
  for (const [k, v] of res.best) {
    if (v.hex === H(S.pos.q, S.pos.r) && !S.waypoints.length) continue;
    if (v.cost <= 1e-9) continue;
    rt.reach.set(k, { cost: v.cost, kind: 'walk' });
  }
  if (S.mode === 'run') {
    const walkLeft = Math.max(0, WALK_MP - S.spent) - routeCostSoFar();
    for (const [k, v] of rt.reach) if (v.cost > walkLeft) v.kind = 'run';
  }
}

export { budget, dirAngle };
