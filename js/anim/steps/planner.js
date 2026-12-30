import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH } from '../../data/mechs.js';
import { MECH_SCALE as SCALE, mechTempo } from '../../data/rules.js';
import { dirAngle, dirBetween, hexToWorld, shortAngle, worldToHex } from '../../core/hex.js';
import { S, damagedLeg, limping } from '../../core/state.js';
import { H, groundAt, testKind } from '../../core/world.js';
import { riskChance } from '../../rules/falls.js';
import { plannedFinalFacing } from '../../rules/movement.js';


function cfg() { return ANIM.shared.steps; }

function mechIndexForDamage() {
  const d = damagedLeg();
  if (d < 0) return -1;
  // legs[0] is side -1 (right), legs[1] is side +1 (left).
  return d === 0 ? 1 : 0;
}

function sideOf(idx) { return idx === 1 ? 1 : -1; }

function hipX(kind) { return (MECH[kind] || MECH.heavy).legs.hipX; }

function ankleH(kind, idx) {
  return (MECH[kind] || MECH.heavy).legs.ankleH;
}

export function baseStride(kind, hold) {
  const stride = (ANIM[kind] || ANIM.heavy).stride * SCALE;
  return hold ? stride * ANIM.shared.backStride : stride;
}

function bez(p0, p1, p2, s) {
  const ia = (1 - s) * (1 - s), ib = 2 * (1 - s) * s, ic = s * s;
  return { x: ia * p0.x + ib * p1.x + ic * p2.x, z: ia * p0.z + ib * p1.z + ic * p2.z };
}

// Same arc smoothing the old per-hex step used, sampled into one polyline.
export function buildPathCurve(entries, hold, facing) {
  const pts = [];
  if (!entries.length) return pts;
  const start = hexToWorld(entries[0].from.q, entries[0].from.r);
  pts.push({ x: start.x, z: start.z, y: groundAt(start.x, start.z), hex: entries[0].from, yaw: hold ? dirAngle(facing) : dirAngle(dirBetween(entries[0].from, entries[0].to)) });
  const half = ANIM.shared.arcHalf;
  for (let i = 0; i < entries.length; i++) {
    const en = entries[i];
    const pa = hexToWorld(en.from.q, en.from.r);
    const pb = hexToWorld(en.to.q, en.to.r);
    const prev = entries[i - 1];
    const next = entries[i + 1];
    const yawHold = dirAngle(facing);
    const samples = 8;
    for (let s = 1; s <= samples; s++) {
      const u = s / samples;
      let x = pa.x + (pb.x - pa.x) * u;
      let z = pa.z + (pb.z - pa.z) * u;
      let yaw = hold ? yawHold : dirAngle(dirBetween(en.from, en.to));
      if (!en.jump && next && !next.jump && dirBetween(next.from, next.to) !== dirBetween(en.from, en.to) && u > 1 - half) {
        const pc = hexToWorld(next.to.q, next.to.r);
        const q = ((u - (1 - half)) / half) * 0.5;
        const p0 = { x: pa.x + (pb.x - pa.x) * (1 - half), z: pa.z + (pb.z - pa.z) * (1 - half) };
        const p2 = { x: pb.x + (pc.x - pb.x) * half, z: pb.z + (pc.z - pb.z) * half };
        const p = bez(p0, { x: pb.x, z: pb.z }, p2, q);
        x = p.x; z = p.z;
        if (!hold) {
          const dx = 2 * (1 - q) * (pb.x - p0.x) + 2 * q * (p2.x - pb.x);
          const dz = 2 * (1 - q) * (pb.z - p0.z) + 2 * q * (p2.z - pb.z);
          yaw = Math.atan2(dx, dz);
        }
      } else if (!en.jump && prev && !prev.jump && dirBetween(prev.from, prev.to) !== dirBetween(en.from, en.to) && u < half) {
        const prevC = hexToWorld(prev.from.q, prev.from.r);
        const q = 0.5 + (u / half) * 0.5;
        const p0 = { x: prevC.x + (pa.x - prevC.x) * (1 - half), z: prevC.z + (pa.z - prevC.z) * (1 - half) };
        const p2 = { x: pa.x + (pb.x - pa.x) * half, z: pa.z + (pb.z - pa.z) * half };
        const p = bez(p0, { x: pa.x, z: pa.z }, p2, q);
        x = p.x; z = p.z;
        if (!hold) {
          const dx = 2 * (1 - q) * (pa.x - p0.x) + 2 * q * (p2.x - pa.x);
          const dz = 2 * (1 - q) * (pa.z - p0.z) + 2 * q * (p2.z - pa.z);
          yaw = Math.atan2(dx, dz);
        }
      }
      pts.push({ x, z, y: groundAt(x, z), hex: u < 0.5 ? en.from : en.to, yaw });
    }
  }
  let dist = 0;
  pts[0].dist = 0;
  for (let i = 1; i < pts.length; i++) {
    dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    pts[i].dist = dist;
  }
  return pts;
}

