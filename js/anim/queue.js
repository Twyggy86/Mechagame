import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, MODES, TURN_BP, mechTempo, mechTime } from '../data/rules.js';
import { turnSteps } from '../core/state.js';
import { damagedLegIndex, finishLimpTurn, limpTravelSpeed, planLimpTurn, stepPathSample } from './limp.js';
import { addHeat } from '../rules/heat.js';
import { DIR_NAMES, dirAngle, hexDist, hexToWorld, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, facingLocked, remaining } from '../core/state.js';
import { topY } from '../core/world.js';
import { onArrive } from '../rules/falls.js';
import { planShuffle, releaseFeet, smooth, updateShuffle } from './feet.js';
import { spawnLandPuff, spawnSurfaceFx } from './smoke.js';
import { hexAt, surfaceAt } from '../fx/surface.js';

// Per-foot surface effect. Each foot uses the hex under that foot.
// Two feet on the same surface split one burst so the total stays close to the old single burst.
function spawnFootSurfaceFx(event, feet, groundY) {
  const pts = (feet && feet.length) ? feet : [];
  if (!pts.length) return;
  const items = pts.map(p => ({ p, surface: surfaceAt(p.x, p.z), hex: hexAt(p.x, p.z) }));
  const same = items.every(it => it.surface === items[0].surface);
  const scale = same && items.length > 1 ? 1 / items.length : 1;
  for (const it of items) {
    spawnSurfaceFx(event, { x: it.p.x, y: groundY, z: it.p.z }, it.surface, scale);
  }
}

import { startSlip, updateSlip } from './slip/index.js';
import { finishStandup, updateStandaloneFall, updateStandup } from './slip/fall.js';
import { requestTransition } from './transition.js';


export function queueTurn(to, dir, manual) {
  rt.anims.push({ type: 'turn', to, t: 0, dir, manual: !!manual });
}

export function applyPendingEndFacing() {
  const want = rt.pendingEndFacing;
  rt.pendingEndFacing = null;
  if (want == null || want === S.facing || S.fallen || S.shutdown) return;
  const steps = turnSteps(S.facing, want);
  const cost = steps * TURN_BP;
  if (cost > remaining()) return;
  S.spent += cost;
  addHeat(cost * MODES[S.lockedMode || 'walk'].heat);
  if (S.heat >= 100) { S.shutdown = true; S.shutNext = true; S.manualShut = false; }
  S.facing = want;
  // This turn is appended after the move settled; finishing it must return control.
  rt.anims.push({ type: 'turn', to: dirAngle(want), t: 0, dir: want, manual: false, finalTurn: true });
}

function unlockAfterTurn(a) {
  if (a.manual || (a.finalTurn && rt.anims.length === 0)) {
    S.busy = false;
    rt.refreshOverlays();
  }
}

export function finishMove() {
  const ctx = rt.moveCtx; rt.moveCtx = null;
  S.busy = false;
  rt.arrived = true;
  if (S.shutdown) { rt.arrived = false; }
  else if (S.fallen) { rt.arrived = false; }
  else if (ctx && ctx.stopped === 'slip') { /* log already set */ }
  else if (facingLocked()) S.log = 'Běh dokončen. Natočení nohou je zamčené podle posledního kroku (' + DIR_NAMES[S.facing] + '), trup lze otočit o ±60°. Režim je zamčen do konce tahu.';
  else S.log = 'Přesun dokončen. Šipkami zvol natočení, nebo pokračuj, dokud zbývají BP. Režim je zamčen do konce tahu.';
  rt.refreshOverlays();
}

// The jump now includes the ground hold and the lift-off ramp, so its stuck-animation
// watchdog scales with those tuned values (8 s stays the limit for everything else).
function jumpWatchdog() {
  const J = ANIM.shared.jump || {};
  const land = Math.max(0, J.landCrouchSec ?? 0.14) + Math.max(0, J.landRecoverSec ?? 0.75) + Math.max(0, J.landArmLagSec ?? 0.18) + Math.max(0, J.landArmDropSec ?? 0.35) + Math.max(0, J.landArmRecoverSec ?? 1.0) + Math.max(0, J.landFootStaggerSec ?? 0.08) + 1.5;
  return 8 + Math.max(0, J.groundHoldSec || 0) + Math.max(0, J.liftAccelSec || 0) + land;
}

