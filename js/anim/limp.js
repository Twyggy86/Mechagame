import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, LIMP_THRESHOLD } from '../data/rules.js';
import { dirAngle, hexToWorld, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, legDmgIndex } from '../core/state.js';
import { groundAt } from '../core/world.js';
import { smooth } from './feet.js';

// Limp v2 + turning & sidestep.
// Persistent damaged stance, plus a distance-driven cycle:
// unload -> healthy step -> weight transfer -> drag (damaged foot slides) -> settle.

const clamp01 = v => Math.min(1, Math.max(0, v));
const DEG = Math.PI / 180;

export function damagedLegIndex() {
  if (!rt.mech) return -1;
  return rt.mech.legs.findIndex(L => {
    const d = S.legDmg[legDmgIndex(L.side)];
    return d >= LIMP_THRESHOLD && d < 100;
  });
}

function limpTempo() {
  const kind = rt.mech?.kind;
  const t = ANIM[kind]?.limpTempo;
  return Math.max(0.4, Number.isFinite(t) ? t : 1);
}

export function limpDurations() {
  const A = ANIM.shared;
  const tempo = limpTempo();
  const unload = Math.max(0.05, A.limpUnloadSec ?? 0.324) / tempo;
  const healthy = Math.max(0.05, A.limpHealthyStepSec ?? 0.485) / tempo;
  const transfer = Math.max(0.05, A.limpTransferSec ?? 0.439) / tempo;
  const drag = Math.max(0.05, A.limpDragSec ?? 0.635) / tempo;
  const settle = Math.max(0.05, A.limpSettleSec ?? 0.416) / tempo;
  return { unload, healthy, transfer, drag, settle, total: unload + healthy + transfer + drag + settle };
}

function cycleDistance() {
  // One cycle advances by the healthy step. Phase seconds do not change step length.
  return Math.max(0.12, (ANIM.shared.limpHealthyStride ?? 0.55) * MECH_SCALE);
}

// World speed while limping, relative to the default movement tempo.
// The stride is spread over the configured real-time phase durations.
export function limpTravelSpeed() {
  return cycleDistance() / limpDurations().total * (3 * Math.max(0.01, ANIM.shared.limpSpeedScale ?? 1 / 3));
}

function smoother01(q) {
  q = clamp01(q);
  return q * q * q * (q * (q * 6 - 15) + 10);
}

// Cumulative pelvis-forward fraction F(u), u in [0,1] through the cycle.
// Outside transfer the pelvis advances at a constant low speed. Inside transfer a
// raised-cosine bump adds the surge. F(0)=0, F(1)=1, velocity matches at the wrap.
function forwardFraction(u, D) {
  const total = D.total;
  const uH = (D.unload + D.healthy) / total;
  const uT = uH + D.transfer / total;
  const T = Math.max(1e-4, uT - uH);
  let S2 = ANIM.shared.limpTransferForwardShare ?? 0.55;
  S2 = Math.min(0.92, Math.max(T, S2));
  const a = (1 - S2) / Math.max(1e-4, 1 - T);
  const b = (S2 - T) / (0.5 * T * Math.max(1e-4, 1 - T));
  u = clamp01(u);
  if (u <= uH) return a * u;
  if (u <= uT) {
    const x = (u - uH) / T;
    const bumpInt = 0.5 * x - Math.sin(2 * Math.PI * x) / (4 * Math.PI);
    return a * u + b * T * bumpInt;
  }
  return a * u + b * 0.5 * T;
}

function forwardOffset(u, D, C) {
  const F = forwardFraction(u, D);
  let off = (F - u) * C;
  const back = (ANIM.shared.limpSwingBack ?? 0.08) * MECH_SCALE;
  const total = D.total;
  const uH = (D.unload + D.healthy) / total;
  const uT = uH + D.transfer / total;
  let env = 0;
  if (u < uH) env = smoother01(u / Math.max(1e-4, uH));
  else if (u < uT) env = 1 - smoother01((u - uH) / Math.max(1e-4, uT - uH));
  off -= back * env;
  return off;
}

// Walking/turning vault. Height is in world units and is applied after the damaged-knee fit.
// It peaks late in transfer, as the pelvis comes over the planted healthy foot,
// then lowers continuously through drag and settle.
function walkingVault(tCycle, D) {
  const A = ANIM.shared;
  const transferRise = Math.max(0, A.limpTransferRise ?? 0.12);
  const arc = Math.max(0, A.limpTransferArc ?? 0.12);
  const peak = transferRise + arc;
  const t = tCycle;
  const start = D.unload + D.healthy;
  const endTransfer = start + D.transfer;
  const endDrag = endTransfer + D.drag;
  if (t <= start || t >= D.total || peak <= 0) return { value: 0, weight: 0 };
  const top = start + D.transfer * 0.62;
  let value;
  if (t <= top) {
    value = peak * smoother01((t - start) / Math.max(1e-5, top - start));
  } else {
    const pts = [
      [top, peak],
      [endTransfer, transferRise],
      [endDrag, transferRise * 0.45],
      [D.total, 0],
    ];
    const slopes = pts.slice(0, -1).map((a, i) => (pts[i + 1][1] - a[1]) / Math.max(1e-5, pts[i + 1][0] - a[0]));
    const m = [0, 0, 0, 0];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = slopes[i - 1], b = slopes[i];
      if (a * b > 0) {
        const h0 = pts[i][0] - pts[i - 1][0], h1 = pts[i + 1][0] - pts[i][0];
        const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
        m[i] = (w1 + w2) / (w1 / a + w2 / b);
      }
    }
    let i = 0;
    while (i < pts.length - 2 && t > pts[i + 1][0]) i++;
    const h = Math.max(1e-5, pts[i + 1][0] - pts[i][0]);
    const u = clamp01((t - pts[i][0]) / h);
    value = (2 * u ** 3 - 3 * u ** 2 + 1) * pts[i][1]
      + (u ** 3 - 2 * u ** 2 + u) * h * m[i]
      + (-2 * u ** 3 + 3 * u ** 2) * pts[i + 1][1]
      + (u ** 3 - u ** 2) * h * m[i + 1];
  }
  return { value: value * MECH_SCALE, weight: clamp01(value / peak) };
}