export function sampleCurve(curve, dist) {
  if (!curve.length) return { x: 0, z: 0, y: 0, yaw: 0, hex: null, dist: 0 };
  const d = Math.max(0, Math.min(curve[curve.length - 1].dist, dist));
  let i = 1;
  while (i < curve.length - 1 && curve[i].dist < d) i++;
  const a = curve[i - 1], b = curve[i];
  const span = Math.max(1e-5, b.dist - a.dist);
  const u = (d - a.dist) / span;
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    y: a.y + (b.y - a.y) * u,
    yaw: a.yaw + shortAngle(b.yaw - a.yaw) * u,
    hex: u < 0.5 ? a.hex : b.hex,
    dist: d,
  };
}

function nudgeOffEdge(x, z, hex) {
  const c = cfg();
  const h = hex || H(worldToHex(x, z).q, worldToHex(x, z).r);
  if (!h) return { x, z };
  const center = hexToWorld(h.q, h.r);
  const here = groundAt(x, z);
  const mid = groundAt(center.x, center.z);
  if (Math.abs(here - mid) < c.edgeRise) return { x, z };
  const dx = center.x - x, dz = center.z - z;
  const len = Math.hypot(dx, dz) || 1;
  const n = Math.min(c.edgeNudge, len);
  return { x: x + dx / len * n, z: z + dz / len * n };
}

function footWorld(sample, idx, kind, yaw) {
  const side = sideOf(idx);
  const lx = side * hipX(kind) * SCALE;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let x = sample.x + lx * c;
  let z = sample.z - lx * s;
  const nudged = nudgeOffEdge(x, z, sample.hex);
  x = nudged.x; z = nudged.z;
  return { x, y: groundAt(x, z) + ankleH(kind, idx) * SCALE, z };
}

function riskyHex(hex, mode, heat) {
  if (!hex) return false;
  if (testKind(hex)) return true;
  const from = H(S.pos.q, S.pos.r);
  return riskChance(from, hex, mode, heat) > 0;
}

function stepCount(length, stride) {
  const tol = cfg().strideTol;
  const lo = stride * (1 - tol), hi = stride * (1 + tol);
  let best = 1, bestErr = Infinity;
  const maxN = Math.max(1, Math.ceil(length / Math.max(0.15, lo)));
  for (let n = 1; n <= maxN; n++) {
    const fit = length / n;
    if (fit < lo - 1e-4 || fit > hi + 1e-4) continue;
    const err = Math.abs(fit - stride);
    if (err < bestErr) { bestErr = err; best = n; }
  }
  if (bestErr < Infinity) return best;
  return Math.max(1, Math.round(length / Math.max(0.2, stride)));
}

