import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, LIMP_THRESHOLD } from '../data/rules.js';
import { rt } from '../core/runtime.js';
import { S, legDmgIndex } from '../core/state.js';
import { groundAt } from '../core/world.js';
import { restFootWorld, smooth } from './feet.js';

// Limp v2.
// Persistent damaged stance, plus a distance-driven cycle:
// unload -> healthy step -> weight transfer -> drag (damaged foot slides) -> settle.

const TEMPO_REF = 0.375;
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

function durations() {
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
  // One cycle advances by the short healthy step. Phase seconds do not change step length.
  return Math.max(0.12, (ANIM.shared.limpHealthyStride ?? 0.55) * MECH_SCALE);
}

// World speed while limping, relative to the default movement tempo.
// The short stride is spread over the configured real-time phase durations.
export function limpTravelSpeed() {
  return cycleDistance() / durations().total * (3 * Math.max(0.01, ANIM.shared.limpSpeedScale ?? 1 / 3));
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
  let S = ANIM.shared.limpTransferForwardShare ?? 0.55;
  S = Math.min(0.92, Math.max(T, S));
  const a = (1 - S) / Math.max(1e-4, 1 - T);
  const b = (S - T) / (0.5 * T * Math.max(1e-4, 1 - T));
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
  const uU = D.unload / total;
  const uH = (D.unload + D.healthy) / total;
  const uT = uH + D.transfer / total;
  let env = 0;
  if (u < uH) env = smoother01(u / Math.max(1e-4, uH));
  else if (u < uT) env = 1 - smoother01((u - uH) / Math.max(1e-4, uT - uH));
  off -= back * env;
  return off;
}