// Shared exact Bezier/straight path sampler used by both queue.js and limp.js.
export function stepPathSample(a, u, next, prevDir, prevCenter) {
  const pa = hexToWorld(a.a.q, a.a.r), pb = hexToWorld(a.b.q, a.b.r);
  const baseYaw = a.reverse ? dirAngle((a.dir + 3) % 6) : (a.yaw != null ? a.yaw : (a.hold ? dirAngle(S.facing) : dirAngle(a.dir)));
  let x = pa.x + (pb.x - pa.x) * u, z = pa.z + (pb.z - pa.z) * u;
  let yaw = baseYaw;
  let arcActive = false, arcSide = 0, arcS = 0;
  const half = ANIM.shared.arcHalf;
  const bez = (p0, p1, p2, s) => {
    const ia = (1 - s) * (1 - s), ib = 2 * (1 - s) * s, ic = s * s;
    return { x: ia * p0.x + ib * p1.x + ic * p2.x, z: ia * p0.z + ib * p1.z + ic * p2.z };
  };
  const tangent = (p0, p1, p2, s) => {
    const dx = 2 * (1 - s) * (p1.x - p0.x) + 2 * s * (p2.x - p1.x);
    const dz = 2 * (1 - s) * (p1.z - p0.z) + 2 * s * (p2.z - p1.z);
    return Math.atan2(dx, dz);
  };
  if (next && !next.afterPivot && next.dir !== a.dir && u > 1 - half) {
    const pc = hexToWorld(next.b.q, next.b.r);
    const s = ((u - (1 - half)) / half) * 0.5;
    const p0 = { x: pa.x + (pb.x - pa.x) * (1 - half), z: pa.z + (pb.z - pa.z) * (1 - half) };
    const p2 = { x: pb.x + (pc.x - pb.x) * half, z: pb.z + (pc.z - pb.z) * half };
    const p = bez(p0, { x: pb.x, z: pb.z }, p2, s);
    x = p.x; z = p.z;
    if (a.reverse) yaw = tangent(p0, { x: pb.x, z: pb.z }, p2, s) + Math.PI;
    else if (!a.hold) yaw = tangent(p0, { x: pb.x, z: pb.z }, p2, s);
    arcActive = true;
    arcSide = shortAngle((next.hold && !next.reverse ? baseYaw : dirAngle(next.dir) + (next.reverse ? Math.PI : 0)) - baseYaw) > 0 ? 1 : -1;
    arcS = s;
  } else if (!a.afterPivot && prevDir != null && prevDir !== a.dir && u < half) {
    const s = 0.5 + (u / half) * 0.5;
    const prevC = prevCenter || pa;
    const p0 = { x: prevC.x + (pa.x - prevC.x) * (1 - half), z: prevC.z + (pa.z - prevC.z) * (1 - half) };
    const p2 = { x: pa.x + (pb.x - pa.x) * half, z: pa.z + (pb.z - pa.z) * half };
    const p = bez(p0, { x: pa.x, z: pa.z }, p2, s);
    x = p.x; z = p.z;
    if (a.reverse) yaw = tangent(p0, { x: pa.x, z: pa.z }, p2, s) + Math.PI;
    else if (!a.hold) yaw = tangent(p0, { x: pa.x, z: pa.z }, p2, s);
    arcActive = true;
    arcSide = shortAngle(baseYaw - dirAngle(prevDir)) > 0 ? 1 : -1;
    arcS = s;
  }
  return { x, z, yaw, arcActive, arcSide, arcS };
}

function collectStepChain() {
  const chain = [];
  for (const an of rt.anims) {
    if (an.type === 'step') chain.push(an);
    else if (an.type === 'arrive') continue;
    else break;
  }
  return chain;
}

// Evaluate arc-length remaining and optionally the exact (pos, yaw) at distAhead along queued steps.
function sampleQueuedSteps(distAhead) {
  const chain = collectStepChain();
  if (!chain.length) return null;
  let total = 0;
  let found = null;
  const N = 16;
  for (let idx = 0; idx < chain.length; idx++) {
    const st = chain[idx];
    const next = idx + 1 < chain.length ? chain[idx + 1] : null;
    const prevDir = idx === 0 ? st.prevDir : chain[idx - 1].dir;
    const prevCenter = idx === 0 ? st.prevCenter : hexToWorld(chain[idx - 1].a.q, chain[idx - 1].a.r);
    const u0 = idx === 0 ? clamp01(st.t || 0) : 0;
    let prev = stepPathSample(st, u0, next, prevDir, prevCenter);
    for (let j = 1; j <= N; j++) {
      const u = u0 + (1 - u0) * (j / N);
      const cur = stepPathSample(st, u, next, prevDir, prevCenter);
      const seg = Math.hypot(cur.x - prev.x, cur.z - prev.z);
      if (distAhead != null && !found && total + seg >= distAhead) {
        const f = seg > 1e-6 ? (distAhead - total) / seg : 1;
        found = {
          pos: new THREE.Vector3(prev.x + (cur.x - prev.x) * f, 0, prev.z + (cur.z - prev.z) * f),
          yaw: prev.yaw + shortAngle(cur.yaw - prev.yaw) * f,
          atEnd: false,
        };
      }
      total += seg;
      prev = cur;
    }
    if (idx === chain.length - 1 && distAhead != null && !found) {
      const endYaw = st.reverse ? dirAngle((st.dir + 3) % 6) : (st.hold ? (st.yaw != null ? st.yaw : dirAngle(S.facing)) : dirAngle(st.dir));
      const pb = hexToWorld(st.b.q, st.b.r);
      found = { pos: new THREE.Vector3(pb.x, 0, pb.z), yaw: endYaw, atEnd: true };
    }
  }
  return { total, found };
}

export function restFootAt(idx, center, yaw, out = new THREE.Vector3()) {
  const L = rt.mech.legs[idx];
  const lx = L.hip.position.x * MECH_SCALE, lz = L.A[1] * MECH_SCALE;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.set(center.x + lx * c + lz * s, 0, center.z - lx * s + lz * c);
  out.y = groundAt(out.x, out.z) + L.ankleH * MECH_SCALE;
  return out;
}

