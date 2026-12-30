import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, MODES, TURN_BP, mechTempo, mechTime } from '../data/rules.js';
import { turnSteps } from '../core/state.js';
import { addHeat } from '../rules/heat.js';
import { DIR_NAMES, dirAngle, hexDist, hexToWorld, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, facingLocked } from '../core/state.js';
import { groundAt, topY } from '../core/world.js';
import { onArrive } from '../rules/falls.js';
import { planShuffle, releaseFeet, smooth, updateShuffle } from './feet.js';
import { planMove, sampleCurve } from './steps/planner.js';
import { startSlip, updateSlip } from './slip/index.js';
import { finishStandup, updateStandaloneFall, updateStandup } from './slip/fall.js';
import { requestTransition } from './transition.js';


function easeIn(u) { return u * u; }
function easeOut(u) { return 1 - (1 - u) * (1 - u); }

function updateGait(a, dt) {
  const plan = a.plan;
  if (!a.started) {
    a.started = true;
    a.t = 0;
    a.next = 0;
    a.feet = [0, 1].map(i => {
      const p = new THREE.Vector3();
      rt.mech.legs[i].ankle.getWorldPosition(p);
      return p;
    });
    a.body0 = {
      x: (a.feet[0].x + a.feet[1].x) * 0.5,
      y: rt.mech.root.position.y,
      z: (a.feet[0].z + a.feet[1].z) * 0.5,
    };
    rt.footCtl = a.feet.map(p => ({ pos: p.clone(), yaw: rt.mech.root.rotation.y, pitch: 0 }));
    rt.gaitPlanActive = true;
    rt.stepPlan = plan;
    requestTransition(plan.mode === 'run' ? 'run' : 'walk', 'now');
  }
  a.t += dt;
  const steps = plan.steps;
  const startDur = plan.startDur || 0;
  const closeAt = Math.max(startDur, plan.duration - (plan.closeDur || ANIM.shared.steps.closeDur));
  const prevRoot = rt.mech.root.position.clone();

  // Start: feet stay planted, weight shifts over the stance foot, then the first half step eases in.
  if (a.t < startDur) {
    const u = smooth(a.t / Math.max(1e-4, startDur));
    const stance = steps[0] ? 1 - steps[0].foot : 0;
    const side = stance === 1 ? 1 : -1;
    rt.gaitShift = side * ANIM.shared.steps.weightShift * u;
    rt.gaitDip = ANIM.shared.steps.weightDip * u;
    for (let i = 0; i < 2; i++) {
      rt.footCtl[i].pos.copy(a.feet[i]);
      rt.footCtl[i].yaw = rt.mech.root.rotation.y;
      rt.footCtl[i].pitch = 0;
    }
    rt.mech.root.position.set(a.body0.x, a.body0.y, a.body0.z);
    rt.walkWeight = Math.min(1, rt.walkWeight + dt * 3);
    return;
  }

  rt.gaitShift = 0;
  rt.gaitDip = 0;
  const yawHold = plan.hold ? a.yaw : null;

  if (a.t < closeAt && steps.length) {
    while (a.next < steps.length && steps[a.next].time <= a.t) {
      const st = steps[a.next];
      rt.landLeg = st.foot;
      rt.lastMovedFoot = st.foot;
      a.feet[st.foot] = new THREE.Vector3(st.x, st.y, st.z);
      a.body0 = st.body || a.body0;
      a.next++;
    }
    const upcoming = steps[Math.min(a.next, steps.length - 1)];
    const prevT = a.next === 0 ? startDur : steps[a.next - 1].time;
    const raw = a.next < steps.length ? Math.min(1, (a.t - prevT) / Math.max(1e-4, upcoming.time - prevT)) : 1;
    const u = upcoming?.start ? easeIn(raw) : smooth(raw);
    const fromBody = a.next === 0 ? a.body0 : (steps[a.next - 1].body || a.body0);
    const toBody = upcoming?.body || fromBody;
    const lead = Math.sin(Math.PI * u) * ANIM.shared.steps.midLead;
    const yaw = yawHold ?? (upcoming?.yaw ?? rt.mech.root.rotation.y);
    const bx = fromBody.x + (toBody.x - fromBody.x) * u + Math.sin(yaw) * lead;
    const bz = fromBody.z + (toBody.z - fromBody.z) * u + Math.cos(yaw) * lead;
    rt.mech.root.position.set(bx, groundAtSafe(bx, bz, fromBody.y), bz);
    rt.mech.root.rotation.y = yaw;
    for (let i = 0; i < 2; i++) {
      const f = rt.footCtl[i];
      if (upcoming && upcoming.foot === i && a.next < steps.length) {
        const from = a.feet[i];
        f.pos.copy(from).lerp(new THREE.Vector3(upcoming.x, upcoming.y, upcoming.z), u);
        if (!upcoming.drag) {
          const lift = Math.sin(Math.PI * u);
          f.pos.y = from.y + (upcoming.y - from.y) * u + ANIM.shared.steps.swingLift * MECH_SCALE * lift * lift;
          f.pitch = -0.12 * Math.sin(Math.PI * u);
        } else {
          f.pos.y = upcoming.y;
          f.pitch = 0;
          rt.limpDrag = true;
        }
        f.yaw = yaw;
      } else {
        f.pos.copy(a.feet[i]);
        f.yaw = yaw;
        f.pitch = 0;
      }
    }
  } else {
    const u = easeOut(Math.min(1, (a.t - closeAt) / Math.max(1e-4, plan.closeDur || ANIM.shared.steps.closeDur)));
    const fromBody = a.body0 || plan.closeBody;
    const toBody = plan.closeBody;
    const yaw = yawHold ?? plan.closing[0].yaw;
    if (a.yawClose == null) a.yawClose = rt.mech.root.rotation.y;
    rt.mech.root.position.set(
      fromBody.x + (toBody.x - fromBody.x) * u,
      fromBody.y + (toBody.y - fromBody.y) * u,
      fromBody.z + (toBody.z - fromBody.z) * u,
    );
    rt.mech.root.rotation.y = a.yawClose + shortAngle(yaw - a.yawClose) * u;
    for (let i = 0; i < 2; i++) {
      const c = plan.closing[i];
      const f = rt.footCtl[i];
      f.pos.copy(a.feet[i]).lerp(new THREE.Vector3(c.x, c.y, c.z), u);
      f.yaw = yaw;
      f.pitch = 0;
    }
  }

  if (dt > 1e-4) rt.rootVel.set((rt.mech.root.position.x - prevRoot.x) / dt, 0, (rt.mech.root.position.z - prevRoot.z) / dt);
  rt.gaitDist += Math.hypot(rt.mech.root.position.x - prevRoot.x, rt.mech.root.position.z - prevRoot.z);
  rt.walkWeight = Math.min(1, rt.walkWeight + dt * 5);
  rt.gaitRun = plan.mode === 'run';
  rt.gaitBack = !!plan.hold;
  rt.gaitStrafe = !!plan.hold;

  const sample = { x: rt.mech.root.position.x, z: rt.mech.root.position.z };
  while (a.arrive < a.entries.length) {
    const en = a.entries[a.arrive];
    const dest = hexToWorld(en.to.q, en.to.r);
    const planted = steps.some(st => !st.drag && st.time <= a.t && st.hex && st.hex.q === en.to.q && st.hex.r === en.to.r);
    const reached = planted || Math.hypot(sample.x - dest.x, sample.z - dest.z) < 0.45;
    if (!reached) break;
    a.arrive++;
    onArrive({ en, mode: a.mode });
    if (!rt.anims.includes(a)) {
      rt.gaitPlanActive = false;
      return;
    }
    if (rt.moveCtx?.stopped) {
      rt.gaitPlanActive = false;
      return;
    }
  }

  if (a.t >= plan.duration) {
    rt.mech.root.position.set(plan.closeBody.x, plan.closeBody.y, plan.closeBody.z);
    rt.mech.root.rotation.y = plan.closing[0].yaw;
    S.facing = plan.endFacing;
    for (let i = 0; i < 2; i++) {
      a.feet[i].set(plan.closing[i].x, plan.closing[i].y, plan.closing[i].z);
      rt.footCtl[i].pos.copy(a.feet[i]);
    }
    rt.restFeet = a.feet.map(p => p.clone());
    rt.gaitPlanActive = false;
    rt.gaitShift = 0;
    rt.gaitDip = 0;
    releaseFeet();
    rt.anims.shift();
  }
}