const clamp01 = v => Math.min(1, Math.max(0, v));
const jumpRamp = x => x * x * x - 0.5 * x * x * x * x;

function jumpProgress(s, T, Ta) {
  if (s <= 0) return 0;
  let u;
  if (Ta > 1e-4 && 0.5 * Ta / T >= 1) {
    // Tuned so long that full speed is never reached before the target: finish inside the ramp.
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if ((Ta / T) * jumpRamp(m) < 1) lo = m; else hi = m; }
    const x = Math.min(1, s / Ta);
    u = s >= hi * Ta ? 1 : (Ta / T) * jumpRamp(x);
  } else if (Ta <= 1e-4 || s >= Ta) {
    u = (s - 0.5 * Ta) / T;
  } else {
    u = (Ta / T) * jumpRamp(s / Ta);
  }
  return clamp01(u);
}

function jumpFlightTotal(T, Ta) {
  if (Ta > 1e-4 && 0.5 * Ta / T >= 1) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if ((Ta / T) * jumpRamp(m) < 1) lo = m; else hi = m; }
    return hi * Ta;
  }
  return T + 0.5 * Ta;
}

// Horizontal progress lags behind the vertical arc at lift-off, then smoothly rejoins it.
// Position and velocity are continuous at both ends of the transition.
function jumpHorizontal(u, T, Ta, J) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const bias = clamp01(J.liftVerticalBias ?? 0.6);
  if (bias <= 0) return u;
  const total = jumpFlightTotal(T, Ta);
  let phase = Math.max(0, J.liftVerticalPhaseSec ?? 1.2);
  let ramp = Math.max(0.01, J.liftHorizontalRampSec ?? 1.5);
  if (phase + ramp > total) {
    const k = total / (phase + ramp);
    phase *= k; ramp *= k;
  }
  const A = jumpProgress(phase, T, Ta);
  const B = phase + ramp >= total ? 1 : jumpProgress(phase + ramp, T, Ta);
  if (u <= A) return (1 - bias) * u;
  if (u >= B || B <= A) return u;
  // Hermite interpolation of the horizontal lag: bias * A at A, zero at B.
  const D = B - A, x = (u - A) / D;
  const lag = bias * A * (2 * x ** 3 - 3 * x ** 2 + 1) + bias * D * (x ** 3 - 2 * x ** 2 + x);
  return clamp01(u - lag);
}

// 1 = full flight pose, 0 = landing pose. Each leg blends into flight separately after release.
function jumpLegBlend(s, T, Ta, J) {
  if (s <= 0) return 0;
  const lower = Math.max(0, J.flightLegLowerSec ?? 0);
  if (lower <= 0) return 1;
  const total = jumpFlightTotal(T, Ta);
  const outDur = Math.min(lower, total);
  const outStart = total - outDur;
  if (s <= outStart) return 1;
  return 1 - smooth(clamp01((s - outStart) / outDur));
}

// Record the feet exactly where the previous frame rendered them.
function captureJumpFeet(m) {
  m.root.updateMatrixWorld(true);
  return m.legs.map(L => ({
    pos: L.ankle.getWorldPosition(new THREE.Vector3()),
    yaw: m.root.rotation.y + L.ankle.rotation.y,
    pitch: L.ankle.rotation.x + L.hip.rotation.x + L.knee.rotation.x,
    releasedAt: null,
    releaseReason: null,
    releaseRot: null,
  }));
}


// ---------- Jump landing ----------

function jumpDeriv(fn, s) {
  const e = 0.01;
  const a = Math.max(0, s - e), b = s + e;
  return (fn(b) - fn(a)) / Math.max(1e-6, b - a);
}