// Compute the side-by-side damaged foot position opposite the planted healthy foot at yaw.
function sideBySideFoot(damaged, healthy, healthyPos, yaw, out = new THREE.Vector3()) {
  const Ld = rt.mech.legs[damaged], Lh = rt.mech.legs[healthy];
  const dlx = (Ld.hip.position.x - Lh.hip.position.x) * MECH_SCALE;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.set(healthyPos.x + dlx * c, 0, healthyPos.z - dlx * s);
  out.y = groundAt(out.x, out.z) + Ld.ankleH * MECH_SCALE;
  return out;
}

function axisNow() {
  const a = rt.gaitAxis;
  if (a && a.lengthSq() > 0.01) return a.clone().setY(0).normalize();
  return new THREE.Vector3(0, 0, 1).applyQuaternion(rt.mech.root.quaternion).setY(0).normalize();
}

function groundFoot(p, idx) {
  p.y = groundAt(p.x, p.z) + rt.mech.legs[idx].ankleH * MECH_SCALE;
  return p;
}

function ensureStance(dt, damaged) {
  if (!rt.limpStance) rt.limpStance = { amount: 0, side: 1, idx: 0 };
  const st = rt.limpStance;
  const want = damaged >= 0 && !S.shutdown && !S.fallen ? 1 : 0;
  if (damaged >= 0) {
    st.idx = damaged;
    st.side = rt.mech.legs[damaged].side;
  }
  const sec = want > st.amount
    ? Math.max(0.05, ANIM.shared.limpTransitionSec ?? 0.55)
    : Math.max(0.05, ANIM.shared.limpRecoverSec ?? 0.7);
  const step = dt / sec;
  if (st.amount < want) st.amount = Math.min(want, st.amount + step);
  else if (st.amount > want) st.amount = Math.max(want, st.amount - step);
  return st;
}

function currentFootWorldYaw(i) {
  const y = rt.mech.root.rotation.y;
  if (rt.limpIdleFootYaw && rt.limpIdleFootYaw[i] != null) return rt.limpIdleFootYaw[i];
  return y;
}

function freshWalk() {
  const pins = [0, 1].map(i => {
    const p = new THREE.Vector3();
    rt.mech.legs[i].ankle.getWorldPosition(p);
    groundFoot(p, i);
    return p;
  });
  const pinYaw = [0, 1].map(i => currentFootWorldYaw(i));
  const C = cycleDistance();
  let cycleDist = C;
  const queued = sampleQueuedSteps(null);
  if (queued && queued.total > 0.25) {
    const nCycles = Math.max(1, Math.round(queued.total / C));
    cycleDist = queued.total / nCycles;
  }
  return {
    dist: 0,
    cycleDist,
    prevGait: rt.gaitDist || 0,
    pin: pins,
    pinYaw,
    prevRoot: rt.mech.root.position.clone(),
    from: [null, null],
    fromYaw: [pinYaw[0], pinYaw[1]],
    swing: false,
    land: null,
    landYaw: pinYaw[0],
    dragFrom: null,
    dragFromYaw: pinYaw[0],
    dragTo: null,
    dragToYaw: pinYaw[0],
    dragging: false,
    fxT: 0,
    stop: null,
  };
}

// ---------- In-place limp turn (Item 2: healthy side only, ~limpTurnStepDeg per cycle) ----------

export function planLimpTurn(a) {
  const damaged = damagedLegIndex();
  const side = damaged >= 0 ? rt.mech.legs[damaged].side : 1;
  const healthySide = -side;
  a.from = rt.mech.root.rotation.y;
  let delta = shortAngle(a.to - a.from);
  // A 180° turn always rotates toward the healthy side.
  if (Math.abs(Math.abs(delta) - Math.PI) < 0.05) {
    delta = Math.PI * (healthySide > 0 ? 1 : -1);
  }
  a.delta = delta;
  a.toN = a.from + delta;
  const mag = Math.abs(delta);
  if (mag < 0.03 || damaged < 0) {
    a.n = 0;
    a.dur = 0.01;
    a.planned = true;
    a.limpTurn = null;
    return;
  }
  const stepDeg = Math.max(10, ANIM.shared.limpTurnStepDeg ?? 30);
  const nCycles = Math.max(1, Math.round(mag / (stepDeg * DEG)));
  const D = limpDurations();
  a.n = nCycles;
  a.dur = nCycles * D.total;
  a.planned = true;
  const center = rt.mech.root.position.clone();
  const pins = [0, 1].map(i => restFootAt(i, center, a.from));
  a.limpTurn = {
    nCycles,
    cycleDur: D.total,
    stepDelta: delta / nCycles,
    center,
    damaged,
    healthy: 1 - damaged,
    side,
    pin: pins,
    pinYaw: [a.from, a.from],
    prevPhase: null,
    fxT: 0,
  };
  rt.limpWalk = null;
}

export function finishLimpTurn(a) {
  if (!a || !a.limpTurn) return;
  const center = a.limpTurn.center;
  rt.limpIdleFeet = [0, 1].map(i => restFootAt(i, center, a.toN));
  rt.limpIdleFootYaw = [a.toN, a.toN];
  rt.limpPhase = 'stance';
  rt.limpDrag = false;
}

