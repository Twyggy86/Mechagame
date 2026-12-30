import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, MODES, TURN_BP, mechTempo, mechTime } from '../data/rules.js';
import { turnSteps } from '../core/state.js';
import { addHeat } from '../rules/heat.js';
import { DIR_NAMES, dirAngle, hexDist, hexToWorld, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, facingLocked, remaining, standCost } from '../core/state.js';
import { topY } from '../core/world.js';
import { onArrive } from '../rules/falls.js';
import { captureFeet, planShuffle, releaseFeet, smooth, updateShuffle } from './feet.js';
import { updateSlip } from './clips/slip.js';
import { requestTransition } from './transition.js';
import { spawnDust } from './smoke.js';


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
    if (u >= 1) { rt.anims.shift(); rt.thrusters.visible = false; rt.jumpLift = 0; if (g) g.intensity = 0; rt.mech.root.position.y = topY(a.b); }
  } else if (a.type === 'slip') {
    if (!a.armed) {
      const gaitLive = rt.anims.some(an => an.type === 'step');
      requestTransition('slip', gaitLive && !a.fromJump ? 'footfall' : 'now');
      a.armed = true;
      a.wait = 0;
    }
    a.wait = (a.wait || 0) + dt;
    // front split: one foot slides forward on the ground, hold, then step back together
    if (rt.clipId === 'slip' || !rt.clipId || a.wait > 0.5) {
      if (a.wait > 0.5) rt.clipId = 'slip';
      if (updateSlip(a, dt)) rt.anims.shift();
    }
  } else if (a.type === 'fall') {
    if (a.from === undefined) {
      a.from = rt.mech.root.rotation.y; a.delta = shortAngle(a.to - a.from);
      rt.footCtl = [0, 1].map(i => { const p = new THREE.Vector3(); rt.mech.legs[i].ankle.getWorldPosition(p); return { pos: p, yaw: a.from, pitch: 0 }; });
      spawnDust(10);
    }
    a.t += dt;
    const u = Math.min(1, a.t / mechTime(a.dur));
    // accelerate as it topples
    rt.fallPose = u * u;
    rt.mech.root.rotation.y = a.from + a.delta * smooth(Math.min(1, u * 1.3));
    rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
    if (u >= 1) { rt.fallPose = 1; rt.mech.root.rotation.y = a.from + a.delta; releaseFeet(); rt.anims.shift(); }
  } else if (a.type === 'standup') {
    if (a.from === undefined) { a.from = rt.mech.root.rotation.y; a.delta = shortAngle(dirAngle(S.facing) - a.from); }
    a.t += dt;
    const u = Math.min(1, a.t / mechTime(a.dur));
    // 0..0.55: roll back upright into a crouch; 0.55..1: rise from the crouch
    if (u < 0.55) { const q = u / 0.55; rt.fallPose = 1 - smooth(q); rt.crouchPose = smooth(q); }
    else { const q = (u - 0.55) / 0.45; rt.fallPose = 0; rt.crouchPose = 1 - smooth(q); }
    if (u >= 1) {
      rt.fallPose = 0; rt.crouchPose = 0; S.fallen = false; S.needStand = false;
      rt.anims.shift(); S.busy = false; rt.arrived = true;
      if (S.shutdown) { rt.arrived = false; S.log = 'Mech vstal, ale přehřál se na 100 % a vypnul se. Vynechá i příští tah.'; }
      else S.log = 'Mech vstal (' + standCost() + ' BP, +5 % tepla). Zbývá ' + remaining() + ' BP, můžeš pokračovat v pohybu.';
      rt.refreshOverlays();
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