// Horizontal progress with optional brake before touchdown.
// Brake window [s0, F]: Hermite from the unbraked curve (position + velocity matched) to h = 1
// with end speed reduced to landMaxAbsorbSpeed. Continuous position and velocity.
function jumpHorizontalBrake(s, T, Ta, J, plan) {
  const base = ss => jumpHorizontal(jumpProgress(ss, T, Ta), T, Ta, J);
  if (!plan || !plan.brake || s <= plan.brakeS0) return base(s);
  const F = plan.F;
  if (s >= F) return 1;
  const W = F - plan.brakeS0;
  const x = (s - plan.brakeS0) / W;
  const p0 = base(plan.brakeS0);
  const v0 = jumpDeriv(base, plan.brakeS0) * W;
  const v1 = plan.endSlope * W;
  const x2 = x * x, x3 = x2 * x;
  const h = (2 * x3 - 3 * x2 + 1) * p0 + (x3 - 2 * x2 + x) * v0 + (-2 * x3 + 3 * x2) * 1 + (x3 - x2) * v1;
  return clamp01(Math.max(p0, h));
}

function planJumpLanding(a, pa, pb, T, Ta, J, m) {
  const F = jumpFlightTotal(T, Ta);
  const dist = Math.hypot(pb.x - pa.x, pb.z - pa.z);
  const dir = new THREE.Vector3(pb.x - pa.x, 0, pb.z - pa.z);
  if (dir.lengthSq() > 1e-8) dir.normalize(); else dir.set(0, 0, 1);
  const base = ss => jumpHorizontal(jumpProgress(ss, T, Ta), T, Ta, J);
  const brakeSec = Math.max(0.05, J.landBrakeSec ?? 0.6);
  const brakeS0 = Math.max(0, F - brakeSec);
  // Speed just before the brake window.
  const speedBefore = dist * jumpDeriv(base, Math.max(0, brakeS0 - 0.02));
  const endSpeedRaw = dist * jumpDeriv(base, F - 0.005);
  const threshold = J.landBrakeSpeedThreshold ?? 2.0;
  const maxAbsorb = Math.max(0, J.landMaxAbsorbSpeed ?? 1.3);
  const brake = speedBefore > threshold && endSpeedRaw > maxAbsorb;
  const residual = brake ? maxAbsorb : endSpeedRaw;
  const lead = Math.min((J.landMaxLead ?? 0.6) * MECH_SCALE, Math.max(0, (J.landLeadPerSpeed ?? 0.22) * residual));
  const yaw = m.root.rotation.y;
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  const feet = m.legs.map(L => {
    const lx = L.hip.position.x * MECH_SCALE, lz = L.A[1] * MECH_SCALE;
    const x = pb.x + lx * c + lz * sn, z = pb.z - lx * sn + lz * c;
    return { pos: new THREE.Vector3(x, topY(a.b) + L.ankleH * MECH_SCALE, z), yaw };
  });
  // Leading foot (further along the flight direction) touches first.
  const proj = feet.map(f => (f.pos.x - pb.x) * dir.x + (f.pos.z - pb.z) * dir.z);
  const first = proj[0] > proj[1] + 1e-4 ? 0 : proj[1] > proj[0] + 1e-4 ? 1 : (m.legs[0].side > 0 ? 0 : 1);
  const stagger = Math.max(0, J.landFootStaggerSec ?? 0.08);
  const contact = [F, F];
  contact[first] = F - stagger;
  contact[1 - first] = F;
  const apex = (2.4 + hexDist(a.a, a.b) * 0.7) * MECH_SCALE;
  return {
    F, dist, dir, brake, speedBefore, endSpeedRaw, residual, lead, feet, first, contact,
    brakeS0, endSlope: dist > 1e-6 ? residual / dist : 0,
    apex, height: apex,
    crouchSec: Math.max(0.02, J.landCrouchSec ?? 0.14),
    recoverSec: Math.max(0.05, J.landRecoverSec ?? 0.75),
    absorbDur: residual > 1e-3 && lead > 1e-4 ? 2 * lead / residual : 0,
    contactDone: [false, false], dustDone: false, puffDone: false, shakeDone: false,
  };
}