function turnPose(a, dt) {
  const T = a.limpTurn;
  const D = limpDurations();
  const A = ANIM.shared;
  const k = Math.min(T.nCycles - 1, Math.floor(Math.max(0, a.t) / Math.max(1e-4, T.cycleDur)));
  const tc = clamp01((a.t - k * T.cycleDur) / Math.max(1e-4, T.cycleDur)) * D.total;

  const tU = D.unload;
  const tH = tU + D.healthy;
  const tT = tH + D.transfer;
  const tD = tT + D.drag;

  let phase = 'settle';
  if (tc < tU) phase = 'unload';
  else if (tc < tH) phase = 'healthy';
  else if (tc < tT) phase = 'transfer';
  else if (tc < tD) phase = 'drag';

  const yaw0 = a.from + k * T.stepDelta;
  const yaw1 = a.from + (k + 1) * T.stepDelta;
  const damaged = T.damaged;
  const healthy = T.healthy;
  const side = T.side;
  const towardDamaged = -side;
  const unloadRoll = (A.limpUnloadRollDeg ?? 5) * DEG;
  const stanceRoll = (A.limpStanceRollDeg ?? 8) * DEG;
  const transferShift = (A.limpTransferShift ?? 0.22) * MECH_SCALE;

  // Body rotates smoothly across healthy + transfer so velocity is continuous.
  let bodyYaw = yaw0;
  if (tc <= tU) bodyYaw = yaw0;
  else if (tc >= tT) bodyYaw = yaw1;
  else bodyYaw = yaw0 + T.stepDelta * smoother01((tc - tU) / Math.max(1e-4, tT - tU));
  rt.mech.root.rotation.y = bodyYaw;

  let extraRoll = 0, shiftToHealthy = 0, kneeEase = 0, extraDrop = 0;
  if (phase === 'unload') {
    extraRoll = towardDamaged * unloadRoll * smooth(tc / Math.max(1e-4, tU));
  } else if (phase === 'healthy') {
    extraRoll = towardDamaged * unloadRoll;
  } else if (phase === 'transfer') {
    const q = smoother01((tc - tH) / Math.max(1e-4, tT - tH));
    extraRoll = towardDamaged * unloadRoll * (1 - q) - towardDamaged * stanceRoll * q;
    shiftToHealthy = transferShift * q;
    kneeEase = q;
  } else if (phase === 'drag') {
    extraRoll = -towardDamaged * stanceRoll;
    shiftToHealthy = transferShift;
    kneeEase = 1;
  } else {
    const u = smooth((tc - tD) / Math.max(1e-4, D.total - tD));
    extraRoll = -towardDamaged * stanceRoll * (1 - u);
    shiftToHealthy = transferShift * (1 - u);
    kneeEase = 1 - u;
    const sink = (A.limpSettleSink ?? 0.045) * MECH_SCALE;
    const bump = Math.sin(Math.PI * u);
    extraDrop = sink * bump * bump;
  }

  const h0 = restFootAt(healthy, T.center, yaw0);
  const h1 = restFootAt(healthy, T.center, yaw1);
  const d0 = restFootAt(damaged, T.center, yaw0);
  const d1 = restFootAt(damaged, T.center, yaw1);

  const feet = [null, null];
  const footYaw = [yaw0, yaw0];
  let stepFx = null, spark = 0, dust = false;

  if (phase === 'unload') {
    feet[healthy] = h0; footYaw[healthy] = yaw0;
    feet[damaged] = d0; footYaw[damaged] = yaw0;
  } else if (phase === 'healthy') {
    const q = clamp01((tc - tU) / Math.max(1e-4, tH - tU));
    const sq = smoother01(q);
    // Healthy foot steps outward and slightly back along the turn arc.
    const pos = h0.clone().lerp(h1, sq);
    // Slight outward bow along healthy side so the sidestep clears cleanly.
    const bow = Math.sin(Math.PI * q) * 0.06 * MECH_SCALE;
    const midYaw = yaw0 + T.stepDelta * 0.5;
    const outSide = -side; // healthy side in local X
    pos.x += outSide * Math.cos(midYaw) * bow;
    pos.z -= outSide * Math.sin(midYaw) * bow;
    const lift = Math.sin(Math.PI * q);
    pos.y = h0.y + (h1.y - h0.y) * sq + (A.limpHealthyLift ?? 0.22) * MECH_SCALE * lift * lift;
    feet[healthy] = pos;
    footYaw[healthy] = yaw0 + T.stepDelta * sq;
    // Damaged foot is the pivot: pinned in position and yaw.
    feet[damaged] = d0;
    footYaw[damaged] = yaw0;
  } else if (phase === 'transfer') {
    if (T.prevPhase === 'healthy') stepFx = { leg: healthy, event: 'step', scale: 1.1 };
    feet[healthy] = h1; footYaw[healthy] = yaw1;
    // Damaged foot stays pinned during transfer.
    feet[damaged] = d0; footYaw[damaged] = yaw0;
  } else if (phase === 'drag') {
    feet[healthy] = h1; footYaw[healthy] = yaw1;
    const q = smoother01((tc - tT) / Math.max(1e-4, tD - tT));
    const ang = yaw0 + T.stepDelta * q;
    // Damaged foot slides along the circular ground arc and rotates to the new heading.
    feet[damaged] = restFootAt(damaged, T.center, ang);
    footYaw[damaged] = ang;
    T.fxT += dt;
    if (T.fxT > 0.1) { T.fxT = 0; spark = 2; dust = true; }
  } else {
    feet[healthy] = h1; footYaw[healthy] = yaw1;
    feet[damaged] = d1; footYaw[damaged] = yaw1;
  }
  T.prevPhase = phase;

  const vault = walkingVault(tc, D);
  return {
    feet, footYaw, drag: phase === 'drag', phase,
    extraRoll, extraDrop, shiftToHealthy, rise: vault.value,
    kneeEase, stepFx, spark, dust, forward: 0, pitch: 0, axis: null, vault,
  };
}