function groundAtSafe(x, z, fallback) {
  const y = groundAt(x, z);
  return Number.isFinite(y) ? y : fallback;
}

function dirBetweenSafe(en) {
  const pa = hexToWorld(en.from.q, en.from.r), pb = hexToWorld(en.to.q, en.to.r);
  const ang = Math.atan2(pb.x - pa.x, pb.z - pa.z);
  let best = 0, bd = Infinity;
  for (let i = 0; i < 6; i++) {
    const d = Math.abs(shortAngle(dirAngle(i) - ang));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function liveFeet() {
  return [0, 1].map(i => {
    const p = new THREE.Vector3();
    if (rt.footCtl[i]?.pos) p.copy(rt.footCtl[i].pos);
    else rt.mech.legs[i].ankle.getWorldPosition(p);
    return p;
  });
}

export function queueGait(route, mode, hold, endFacing) {
  const plan = planMove(route, { mode, hold, endFacing: endFacing ?? undefined, startFeet: liveFeet() });
  rt.stepPlan = plan;
  rt.anims.push({ type: 'gait', t: 0, plan, entries: route.entries.filter(en => !en.jump), arrive: 0, mode, yaw: rt.mech.root.rotation.y });
}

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
  queueTurn(dirAngle(want), want, false);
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

export function updateAnim(dt) {
  if (!rt.anims.length) {
    // idle: fallen pose target
    rt.queueAge = 0;
    return;
  }
  const a = rt.anims[0];
  rt.queueAge = (rt.queueAge || 0) + dt;
  if (rt.queueHead !== a) { rt.queueHead = a; rt.queueAge = 0; }
  if (rt.queueAge > 8) {
    rt.anims.length = 0;
    rt.slipPhase = null;
    S.busy = false;
    rt.queueAge = 0;
    rt.refreshOverlays();
    return;
  }
  if (a.type === 'turn') {
    if (!a.planned) planShuffle(a);
    if (a.dir !== undefined) S.facing = a.dir;
    rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
    if (a.n === 0) { rt.mech.root.rotation.y = a.toN; releaseFeet(); rt.anims.shift(); if (a.manual) { S.busy = false; rt.refreshOverlays(); } return; }
    a.t += dt;
    const u = Math.min(1, a.t / a.dur);
    updateShuffle(a, u);
    rt.shuffleActive = true;
    const moving = a.steps?.find(st => u >= st.t0 && u < st.t1);
    if (moving) rt.lastMovedFoot = moving.leg;
    if (u >= 1) {
      rt.mech.root.rotation.y = a.toN;
      releaseFeet(); rt.shuffleActive = false;
      rt.anims.shift();
      if (a.manual) { S.busy = false; rt.refreshOverlays(); }
    }
  } else if (a.type === 'step') {
    const pa = hexToWorld(a.a.q, a.a.r), pb = hexToWorld(a.b.q, a.b.r);
    const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    let speed = (a.run ? ANIM.shared.runSpeed : ANIM.shared.walkSpeed) * mechTempo();
    if (a.hold) {
      const back = ((a.dir - S.facing + 6) % 6) === 3;
      speed *= back ? ANIM.shared.backSpeed : ANIM.shared.strafeSpeed;
    }
    if (a.t === 0) {
      a.yaw = a.hold ? dirAngle(S.facing) : dirAngle(a.dir);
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
    let x = pa.x + (pb.x - pa.x) * u, z = pa.z + (pb.z - pa.z) * u;
    let yaw = a.yaw;
    rt.arcActive = false;
    rt.arcSide = 0;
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
    if (next && next.dir !== a.dir && u > 1 - half) {
      const pc = hexToWorld(next.b.q, next.b.r);
      const s = ((u - (1 - half)) / half) * 0.5;
      const p0 = { x: pa.x + (pb.x - pa.x) * (1 - half), z: pa.z + (pb.z - pa.z) * (1 - half) };
      const p2 = { x: pb.x + (pc.x - pb.x) * half, z: pb.z + (pc.z - pb.z) * half };
      const p = bez(p0, { x: pb.x, z: pb.z }, p2, s);
      x = p.x; z = p.z;
      if (!a.hold) yaw = tangent(p0, { x: pb.x, z: pb.z }, p2, s);
      rt.arcActive = true;
      rt.arcSide = shortAngle((next.hold ? a.yaw : dirAngle(next.dir)) - a.yaw) > 0 ? 1 : -1;
    } else if (prevStep != null && prevStep !== a.dir && u < half) {
      const s = 0.5 + (u / half) * 0.5;
      const prevC = a.prevCenter || pa;
      const p0 = { x: prevC.x + (pa.x - prevC.x) * (1 - half), z: prevC.z + (pa.z - prevC.z) * (1 - half) };
      const p2 = { x: pa.x + (pb.x - pa.x) * half, z: pa.z + (pb.z - pa.z) * half };
      const p = bez(p0, { x: pa.x, z: pa.z }, p2, s);
      x = p.x; z = p.z;
      if (!a.hold) yaw = tangent(p0, { x: pa.x, z: pa.z }, p2, s);
      rt.arcActive = true;
      rt.arcSide = shortAngle(a.yaw - dirAngle(prevStep)) > 0 ? 1 : -1;
    }
    const e = smooth(u);
    const y = topY(a.a) + (topY(a.b) - topY(a.a)) * e;
    const prev = rt.mech.root.position.clone();
    rt.mech.root.position.set(x, y, z);
    rt.gaitDist += Math.hypot(x - prev.x, z - prev.z);
    if (dt > 1e-4) rt.rootVel.set((x - prev.x) / dt, 0, (z - prev.z) / dt);
    if (!a.hold) {
      rt.mech.root.rotation.y = yaw;
      S.facing = a.dir;
    } else rt.mech.root.rotation.y = a.yaw;
    rt.gaitAxis.copy(a.axis);
    rt.gaitRun = !!a.run;
    rt.gaitBack = !!a.hold;
    rt.gaitStrafe = !!a.hold && ((a.dir - S.facing + 6) % 6) !== 3;
    const bob = ANIM[rt.mech.kind];
    // Lean into the curve: peak at mid-arc, zero on the straight approach and exit.
    let arcS = 0;
    if (rt.arcActive) {
      if (next && next.dir !== a.dir && u > 1 - half) arcS = ((u - (1 - half)) / half) * 0.5;
      else if (prevStep != null && prevStep !== a.dir && u < half) arcS = 0.5 + (u / half) * 0.5;
    }
    const curve = rt.arcActive ? Math.sin(Math.PI * Math.min(1, Math.max(0, arcS))) : 0;
    const amp = a.run ? bob.leanRun : a.hold ? bob.leanBack : bob.leanWalk;
    const wantLean = -amp * (rt.arcSide || 0) * curve;
    rt.turnLean += (wantLean - rt.turnLean) * Math.min(1, dt * bob.leanRate);
    rt.walkWeight = Math.min(1, rt.walkWeight + dt * 5);
    if (u >= 1) { a.done = true; rt.anims.shift(); }
    else if (a.t === 0) { /* yaw set above */ }
  } else if (a.type === 'gait') {
    updateGait(a, dt);
  } else if (a.type === 'arrive') {
    rt.anims.shift();
    onArrive(a);
  } else if (a.type === 'jump') {
    const pa = hexToWorld(a.a.q, a.a.r), pb = hexToWorld(a.b.q, a.b.r);
    a.t += dt / mechTime(a.dur);
    const u = Math.min(1, a.t);
    const x = pa.x + (pb.x - pa.x) * u, z = pa.z + (pb.z - pa.z) * u;
    const apex = (2.4 + hexDist(a.a, a.b) * 0.7) * MECH_SCALE;
    const y = topY(a.a) + (topY(a.b) - topY(a.a)) * u + Math.sin(Math.PI * u) * apex;
    rt.mech.root.position.set(x, y, z);
    rt.jumpLift = Math.sin(Math.PI * u);
    rt.thrusters.visible = true;
    const fl = 0.8 + Math.random() * 0.4;
    rt.thrusters.scale.set(1, fl * (0.6 + rt.jumpLift), 1);
    const g = rt.thrusters.getObjectByName('tglow'); if (g) g.intensity = 12 * (0.5 + rt.jumpLift);
    rt.walkWeight = Math.max(0, rt.walkWeight - dt * 6);
    if (u >= 1) {
      rt.anims.shift(); rt.thrusters.visible = false; rt.jumpLift = 0; if (g) g.intensity = 0; rt.mech.root.position.y = topY(a.b);
      const dir = new THREE.Vector3(pb.x - pa.x, 0, pb.z - pa.z);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize();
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
  } else if (a.type === 'slip') {
    if (!a.armed) {
      const gaitLive = rt.anims.some(an => an.type === 'step');
      requestTransition('slip', gaitLive && !a.fromJump ? 'footfall' : 'now');
      a.armed = true;
      a.wait = 0;
    }
    a.wait = (a.wait || 0) + dt;
    // Wait for the landing footfall, or start at once if the gait already ended (PR #20 watchdog).
    if (rt.clipId === 'slip' || !rt.clipId || a.wait > 0.5) {
      if (a.wait > 0.5) rt.clipId = 'slip';
      if (!a.started) { startSlip(a); a.started = true; }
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