function landRecoveryDur(plan) {
  return Math.max(plan.crouchSec + plan.recoverSec, plan.absorbDur, (ANIM.shared.jump.landArmLagSec ?? 0.18) + (ANIM.shared.jump.landArmDropSec ?? 0.35) + (ANIM.shared.jump.landArmRecoverSec ?? 1.0));
}

// Compression then slow recovery with a small overshoot. Returns pelvis drop (negative = above rest).
function landCrouchAmount(tc, plan, J) {
  if (tc <= 0) return 0;
  const depth = (J.landCrouchDepth ?? 0.32) * MECH_SCALE;
  if (tc < plan.crouchSec) {
    // Smoothstep: zero velocity at the start of compression and at the bottom.
    return depth * smooth(tc / plan.crouchSec);
  }
  const r = (tc - plan.crouchSec) / plan.recoverSec;
  if (r >= 1) return 0;
  const bounce = J.landBounce ?? 0.06;
  // sin^2 keeps the overshoot velocity continuous at the bottom and at the end.
  const b = Math.sin(Math.PI * r);
  return depth * ((1 - smooth(r)) - bounce * b * b);
}

// Downward speed of the root at touchdown (u = 1), used to carry momentum into the crouch.
function jumpImpactSpeed(a, T, Ta) {
  const apex = (2.4 + hexDist(a.a, a.b) * 0.7) * MECH_SCALE;
  const slope = (topY(a.b) - topY(a.a)) - Math.PI * apex; // dy/du at u = 1
  let du;
  if (Ta > 1e-4 && 0.5 * Ta / T >= 1) {
    du = 0; // ends inside the lift ramp, speed already ~0
  } else {
    du = 1 / T;
  }
  return Math.max(0, -slope * du);
}

// Carries the descent speed into the pelvis after the root stops: starts with velocity vDown,
// dips, and returns to 0 with zero velocity.
function landImpactCarry(l, vDown) {
  if (l <= 0 || vDown <= 0) return 0;
  const tau = 0.09;
  // Pelvis crouch is in local units; the root drop is in world units.
  const vLocal = vDown / MECH_SCALE;
  const x = l / tau;
  return vLocal * l * Math.exp(-x * x);
}

// Pelvis travel after contact: starts at residual speed, decelerates to 0 after covering lead.
function landAbsorb(l, plan) {
  const D = plan.absorbDur;
  if (D <= 1e-4 || l <= 0) return l <= 0 ? 0 : plan.lead;
  if (l >= D) return plan.lead;
  const v = plan.residual;
  const acc = -v / D;
  return v * l + 0.5 * acc * l * l;
}

function ensureRetroJets() {
  if (rt.retroJets && rt.retroJets.parent) return rt.retroJets;
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const core = new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const sx of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.95, 7, 1, true), mat);
    cone.rotation.x = Math.PI / 2; // exhaust forward, thrust backward
    cone.position.set(sx * 0.5, 0.25, 1.05);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.55, 6, 1, true), core);
    c2.rotation.x = Math.PI / 2;
    c2.position.set(sx * 0.5, 0.25, 0.9);
    g.add(cone, c2);
  }
  g.visible = false;
  rt.mech.torso.add(g);
  rt.retroJets = g;
  return g;
}

function setRetro(on, strength = 1) {
  const g = ensureRetroJets();
  g.visible = on;
  if (on) g.scale.set(1, 1, (0.7 + Math.random() * 0.5) * strength);
}