export function updateLimpV2(dt, controlled) {
  const damaged = damagedLegIndex();
  const stance = ensureStance(dt, damaged);
  const amount = smooth(clamp01(stance.amount));
  const side = stance.side || 1;

  const activeTurn = damaged >= 0 && !controlled && !rt.slipPhase && rt.anims[0]?.type === 'turn' && rt.anims[0].limpTurn;
  const lab = rt.anims.length === 0 && rt.walkWeight > 0.5;
  const stepping = damaged >= 0 && !controlled && !activeTurn && !rt.slipPhase && (rt.anims.some(a => a.type === 'step') || lab);

  let gait = null;
  if (activeTurn) {
    gait = turnPose(rt.anims[0], dt);
  } else if (stepping) {
    if (!rt.limpWalk || rt.limpWalk.stop) rt.limpWalk = freshWalk();
    const W = rt.limpWalk;
    const rootNow = rt.mech.root.position;
    if (!W.prevRoot) W.prevRoot = rootNow.clone();
    const movedEarly = Math.hypot(rootNow.x - W.prevRoot.x, rootNow.z - W.prevRoot.z);
    const g = rt.gaitDist || 0;
    const dd = g - W.prevGait;
    // Game: advance the cycle by the distance the root actually travelled, so clip-transition
    // phase matching (which may shift rt.gaitDist by a stride) cannot desync the limp cycle.
    // Lab treadmill: the root stays put, so use the gait advance.
    const treadmill = rt.anims.length === 0;
    if (treadmill) { if (dd > 0 && dd < 2) W.dist += dd; }
    else if (movedEarly > 1e-6) W.dist += movedEarly;
    W.prevGait = g;
    // Treadmill keeps the root in place. Slide the planted feet back by the gait advance
    // that the root did not travel, so the lab walk stays under the body.
    const root = rt.mech.root.position;
    if (!W.prevRoot) W.prevRoot = root.clone();
    W.prevRoot.copy(root);
    if (treadmill && dd > 0 && dd < 2) {
      const slip = Math.max(0, dd - movedEarly);
      if (slip > 1e-5) {
        const axis = axisNow();
        const shift = p => { if (p) p.addScaledVector(axis, -slip); };
        W.pin.forEach(shift);
        W.from.forEach(shift);
        shift(W.dragFrom);
        shift(W.land);
        shift(W.dragTo);
      }
    }
    gait = walkPose(W, damaged, dt);
  } else if (rt.limpWalk && !rt.limpWalk.stop) {
    const from = [0, 1].map(i => {
      const p = new THREE.Vector3();
      rt.mech.legs[i].ankle.getWorldPosition(p);
      p.y = groundAt(p.x, p.z) + rt.mech.legs[i].ankleH * MECH_SCALE;
      return p;
    });
    const fromYaw = rt.limpWalk.pinYaw ? [...rt.limpWalk.pinYaw] : [rt.mech.root.rotation.y, rt.mech.root.rotation.y];
    rt.limpWalk.stop = {
      t: 0,
      from,
      fromYaw,
      extraRoll: rt.limpWalk.body ? rt.limpWalk.body.extraRoll : 0,
      shiftToHealthy: rt.limpWalk.body ? rt.limpWalk.body.shiftToHealthy : 0,
      rise: rt.limpWalk.body ? rt.limpWalk.body.rise : 0,
      kneeEase: rt.limpWalk.body ? rt.limpWalk.body.kneeEase : 0,
      vault: rt.limpWalk.body ? rt.limpWalk.body.vault : null,
      forward: rt.limpWalk.body ? rt.limpWalk.body.forward : 0,
      pitch: rt.limpWalk.body ? rt.limpWalk.body.pitch : 0,
    };
  }

  if (rt.limpWalk && rt.limpWalk.stop) {
    const st = rt.limpWalk.stop;
    st.t += dt;
    const u = smooth(clamp01(st.t / 0.4));
    // Keep the feet where the step stopped. Sliding them to the rest pose dragged them 16-20 cm.
    const feet = [0, 1].map(i => st.from[i].clone());
    const footYaw = st.fromYaw ? [...st.fromYaw] : [rt.mech.root.rotation.y, rt.mech.root.rotation.y];
    if (st.t >= 0.4) {
      rt.limpIdleFeet = feet.map(f => f.clone());
      rt.limpIdleFootYaw = [...footYaw];
      rt.limpWalk = null;
    }
    gait = {
      feet, footYaw, drag: false, phase: 'stop', extraDrop: 0,
      extraRoll: (st.extraRoll || 0) * (1 - u),
      shiftToHealthy: (st.shiftToHealthy || 0) * (1 - u),
      rise: (st.rise || 0) * (1 - u),
      kneeEase: (st.kneeEase || 0) * (1 - u),
      vault: st.vault ? { value: st.vault.value * (1 - u), weight: st.vault.weight * (1 - u) } : null,
      forward: (st.forward || 0) * (1 - u),
      pitch: (st.pitch || 0) * (1 - u),
      axis: axisNow(),
    };
  }

  if (!gait && damaged >= 0 && rt.limpIdleFeet && !controlled) {
    const footYaw = rt.limpIdleFootYaw ? [...rt.limpIdleFootYaw] : [rt.mech.root.rotation.y, rt.mech.root.rotation.y];
    gait = { feet: rt.limpIdleFeet.map(f => f.clone()), footYaw, drag: false, phase: 'stance', extraRoll: 0, shiftToHealthy: 0, rise: 0, kneeEase: 0 };
  }
  if (damaged < 0) { rt.limpIdleFeet = null; rt.limpIdleFootYaw = null; }

  if (stance.amount <= 0.001 && !gait) return null;

  const A = ANIM.shared;
  // Local +X is the mech's left (side > 0). Shift toward the damaged foot.
  // Positive torso roll moves the top toward local -X, so leaning toward the damaged
  // side uses the opposite sign from the lateral shift.
  const shift = side * (A.limpStanceShift ?? 0.16) * MECH_SCALE * amount;
  const roll = -side * (A.limpStanceRollDeg ?? 8) * DEG * amount;
  const drop = (A.limpStanceDrop ?? 0.18) * MECH_SCALE * amount;

  const out = {
    feet: gait ? gait.feet : null,
    footYaw: gait ? gait.footYaw || null : null,
    pelvisX: shift,
    pelvisY: -drop,
    roll,
    // Pelvis and torso are welded: the pelvis carries the whole visible lean.
    pelvisRoll: roll * (A.limpPelvisRollScale ?? 1.5),
    drag: false,
    stepFx: null,
    spark: 0,
    dust: false,
    phase: 'stance',
    damaged,
    kneeBend: amount,
    kneeEase: 0,
  };
  if (gait) {
    out.feet = gait.feet;
    out.footYaw = gait.footYaw || null;
    // extraRoll is a signed offset in radians, already aimed at the damaged or healthy side.
    out.roll += gait.extraRoll || 0;
    out.pelvisRoll += (gait.extraRoll || 0) * (A.limpPelvisRollScale ?? 1.5);
    out.pelvisY += -(gait.extraDrop || 0) + (gait.vault ? 0 : (gait.rise || 0));
    out.vault = gait.vault || null;
    // Move toward the healthy foot: opposite of damaged side.
    out.pelvisX += -side * (gait.shiftToHealthy || 0);
    out.drag = !!gait.drag;
    out.stepFx = gait.stepFx || null;
    out.spark = gait.spark || 0;
    out.dust = !!gait.dust;
    out.phase = gait.phase;
    out.kneeEase = gait.kneeEase || 0;
    out.forward = gait.forward || 0;
    out.pitch = gait.pitch || 0;
    out.axis = gait.axis || null;
  }
  if (out.phase === 'settle' && rt.limpPrevPhase !== 'settle' && damaged >= 0) {
    const amp = ANIM.shared.limpSettleShake ?? 0.016;
    if (amp > 0) {
      rt.landShakeAmp = amp * MECH_SCALE;
      rt.landShakeT = 0;
      rt.landShakeDur = 0.48;
      rt.limpShakeActive = true;
    }
  }
  rt.limpPrevPhase = out.phase;
  rt.limpPhase = out.phase;
  rt.limpDrag = out.drag;
  return out;
}