export function planShuffle(fromYaw, toYaw, kind = S.kind) {
  const delta = shortAngle(toYaw - fromYaw);
  const mag = Math.abs(delta);
  const n = mag < 0.03 ? 0 : Math.max(2, Math.ceil(mag / (Math.PI / 6) - 1e-6));
  const limpIdx = limping() ? mechIndexForDamage() : -1;
  const first = delta > 0 ? 1 : 0;
  const healthy = limpIdx >= 0 ? 1 - limpIdx : -1;
  const steps = [];
  for (let k = 0; k < n; k++) {
    const leg = healthy >= 0 ? healthy : (first + k) % 2;
    const yaw = k >= n - 2 ? fromYaw + delta : fromYaw + delta * ((k + 1) / n);
    steps.push({ foot: leg, yaw, phase: (k + 1) / Math.max(1, n), shuffle: true, drag: false });
  }
  return { kind: 'shuffle', steps, fromYaw, toYaw: fromYaw + delta, limpIdx, dur: Math.max(0.25, n * 0.17) * (limpIdx >= 0 ? ANIM.shared.limpShuffle : 1) };
}

export function planJumpLanding(entry, facing, kind = S.kind) {
  const yaw = dirAngle(facing);
  const center = hexToWorld(entry.to.q, entry.to.r);
  const sample = { x: center.x, z: center.z, hex: entry.to, yaw };
  const risk = riskyHex(entry.to, 'jump', S.heat);
  return [0, 1].map(idx => {
    const p = footWorld(sample, idx, kind, yaw);
    return { foot: idx, x: p.x, y: p.y, z: p.z, yaw, hex: entry.to, risk, closing: true };
  });
}

function readStartFeet(opts, kind, yaw, origin) {
  const out = [];
  for (let i = 0; i < 2; i++) {
    if (opts.startFeet?.[i]) {
      const p = opts.startFeet[i];
      out.push({ x: p.x, y: p.y, z: p.z });
    } else {
      const sample = { x: origin.x, z: origin.z, hex: origin.hex, yaw };
      out.push(footWorld(sample, i, kind, yaw));
    }
  }
  return out;
}

function bodyAt(feet, yaw, lead) {
  const x = (feet[0].x + feet[1].x) * 0.5 + Math.sin(yaw) * lead;
  const z = (feet[0].z + feet[1].z) * 0.5 + Math.cos(yaw) * lead;
  return { x, y: groundAt(x, z), z, yaw };
}