export function updateAnim(dt) {
  if (!rt.anims.length) {
    // idle: fallen pose target
    rt.queueAge = 0;
    return;
  }
  const a = rt.anims[0];
  rt.queueAge = (rt.queueAge || 0) + dt;
  if (rt.queueHead !== a) { rt.queueHead = a; rt.queueAge = 0; }
  // Slow limping steps can legitimately take longer than the normal watchdog.
  let watchdog = a.type === 'jump' ? jumpWatchdog() : 8;
  if (a.type === 'step' && damagedLegIndex() >= 0) {
    const pa = hexToWorld(a.a.q, a.a.r), pb = hexToWorld(a.b.q, a.b.r);
    const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    const direction = a.hold ? Math.max(0.01, Math.min(ANIM.shared.backSpeed, ANIM.shared.strafeSpeed)) : 1;
    const speed = limpTravelSpeed() * (mechTempo() / 0.375) * (ANIM.shared.walkSpeed / 3.3) * direction;
    if (speed > 0 && Number.isFinite(speed)) watchdog = Math.max(watchdog, len / speed * 2 + 2);
  }
  if (a.type === 'turn' && damagedLegIndex() >= 0) {
    watchdog = Math.max(watchdog, (a.dur || 16) + 3);
  }
  if (rt.queueAge > watchdog) {
    rt.anims.length = 0;
    rt.jumpBrace = 0;
    rt.jumpLegBlend = 0;
    rt.jumpLegsAirborne = false;
    rt.jumpLandCrouch = 0; rt.jumpLandPhase = null; rt.jumpLand = null;
    if (rt.retroJets) rt.retroJets.visible = false;
    rt.slipPhase = null;
    S.busy = false;
    rt.queueAge = 0;
    rt.refreshOverlays();
    return;
  }
  if (a.type === 'turn') {
    const limpingTurn = damagedLegIndex() >= 0;
    if (!a.planned) {
      if (limpingTurn) planLimpTurn(a);
      else planShuffle(a);
    }
    if (a.dir !== undefined) S.facing = a.dir;
    rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
    if (a.n === 0) {
      rt.mech.root.rotation.y = a.toN;
      if (a.limpTurn) finishLimpTurn(a);
      releaseFeet(); rt.anims.shift();
      unlockAfterTurn(a);
      return;
    }
    a.t += dt;
    const u = Math.min(1, a.t / a.dur);
    if (a.limpTurn) {
      rt.shuffleActive = false;
      releaseFeet();
      if (u >= 1) {
        rt.mech.root.rotation.y = a.toN;
        finishLimpTurn(a);
        rt.anims.shift();
        unlockAfterTurn(a);
      }
    } else {
      updateShuffle(a, u);
      rt.shuffleActive = true;
      const moving = a.steps?.find(st => u >= st.t0 && u < st.t1);
      if (moving) rt.lastMovedFoot = moving.leg;
      if (u >= 1) {
        rt.mech.root.rotation.y = a.toN;
        releaseFeet(); rt.shuffleActive = false;
        rt.anims.shift();
        unlockAfterTurn(a);
      }
    }
  } else if (a.type === 'step') {
    const pa = hexToWorld(a.a.q, a.a.r), pb = hexToWorld(a.b.q, a.b.r);
    const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    let speed = (a.run ? ANIM.shared.runSpeed : ANIM.shared.walkSpeed) * mechTempo();
    if (damagedLegIndex() >= 0) {
      speed = limpTravelSpeed() * (mechTempo() / 0.375) * (ANIM.shared.walkSpeed / 3.3);
    }
    if (a.hold) {
      const back = ((a.dir - S.facing + 6) % 6) === 3;
      speed *= back ? ANIM.shared.backSpeed : ANIM.shared.strafeSpeed;
    }
    if (a.t === 0) {
      a.yaw = a.hold ? dirAngle(S.facing) : dirAngle(a.dir);
      if (a.reverse) {
        // Reverse arc: start from the current body heading and end facing opposite the travel.
        a.revFromYaw = rt.mech.root.rotation.y;
        const prevStep0 = rt.lastStep;
        a.revStart = !(prevStep0 && prevStep0.reverse && prevStep0.b === a.a);
      }
      a.axis = new THREE.Vector3(pb.x - pa.x, 0, pb.z - pa.z).normalize();
      const prev = rt.lastStep;
      a.prevDir = prev ? prev.dir : null;
      a.prevCenter = prev ? hexToWorld(prev.a.q, prev.a.r) : null;
      rt.lastStep = a;
    }
    a.t += dt * speed / len;
    const u = Math.min(1, a.t);
    const next = rt.anims.find((an, i) => i > 0 && an.type === 'step');
    const prevStep = a.prevDir;
    const sample = stepPathSample(a, u, next, prevStep, a.prevCenter);
    const { x, z, yaw, arcS } = sample;
    rt.arcActive = sample.arcActive;
    rt.arcSide = sample.arcSide;
    const e = smooth(u);
    const y = topY(a.a) + (topY(a.b) - topY(a.a)) * e;
    const prev = rt.mech.root.position.clone();
    rt.mech.root.position.set(x, y, z);
    rt.gaitDist += Math.hypot(x - prev.x, z - prev.z);
    if (dt > 1e-4) rt.rootVel.set((x - prev.x) / dt, 0, (z - prev.z) / dt);
    if (a.reverse) {
      // sample.yaw already faces opposite the (possibly arcing) travel direction.
      let ry = yaw;
      if (a.revStart && a.revFromYaw != null) {
        // Blend the initial heading offset out over the first reverse step (smoothstep: no velocity jump).
        const off = shortAngle(a.revFromYaw - (dirAngle(a.dir) + Math.PI));
        ry += off * (1 - smooth(u));
      }
      rt.mech.root.rotation.y = ry;
      if (u >= 1) S.facing = (a.dir + 3) % 6;
    } else if (!a.hold) {
      rt.mech.root.rotation.y = yaw;
      S.facing = a.dir;
    } else rt.mech.root.rotation.y = a.yaw;
    if (!a.hold && rt.arcActive) rt.gaitAxis.set(Math.sin(yaw), 0, Math.cos(yaw));
    else rt.gaitAxis.copy(a.axis);
    rt.gaitRun = !!a.run;
    rt.gaitBack = !!a.hold;
    rt.gaitStrafe = !!a.hold && !a.reverse && ((a.dir - S.facing + 6) % 6) !== 3;
    const bob = ANIM[rt.mech.kind];
    // Lean into the curve: peak at mid-arc, zero on the straight approach and exit.
    const curve = rt.arcActive ? Math.sin(Math.PI * Math.min(1, Math.max(0, arcS))) : 0;
    const amp = a.run ? bob.leanRun : a.hold ? bob.leanBack : bob.leanWalk;
    const wantLean = -amp * (rt.arcSide || 0) * curve;
    rt.turnLean += (wantLean - rt.turnLean) * Math.min(1, dt * bob.leanRate);
    rt.walkWeight = Math.min(1, rt.walkWeight + dt * 5);
    if (u >= 1) { a.done = true; rt.anims.shift(); }
    else if (a.t === 0) { /* yaw set above */ }
  } else if (a.type === 'arrive') {
    rt.anims.shift();
    onArrive(a);
  } else if (a.type === 'jump') {
    const pa = hexToWorld(a.a.q, a.a.r), pb = hexToWorld(a.b.q, a.b.r);
    const J = ANIM.shared.jump;
    const T = mechTime(a.dur);            // normal flight duration (seconds)
    const hold = Math.max(0, J.groundHoldSec || 0);
    const Ta = Math.max(0, J.liftAccelSec || 0);
    if (!a.ignited) {
      a.ignited = true;
      a.e = 0;
      spawnFootSurfaceFx('ignite', rt.mech.legs.map(L => L.ankle.getWorldPosition(new THREE.Vector3())), topY(a.a));
      a.feet = captureJumpFeet(rt.mech);
    }
    a.e += dt;
    if (rt.landShakeAmp) rt.landShakeT = (rt.landShakeT || 0) + dt;
    if (!a.land && a.e - hold > 0.5 * jumpFlightTotal(T, Ta)) {
      // Start of descent: plan the landing stance, brake and lead.
      a.land = planJumpLanding(a, pa, pb, T, Ta, J, rt.mech);
      a.land.impactVy = jumpImpactSpeed(a, T, Ta);
      rt.jumpLand = a.land;
    }
    const plan = a.land;
    const sFlight = a.e - hold;
    const F = plan ? plan.F : jumpFlightTotal(T, Ta);

    if (plan && sFlight >= F) {
      // ----- after touchdown: absorb, compress, recover -----
      const l = sFlight - F;
      const total = landRecoveryDur(plan);
      const fwd = landAbsorb(l, plan);
      rt.mech.root.position.set(pb.x - plan.dir.x * (plan.lead - fwd), topY(a.b), pb.z - plan.dir.z * (plan.lead - fwd));
      const tc = l + (F - plan.contact[plan.first]);
      rt.jumpLandCrouch = landCrouchAmount(tc, plan, J) + landImpactCarry(l, plan.impactVy || 0);
      rt.jumpLandT = l;
      rt.jumpLandPhase = 'recover';
      rt.jumpLift = 0;
      rt.jumpBrace = 0;
      plan.contactDone = [true, true];
      if (!plan.dustDone) {
        plan.dustDone = true;
        spawnFootSurfaceFx('land', (plan.feet || []).map(f => f.pos), topY(a.b));
        for (const L of rt.mech.legs) spawnLandPuff(L.knee.getWorldPosition(new THREE.Vector3()), 2);
      }
      if (!plan.puffDone && l > 0.02) {
        plan.puffDone = true;
        const back = rt.mech.pelvis.getWorldPosition(new THREE.Vector3());
        spawnLandPuff(back, 3, 0xb8bec2);
      }
      if (!plan.shakeDone) {
        plan.shakeDone = true;
        const cs = J.landCameraShake || {};
        const hf = THREE.MathUtils.clamp(plan.height / (3.2 * MECH_SCALE), 0.5, 1.6);
        rt.landShakeAmp = (cs.amp ?? 0.07) * hf * MECH_SCALE;
        rt.landShakeT = 0;
        rt.landShakeDur = Math.max(0.02, cs.sec ?? 0.3);
      }
      rt.thrusters.visible = false;
      setRetro(false);
      const g0 = rt.thrusters.getObjectByName('tglow'); if (g0) g0.intensity = 0;
      if (l >= total) {
        rt.mech.root.position.set(pb.x, topY(a.b), pb.z);
        rt.anims.shift();
        rt.jumpLift = 0; rt.jumpBrace = 0; rt.jumpLegBlend = 0; rt.jumpLegsAirborne = false;
        rt.jumpLandCrouch = 0; rt.jumpLandPhase = null; rt.jumpLand = null;
        const dir = plan.dir.clone();
        if (dir.lengthSq() > 1e-6) {
          rt.rootVel.copy(dir).multiplyScalar(ANIM.shared.runSpeed * mechTempo());
          rt.gaitAxis.copy(dir);
          let best = 0, bestDot = -Infinity;
          for (let i = 0; i < 2; i++) {
            const p = new THREE.Vector3();
            rt.mech.legs[i].ankle.getWorldPosition(p);
            const d = (p.x - rt.mech.root.position.x) * dir.x + (p.z - rt.mech.root.position.z) * dir.z;
            if (d > bestDot) { bestDot = d; best = i; }
          }
          rt.landLeg = best;
          rt.lastMovedFoot = best;
        }
      }
    } else {
    // Flight progress u in [0,1]. After the ground hold the progress speed eases in
    // (smoothstep) from 0 to the normal speed 1/T over Ta seconds, then stays at 1/T.
    let u = 0, brace = 0;
    if (a.e < hold) {
      u = 0;
      brace = smooth(Math.min(1, a.e / 0.25)) * (1 - smooth(Math.max(0, (a.e - (hold - 0.2)) / 0.2)));
    } else {
      u = jumpProgress(a.e - hold, T, Ta);
    }
    const h = jumpHorizontalBrake(sFlight, T, Ta, J, plan);
    // Before touchdown the horizontal path ends behind the target by the lead distance.
    const lead = plan ? plan.lead : 0;
    const cx = pb.x - (plan ? plan.dir.x * lead : 0), cz = pb.z - (plan ? plan.dir.z * lead : 0);
    const x = pa.x + (cx - pa.x) * h, z = pa.z + (cz - pa.z) * h;
    const apex = (2.4 + hexDist(a.a, a.b) * 0.7) * MECH_SCALE;
    const y = topY(a.a) + (topY(a.b) - topY(a.a)) * u + Math.sin(Math.PI * u) * apex;
    rt.mech.root.position.set(x, y, z);
    rt.jumpLift = Math.sin(Math.PI * u);
    rt.jumpBrace = brace;
    rt.jumpLegBlend = jumpLegBlend(a.e - hold, T, Ta, J);
    rt.jumpLegsAirborne = a.e > hold;
    rt.jumpLandPhase = plan ? 'descent' : null;
    if (plan) {
      const tc = sFlight - plan.contact[plan.first];
      rt.jumpLandCrouch = landCrouchAmount(tc, plan, J);
    } else rt.jumpLandCrouch = 0;
    if (plan) {
      for (let i = 0; i < 2; i++) if (sFlight >= plan.contact[i]) plan.contactDone[i] = true;
      rt.jumpLandT = sFlight - F;
    }
    rt.thrusters.visible = true;
    const fl = 0.8 + Math.random() * 0.4;
    const burn = a.e < hold ? 0.55 + 0.35 * brace : 0.6 + rt.jumpLift;
    rt.thrusters.scale.set(1, fl * burn, 1);
    const g = rt.thrusters.getObjectByName('tglow'); if (g) g.intensity = 12 * (0.5 + Math.max(rt.jumpLift, 0.5 * brace));
    // Retro jets: brake thrust for fast jumps, otherwise a short flare just before contact.
    let retro = false, strength = 1;
    if (plan) {
      const toContact = F - sFlight;
      if (plan.brake && sFlight >= plan.brakeS0) { retro = true; strength = 1.2; }
      else if (!plan.brake && (J.landRetroBurstSec ?? 0) > 0 && toContact <= J.landRetroBurstSec && toContact > -0.01) retro = true;
    }
    setRetro(retro, strength);
    rt.walkWeight = Math.max(0, rt.walkWeight - dt * 6);
    }
  } else if (a.type === 'slip') {
    if (!a.armed) {
      // Trigger at the landing footfall (never mid-swing/mid-air).
      a.waitFootfall = !a.fromJump && a.gait !== 'stand' && a.gait !== 'turn' && rt.walkWeight > 0.15 && !rt.footfallJustFired;
      requestTransition('slip', a.waitFootfall ? 'footfall' : 'now');
      a.armed = true;
      a.wait = 0;
    }
    a.wait = (a.wait || 0) + dt;
    if (a.waitFootfall && !a.started) {
      // Let the swinging leg finish its downward swing to plant on the risky hex.
      const spd = Math.max(0.5, rt.rootVel.length() || ANIM.shared.walkSpeed * mechTempo());
      rt.gaitDist += spd * dt;
    }
    const ready = !a.waitFootfall || rt.footfallJustFired || rt.clipId === 'slip' || !rt.clipId || a.wait >= 0.35;
    if (ready) {
      if (a.wait >= 0.35) rt.clipId = 'slip';
      if (!a.started) {
        if (rt.footfallJustFired && (rt.landLeg === 0 || rt.landLeg === 1)) a.slipFoot = rt.landLeg;
        startSlip(a);
        a.started = true;
      }
      if (updateSlip(dt)) {
        rt.anims.shift();
        const gaitLeft = rt.anims.some(an => an.type === 'step');
        requestTransition(gaitLeft ? (rt.gaitRun ? 'run' : 'walk') : 'idle', gaitLeft ? 'footfall' : 'now');
      }
    }
  } else if (a.type === 'fall') {
    if (updateStandaloneFall(a, dt)) rt.anims.shift();
  } else if (a.type === 'standup') {
    if (updateStandup(a, dt)) {
      rt.anims.shift();
      finishStandup();
    }
  } else if (a.type === 'settle') {
    a.t += dt;
    rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
    if (a.t >= mechTime(a.dur)) {
      rt.anims.shift(); rt.walkWeight = 0; finishMove();
      applyPendingEndFacing();
      if (rt.anims.length) S.busy = true;
    }
  }
}