function walkPose(W, damaged, dt) {
  const D = limpDurations();
  const C = W.cycleDist || cycleDistance();
  const healthy = 1 - damaged;
  const axis = axisNow();
  const p = ((W.dist % C) + C) % C;
  const tU = D.unload / D.total * C;
  const tH = tU + D.healthy / D.total * C;
  const tT = tH + D.transfer / D.total * C;
  const tD = tT + D.drag / D.total * C;

  let phase = 'settle';
  if (p < tU) phase = 'unload';
  else if (p < tH) phase = 'healthy';
  else if (p < tT) phase = 'transfer';
  else if (p < tD) phase = 'drag';

  const A = ANIM.shared;
  let extraRoll = 0;
  let shiftToHealthy = 0;
  let rise = 0;
  let kneeEase = 0;
  let extraDrop = 0;
  const unloadRoll = (A.limpUnloadRollDeg ?? 5) * DEG;
  const transferShift = (A.limpTransferShift ?? 0.22) * MECH_SCALE;
  const transferRise = (A.limpTransferRise ?? 0.08) * MECH_SCALE;

  const side = rt.mech.legs[damaged].side;
  const stanceRoll = (A.limpStanceRollDeg ?? 8) * DEG;
  // Signed roll offset. Negative side leans toward the damaged leg.
  const towardDamaged = -side;
  if (phase === 'unload') {
    extraRoll = towardDamaged * unloadRoll * smooth(p / Math.max(1e-4, tU));
  } else if (phase === 'healthy') {
    // Stay leaned onto the damaged leg while the healthy foot reaches forward.
    extraRoll = towardDamaged * unloadRoll;
    shiftToHealthy = 0;
  } else if (phase === 'transfer' || phase === 'drag') {
    if (phase === 'transfer') {
      const u = clamp01((p - tH) / Math.max(1e-4, tT - tH));
      const q = smoother01(u);
      // Lateral shift and roll toward level coincide with the forward surge.
      extraRoll = towardDamaged * unloadRoll * (1 - q) - towardDamaged * stanceRoll * q;
      shiftToHealthy = transferShift * q;
      kneeEase = q;
    } else {
      extraRoll = -towardDamaged * stanceRoll;
      shiftToHealthy = transferShift;
      rise = transferRise;
      kneeEase = 1;
    }
  } else {
    const u = smooth((p - tD) / Math.max(1e-4, C - tD));
    extraRoll = -towardDamaged * stanceRoll * (1 - u);
    shiftToHealthy = transferShift * (1 - u);
    rise = transferRise * (1 - u);
    kneeEase = 1 - u;
    // Soft compression as the weight lands back on the damaged leg, then release.
    const sink = (ANIM.shared.limpSettleSink ?? 0.045) * MECH_SCALE;
    const bump = Math.sin(Math.PI * u);
    extraDrop = sink * bump * bump;
  }

  const feet = [null, null];
  const footYaw = [W.pinYaw[0], W.pinYaw[1]];
  let stepFx = null;
  let spark = 0;
  let dust = false;
  const healthySwing = phase === 'healthy';
  const drag = phase === 'drag';
  const maxTurnRad = Math.max(5, A.limpWalkTurnDeg ?? 25) * DEG;

  if (healthySwing && !W.swing) {
    W.swing = true;
    W.from[healthy] = W.pin[healthy].clone();
    W.fromYaw[healthy] = W.pinYaw[healthy];
    const remCycle = C - p;
    const pred = sampleQueuedSteps(remCycle);
    if (pred && pred.found) {
      const rawDelta = shortAngle(pred.found.yaw - W.fromYaw[healthy]);
      const finalCycle = pred.found.atEnd || pred.total <= C * 1.15;
      const clamped = finalCycle ? rawDelta : THREE.MathUtils.clamp(rawDelta, -maxTurnRad, maxTurnRad);
      W.landYaw = W.fromYaw[healthy] + clamped;
      W.land = restFootAt(healthy, pred.found.pos, W.landYaw);
    } else if (rt.arcActive && rt.labTurnRate) {
      // Lab walking arc turn preview: predict root on circular arc ahead by remCycle.
      const y0 = rt.mech.root.rotation.y;
      const dYaw = THREE.MathUtils.clamp(rt.labTurnRate * remCycle, -maxTurnRad, maxTurnRad);
      const yEnd = y0 + dYaw;
      const midY = y0 + dYaw * 0.5;
      const chord = Math.abs(dYaw) > 1e-4 ? remCycle * (2 * Math.sin(dYaw * 0.5) / dYaw) : remCycle;
      const posEnd = new THREE.Vector3(
        rt.mech.root.position.x + Math.sin(midY) * chord,
        0,
        rt.mech.root.position.z + Math.cos(midY) * chord,
      );
      W.landYaw = yEnd;
      W.land = restFootAt(healthy, posEnd, W.landYaw);
    } else {
      W.landYaw = rt.mech.root.rotation.y;
      const to = W.from[healthy].clone().addScaledVector(axis, C);
      groundFoot(to, healthy);
      W.land = to;
    }
  }
  if (!healthySwing && W.swing) {
    W.swing = false;
    if (W.land) {
      W.pin[healthy] = W.land.clone();
      W.pinYaw[healthy] = W.landYaw;
      stepFx = { leg: healthy, event: 'step', scale: 1.2 };
    }
  }
  if (healthySwing) {
    const q = clamp01((p - tU) / Math.max(1e-4, tH - tU));
    const sq = smoother01(q);
    const from = W.from[healthy];
    const to = W.land || from.clone().addScaledVector(axis, C);
    const pos = from.clone().lerp(to, sq);
    const arc = Math.sin(Math.PI * q);
    pos.y = from.y + (to.y - from.y) * sq + (A.limpHealthyLift ?? 0.22) * MECH_SCALE * arc * arc;
    feet[healthy] = pos;
    footYaw[healthy] = W.fromYaw[healthy] + shortAngle(W.landYaw - W.fromYaw[healthy]) * sq;
  } else {
    feet[healthy] = W.pin[healthy].clone();
    footYaw[healthy] = W.pinYaw[healthy];
  }

  if (drag && !W.dragging) {
    W.dragging = true;
    W.dragFrom = W.pin[damaged].clone();
    W.dragFromYaw = W.pinYaw[damaged];
    W.dragToYaw = W.pinYaw[healthy];
    // Side by side with the planted healthy foot in the new heading.
    W.dragTo = sideBySideFoot(damaged, healthy, W.pin[healthy], W.dragToYaw);
  }
  if (!drag && W.dragging) {
    W.dragging = false;
    if (W.dragTo) {
      W.pin[damaged] = W.dragTo.clone();
      W.pinYaw[damaged] = W.dragToYaw;
    }
  }
  if (drag) {
    const q0 = clamp01((p - tT) / Math.max(1e-4, tD - tT));
    const q = smoother01(q0);
    const from = W.dragFrom;
    const to = W.dragTo || sideBySideFoot(damaged, healthy, W.pin[healthy], W.pinYaw[healthy]);
    const pos = from.clone().lerp(to, q);
    // On a turn, bow the drag slightly outward so the foot traces a smooth arc.
    const dYaw = shortAngle(W.dragToYaw - W.dragFromYaw);
    if (Math.abs(dYaw) > 0.02) {
      const midYaw = W.dragFromYaw + dYaw * 0.5;
      const bow = Math.sin(Math.PI * q0) * Math.abs(dYaw) * 0.18 * MECH_SCALE;
      pos.x += side * Math.cos(midYaw) * bow;
      pos.z -= side * Math.sin(midYaw) * bow;
    }
    groundFoot(pos, damaged);
    feet[damaged] = pos;
    footYaw[damaged] = W.dragFromYaw + dYaw * q;
    W.fxT += dt;
    if (W.fxT > 0.1) { W.fxT = 0; spark = 2; dust = true; }
  } else {
    feet[damaged] = W.pin[damaged].clone();
    groundFoot(feet[damaged], damaged);
    footYaw[damaged] = W.pinYaw[damaged];
  }

  // Forward progress of the pelvis is slower than the root while the healthy leg
  // reaches out, then surges over the planted foot during transfer.
  const forward = forwardOffset(p / C, D, C);
  let pitch = 0;
  const pitchDeg = A.limpTransferPitchDeg ?? 4;
  const fwd = new THREE.Vector3(Math.sin(rt.mech.root.rotation.y), 0, Math.cos(rt.mech.root.rotation.y));
  const fwdAlign = clamp01(axis.dot(fwd));
  if (phase === 'transfer') {
    const q = clamp01((p - tH) / Math.max(1e-4, tT - tH));
    const sq = smoother01(q);
    pitch = pitchDeg * DEG * Math.sin(Math.PI * sq) * fwdAlign;
  } else if (phase === 'drag') {
    const q = clamp01((p - tT) / Math.max(1e-4, tD - tT));
    pitch = pitchDeg * DEG * (1 - smoother01(q)) * 0.35 * fwdAlign;
  }

  const vault = walkingVault(p / C * D.total, D);
  rise = vault.value;
  W.body = { extraRoll, shiftToHealthy, rise, kneeEase, forward, pitch, vault };
  return { feet, footYaw, drag, phase, extraRoll, extraDrop, shiftToHealthy, rise, kneeEase, stepFx, spark, dust, forward, pitch, axis, vault };
}