export function planMove(route, opts = {}) {
  const mode = opts.mode || S.mode;
  const hold = !!opts.hold;
  const kind = opts.kind || S.kind;
  const facing = opts.facing ?? S.facing;
  const entries = (route.entries || []).filter(en => !en.jump);
  const curve = buildPathCurve(entries, hold, facing);
  const length = curve.length ? curve[curve.length - 1].dist : 0;
  const stride0 = baseStride(kind, hold);
  const n = length < 0.05 ? 0 : stepCount(length, stride0);
  const stride = n ? length / n : stride0;
  const limpIdx = limping() ? mechIndexForDamage() : -1;
  const endFacing = opts.endFacing ?? plannedFinalFacing(route);
  const startYaw = hold ? dirAngle(facing) : (curve[0]?.yaw ?? dirAngle(facing));
  const startFeet = readStartFeet(opts, kind, startYaw, curve[0] || { x: 0, z: 0, hex: entries[0]?.from });
  const steps = [];
  let foot = opts.firstFoot ?? 0;
  const planted = startFeet.map(p => ({ ...p }));
  for (let i = 1; i <= n; i++) {
    const dist = i === n ? length : Math.min(length, stride * i);
    const sample = sampleCurve(curve, dist);
    const yaw = hold ? dirAngle(facing) : sample.yaw;
    if (limpIdx >= 0) foot = 1 - limpIdx;
    const p = footWorld(sample, foot, kind, yaw);
    const hex = sample.hex || entries[entries.length - 1]?.to;
    planted[foot] = { x: p.x, y: p.y, z: p.z };
    const body = bodyAt(planted, yaw, 0);
    steps.push({
      foot, x: p.x, y: p.y, z: p.z, yaw, dist, phase: i / Math.max(1, n),
      hex, risk: riskyHex(hex, mode, S.heat), closing: false, drag: false,
      start: false, time: 0, body,
    });
    if (limpIdx >= 0) {
      const dragSample = sampleCurve(curve, Math.min(length, dist + stride * 0.45));
      const dp = footWorld(dragSample, limpIdx, kind, yaw);
      steps.push({
        foot: limpIdx, x: dp.x, y: dp.y, z: dp.z, yaw, dist: dragSample.dist, phase: (i - 0.45) / Math.max(1, n),
        hex: dragSample.hex, risk: riskyHex(dragSample.hex, mode, S.heat), closing: false, drag: true, time: 0,
      });
    } else {
      foot = 1 - foot;
    }
  }
  const finalYaw = dirAngle(endFacing);
  const endHex = route.endHex || entries[entries.length - 1]?.to;
  const startHex = entries[0]?.from;
  const startCenter = startHex ? hexToWorld(startHex.q, startHex.r) : { x: curve[0]?.x || 0, z: curve[0]?.z || 0 };
  const endCenter = endHex ? hexToWorld(endHex.q, endHex.r) : sampleCurve(curve, length);
  const endSample = { x: endCenter.x, z: endCenter.z, hex: endHex, yaw: finalYaw };
  const closing = [0, 1].map(idx => {
    const p = footWorld(endSample, idx, kind, finalYaw);
    return { foot: idx, x: p.x, y: p.y, z: p.z, yaw: finalYaw, dist: length, phase: 1, hex: endHex, risk: riskyHex(endHex, mode, S.heat), closing: true, drag: false, time: 0 };
  });
  let t = 0;
  let walkSpeed = (mode === 'run' ? ANIM.shared.runSpeed : ANIM.shared.walkSpeed) * mechTempo();
  if (hold) {
    const last = entries[entries.length - 1];
    const back = last && ((dirBetween(last.from, last.to) - facing + 6) % 6) === 3;
    walkSpeed *= back ? ANIM.shared.backSpeed : ANIM.shared.strafeSpeed;
  }
  for (const st of steps) {
    t += Math.max(0.08, stride / Math.max(0.2, walkSpeed)) * (st.drag ? 0.45 : 1);
    st.time = t;
  }
  const closeDur = cfg().closeDur;
  const closeBody = bodyAt(closing, finalYaw, 0);
  for (const st of closing) { st.time = t + closeDur; st.body = closeBody; }
  const arriveAt = entries.map((en, i) => {
    if (i === entries.length - 1) return length;
    const hit = curve.find(p => p.hex && p.hex.q === en.to.q && p.hex.r === en.to.r);
    return hit ? hit.dist : length * (i + 1) / entries.length;
  });
  return {
    kind: 'gait', mode, hold, curve, steps, closing, stride, length, endFacing, limpIdx, arriveAt,
    startFeet, startDur: 0, closeDur, closeBody, strideScale: stride0 > 1e-5 ? stride / stride0 : 1,
    startCenter: { x: startCenter.x, z: startCenter.z, y: startHex ? groundAt(startCenter.x, startCenter.z) : 0 },
    endCenter: { x: endCenter.x, z: endCenter.z, y: endHex ? groundAt(endCenter.x, endCenter.z) : 0 },
    duration: t + closeDur, speed: walkSpeed,
  };
}

export function planPreview(route, mode = S.mode) {
  if (!route || !route.entries || !route.entries.length) return null;
  if (mode === 'jump' || route.entries.every(en => en.jump)) {
    const last = route.entries[route.entries.length - 1];
    const facing = plannedFinalFacing(route);
    return { kind: 'jump', entry: last, landing: planJumpLanding(last, facing), facing };
  }
  const hold = mode === 'walk' && S.holdFacing;
  return planMove(route, { mode, hold, endFacing: S.endFacing ?? plannedFinalFacing(route) });
}

export { mechIndexForDamage, sideOf };