// Walking vault. Height is in world units and is applied after the damaged-knee fit.
// It peaks late in transfer, as the pelvis comes over the planted healthy foot,
// then lowers continuously through drag and settle.
function walkingVault(p, D, C) {
  const A = ANIM.shared;
  const transferRise = Math.max(0, A.limpTransferRise ?? 0.12);
  const arc = Math.max(0, A.limpTransferArc ?? 0.12);
  const peak = transferRise + arc;
  const t = p / C * D.total;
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

function freshWalk() {
  const pins = [0, 1].map(i => {
    const p = new THREE.Vector3();
    rt.mech.legs[i].ankle.getWorldPosition(p);
    return p;
  });
  return {
    dist: 0,
    prevGait: rt.gaitDist || 0,
    pin: pins,
    prevRoot: rt.mech.root.position.clone(),
    from: [null, null],
    swing: false,
    dragFrom: null,
    dragging: false,
    fxT: 0,
    stop: null,
  };
}

export function updateLimpV2(dt, controlled) {
  const damaged = damagedLegIndex();
  const stance = ensureStance(dt, damaged);
  const amount = smooth(clamp01(stance.amount));
  const side = stance.side || 1;

  const lab = rt.anims.length === 0 && rt.walkWeight > 0.5;
  const stepping = damaged >= 0 && !controlled && !rt.slipPhase && (rt.anims.some(a => a.type === 'step') || lab);

  let gait = null;
  if (stepping) {
    if (!rt.limpWalk || rt.limpWalk.stop) rt.limpWalk = freshWalk();
    const W = rt.limpWalk;
    const g = rt.gaitDist || 0;
    const dd = g - W.prevGait;
    if (dd > 0 && dd < 2) W.dist += dd;
    W.prevGait = g;
    // Treadmill keeps the root in place. Slide the planted feet back by the gait advance
    // that the root did not travel, so the lab walk stays under the body.
    const root = rt.mech.root.position;
    if (!W.prevRoot) W.prevRoot = root.clone();
    const moved = Math.hypot(root.x - W.prevRoot.x, root.z - W.prevRoot.z);
    W.prevRoot.copy(root);
    if (dd > 0 && dd < 2) {
      const slip = Math.max(0, dd - moved);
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
    rt.limpWalk.stop = {
      t: 0,
      from,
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
    if (st.t >= 0.4) {
      rt.limpIdleFeet = feet.map(f => f.clone());
      rt.limpWalk = null;
    }
    gait = {
      feet, drag: false, phase: 'stop', extraDrop: 0,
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

  if (!gait && controlled && rt.shuffleActive && damaged >= 0 && rt.limpTurnPhase) {
    const A = ANIM.shared;
    const ph = rt.limpTurnPhase;
    const u = clamp01(rt.limpTurnU || 0);
    const b = rt.limpTurnBounds || [0.14, 0.35, 0.54, 0.82];
    const unloadRoll = (A.limpUnloadRollDeg ?? 5) * DEG;
    const transferShift = (A.limpTransferShift ?? 0.22) * MECH_SCALE;
    const transferRise = (A.limpTransferRise ?? 0.08) * MECH_SCALE;
    gait = { feet: null, drag: ph === 'drag', phase: ph, extraRoll: 0, shiftToHealthy: 0, rise: 0, kneeEase: 0 };
    if (u < b[0]) {
      gait.extraRoll = -side * unloadRoll * smooth(u / Math.max(1e-4, b[0]));
    } else if (u < b[1]) {
      gait.extraRoll = -side * unloadRoll;
    } else if (u < b[2]) {
      const q = smooth((u - b[1]) / Math.max(1e-4, b[2] - b[1]));
      gait.extraRoll = -side * unloadRoll * (1 - q);
      gait.shiftToHealthy = transferShift * q;
      gait.rise = transferRise * q;
      gait.kneeEase = q;
    } else if (u < b[3]) {
      gait.shiftToHealthy = transferShift;
      gait.rise = transferRise;
      gait.kneeEase = 1;
    } else {
      const q = smooth((u - b[3]) / Math.max(1e-4, 1 - b[3]));
      gait.shiftToHealthy = transferShift * (1 - q);
      gait.rise = transferRise * (1 - q);
      gait.kneeEase = 1 - q;
    }
  }

  if (!gait && damaged >= 0 && rt.limpIdleFeet && !controlled) {
    gait = { feet: rt.limpIdleFeet.map(f => f.clone()), drag: false, phase: 'stance', extraRoll: 0, shiftToHealthy: 0, rise: 0, kneeEase: 0 };
  }
  if (damaged < 0) rt.limpIdleFeet = null;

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
  const D = durations();
  const C = cycleDistance();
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
      const q = u * u * u * (u * (u * 6 - 15) + 10);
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
  let stepFx = null;
  let spark = 0;
  let dust = false;
  const healthySwing = phase === 'healthy';
  const drag = phase === 'drag';

  if (healthySwing && !W.swing) {
    W.swing = true;
    W.from[healthy] = W.pin[healthy].clone();
  }
  if (!healthySwing && W.swing) {
    W.swing = false;
    if (W.land) {
      W.pin[healthy] = W.land.clone();
      stepFx = { leg: healthy, event: 'step', scale: 1.2 };
    }
  }
  if (healthySwing) {
    const q = clamp01((p - tU) / Math.max(1e-4, tH - tU));
    const sq = q * q * q * (q * (q * 6 - 15) + 10);
    const from = W.from[healthy];
    const to = from.clone().addScaledVector(axis, cycleDistance());
    groundFoot(to, healthy);
    W.land = to;
    const pos = from.clone().lerp(to, sq);
    const arc = Math.sin(Math.PI * q);
    pos.y = from.y + (to.y - from.y) * sq + (A.limpHealthyLift ?? 0.22) * MECH_SCALE * arc * arc;
    feet[healthy] = pos;
  } else {
    feet[healthy] = W.pin[healthy].clone();
  }

  if (drag && !W.dragging) {
    W.dragging = true;
    W.dragFrom = W.pin[damaged].clone();
  }
  if (!drag && W.dragging) {
    W.dragging = false;
    if (W.dragTo) W.pin[damaged] = W.dragTo.clone();
  }
  if (drag) {
    const q0 = clamp01((p - tT) / Math.max(1e-4, tD - tT));
    const q = q0 * q0 * q0 * (q0 * (q0 * 6 - 15) + 10);
    const from = W.dragFrom;
    const healthyPos = W.pin[healthy];
    // Side by side: same forward coordinate as the healthy foot, own lateral offset.
    const rel = healthyPos.clone().sub(from);
    const along = rel.dot(axis);
    const to = from.clone().addScaledVector(axis, along);
    groundFoot(to, damaged);
    W.dragTo = to;
    const pos = from.clone().lerp(to, q);
    groundFoot(pos, damaged);
    feet[damaged] = pos;
    W.fxT += dt;
    if (W.fxT > 0.1) { W.fxT = 0; spark = 2; dust = true; }
  } else {
    feet[damaged] = W.pin[damaged].clone();
    groundFoot(feet[damaged], damaged);
  }

  // Forward progress of the pelvis is slower than the root while the healthy leg
  // reaches out, then surges over the planted foot during transfer.
  const forward = forwardOffset(p / C, D, C);
  let pitch = 0;
  const pitchDeg = A.limpTransferPitchDeg ?? 4;
  if (phase === 'transfer') {
    const q = clamp01((p - tH) / Math.max(1e-4, tT - tH));
    const sq = q * q * q * (q * (q * 6 - 15) + 10);
    pitch = pitchDeg * DEG * Math.sin(Math.PI * sq);
  } else if (phase === 'drag') {
    const q = clamp01((p - tT) / Math.max(1e-4, tD - tT));
    pitch = pitchDeg * DEG * (1 - q * q * q * (q * (q * 6 - 15) + 10)) * 0.35;
  }

  const vault = walkingVault(p, D, C);
  rise = vault.value;
  W.body = { extraRoll, shiftToHealthy, rise, kneeEase, forward, pitch, vault };
  return { feet, drag, phase, extraRoll, extraDrop, shiftToHealthy, rise, kneeEase, stepFx, spark, dust, forward, pitch, axis, vault };
}

// Bend the damaged knee toward its limit while the damaged stance is active.
// The foot stays where IK placed it only if the bend is modest; we blend knee rotation
// and re-solve is not done, so the limit is applied as extra knee flexion scaled by stance.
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
  // knee.rotation.x is 0 in the modeled rest bend. Negative/positive flexion depends on rig.
  // Increase the backward bend by rotating the knee, then keep the foot by leaving IK result
  // mostly intact: small added flexion.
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