// Bend the damaged knee toward its limit while the damaged stance is active.
export function fitDamagedKnee(m, idx, foot, bend, ease) {
  if (idx < 0 || !foot || bend <= 0.001) return;
  const L = m.legs[idx];
  const limit = THREE.MathUtils.clamp(ANIM.shared.limpDamagedKneeLimitDeg ?? 55, 25, 160);
  const unload = Math.max(0, ANIM.shared.limpDamagedUnloadKneeDeg ?? 12);
  const angle = THREE.MathUtils.degToRad(Math.min(165, limit + ease * unload));
  const scale = m.root.getWorldScale(new THREE.Vector3()).x || 1;
  const L1 = L.L1 * scale, L2 = L.L2 * scale;
  const dWant = Math.sqrt(Math.max(1e-4, L1 * L1 + L2 * L2 - 2 * L1 * L2 * Math.cos(angle)));
  const hip = new THREE.Vector3();
  let wantPull = null;
  const floorY = m.pelvisY - (ANIM.shared.limpStanceDrop ?? 0.18) - (ANIM.shared.limpKneeDropMax ?? 0.42);
  for (let i = 0; i < 10; i++) {
    m.root.updateMatrixWorld(true);
    L.hip.getWorldPosition(hip);
    const d = hip.distanceTo(foot);
    if (d <= dWant + 0.004) break;
    if (m.pelvis.position.y <= floorY) break;
    const drop = Math.min(0.08 * scale, (d - dWant) * 0.7) * bend;
    m.pelvis.position.y = Math.max(floorY, m.pelvis.position.y - drop / scale);
    m.pelvis.position.x += L.side * Math.min(drop, 0.03 * scale) * 0.2 / scale;
  }
  // If the knee is more bent than the target, raise the pelvis until the hip-foot
  // distance matches. This is what straightens the damaged knee as load leaves it.
  for (let i = 0; i < 8; i++) {
    m.root.updateMatrixWorld(true);
    L.hip.getWorldPosition(hip);
    const d = hip.distanceTo(foot);
    if (d >= dWant - 0.004) break;
    const rise = Math.min(0.06 * scale, (dWant - d) * 0.8) * bend;
    m.pelvis.position.y += rise / scale;
  }
  // Pull the pelvis horizontally toward the damaged foot when the leg is stretched
  // by body rotation, so the loaded knee can stay near its bend limit.
  m.root.updateMatrixWorld(true);
  L.hip.getWorldPosition(hip);
  const horiz = Math.hypot(foot.x - hip.x, foot.z - hip.z);
  const vertical = hip.y - foot.y;
  const need = Math.sqrt(Math.max(0, dWant * dWant - vertical * vertical));
  if (horiz > need + 0.01 && bend > 0.001) {
    const pull = Math.min(0.55 * scale, (horiz - need) * 0.9) * bend;
    const wx = (foot.x - hip.x) / Math.max(1e-4, horiz) * pull;
    const wz = (foot.z - hip.z) / Math.max(1e-4, horiz) * pull;
    const inv = m.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const local = new THREE.Vector3(wx, 0, wz).applyQuaternion(inv);
    // Keep the knee pull lateral. Its forward component was snapping the light pelvis
    // ahead during settle and unload, which hid the transfer surge.
    local.z = 0;
    m.pelvis.position.x += local.x / scale;
    m.pelvis.position.z += local.z / scale;
    wantPull = { x: local.x / scale, z: local.z / scale };
  }
  // Ease the horizontal knee pull so it cannot snap the pelvis forward in one burst.
  const prev = rt.limpKneePull || { x: 0, z: 0 };
  const tau = Math.max(0.04, ANIM.shared.limpKneePullSmoothSec ?? 0.16);
  const dt = rt.limpPoseDt || 1 / 30;
  const k = 1 - Math.exp(-dt / tau);
  const applied = {
    x: prev.x + ((wantPull ? wantPull.x : 0) - prev.x) * k,
    z: prev.z + ((wantPull ? wantPull.z : 0) - prev.z) * k,
  };
  rt.limpKneePull = applied;
  m.pelvis.position.x += applied.x - (wantPull ? wantPull.x : 0);
  m.pelvis.position.z += applied.z - (wantPull ? wantPull.z : 0);
  m.root.updateMatrixWorld(true);
}

export function applyDamagedKnee(L, bend, ease) {
  const limit = (ANIM.shared.limpDamagedKneeLimitDeg ?? 55) * DEG;
  const unload = (ANIM.shared.limpDamagedUnloadKneeDeg ?? 12) * DEG;
  const extra = bend * limit * 0.15 * (1 - 0.6 * ease) - ease * unload * 0.15;
  L.knee.rotation.x += extra;
}

// The damaged knee fit controls the loaded stance. As weight moves onto the healthy
// leg, release that fit and add the vault on top. The IK lets the damaged knee
// straighten while its foot remains pinned to the ground.
export function applyLimpVault(m, pose, before) {
  if (!pose || !pose.vault) {
    rt.limpVaultBase = null;
    return;
  }
  const v = pose.vault;
  if (!rt.limpVaultBase || rt.limpVaultBase.mech !== m) {
    rt.limpVaultBase = { mech: m, y: m.pelvis.position.y };
  }
  const w = v.weight;
  if (w <= 0 && pose.phase !== 'stop') {
    rt.limpVaultBase.y = m.pelvis.position.y;
  }
  const base = rt.limpVaultBase.y;
  const scale = m.root.getWorldScale(new THREE.Vector3()).x || 1;
  m.pelvis.position.y += (base - m.pelvis.position.y) * w + v.value / scale;
  // Release the horizontal correction of the unloaded damaged leg as well.
  m.pelvis.position.x += (before.x - m.pelvis.position.x) * w;
  m.pelvis.position.z += (before.z - m.pelvis.position.z) * w;
  m.root.updateMatrixWorld(true);
}

// Lower the pelvis only as much as needed to keep planted feet within leg reach.
// The soft limit enters gradually and never pushes a planted foot away from its pin.
export function limitLimpReach(m, pose) {
  if (!pose || pose.damaged < 0 || !pose.vault || !pose.feet) return;
  const w = pose.vault.weight;
  if (w <= 0.0001) return;
  m.root.updateMatrixWorld(true);
  const scale = m.root.getWorldScale(new THREE.Vector3()).x || 1;
  let limit = Infinity;
  const hip = new THREE.Vector3();
  m.legs.forEach((L, i) => {
    const foot = pose.feet[i];
    if (!foot) return;
    L.hip.getWorldPosition(hip);
    const reach = (L.L1 + L.L2) * scale * 0.94;
    const horizontal2 = (foot.x - hip.x) ** 2 + (foot.z - hip.z) ** 2;
    const vertical = Math.sqrt(Math.max(0, reach * reach - horizontal2));
    const maxDelta = foot.y + vertical - hip.y;
    limit = Math.min(limit, m.pelvis.position.y + maxDelta / scale);
  });
  if (!Number.isFinite(limit)) return;
  const y = m.pelvis.position.y;
  const base = rt.limpVaultBase && rt.limpVaultBase.mech === m ? rt.limpVaultBase.y : Math.min(y, limit);
  const margin = 0.08;
  let capped = y;
  if (y > limit - margin) {
    const x = y - (limit - margin);
    capped = limit - margin + margin * (1 - Math.exp(-x / margin));
  }
  // Blend in with the vault so entering and leaving the loaded stance is continuous.
  if (capped < y) {
    const k = smoother01(w / 0.25);
    const target = Math.max(Math.min(y, base), capped);
    m.pelvis.position.y = y + (target - y) * k;
  }
  m.root.updateMatrixWorld(true);
}
