import * as THREE from 'three';
import { MECH_SCALE, MODES, TURN_BP, mechTempo, mechTime } from '../data/rules.js';
import { turnSteps } from '../core/state.js';
import { addHeat } from '../rules/heat.js';
import { DIR_NAMES, dirAngle, hexDist, hexToWorld, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, facingLocked, remaining, standCost } from '../core/state.js';
import { topY } from '../core/world.js';
import { onArrive } from '../rules/falls.js';
import { captureFeet, planShuffle, releaseFeet, smooth, updateShuffle } from './feet.js';
import { updateSlip } from './slip.js';
import { spawnDust } from './smoke.js';

const WALK_SPEED = 3.3, RUN_SPEED = 5.4;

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
    return;
  }
  const a = rt.anims[0];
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
    const speed = (a.run ? RUN_SPEED : WALK_SPEED) * mechTempo();
    if (a.t === 0) {
      a.yaw = a.hold ? dirAngle(S.facing) : dirAngle(a.dir);
      a.axis = new THREE.Vector3(pb.x - pa.x, 0, pb.z - pa.z).normalize();
    }
    a.t += dt * speed / len;
    const u = Math.min(1, a.t);
    const x = pa.x + (pb.x - pa.x) * u, z = pa.z + (pb.z - pa.z) * u;
    const e = smooth(u);
    const y = topY(a.a) + (topY(a.b) - topY(a.a)) * e;
    const prev = rt.mech.root.position.clone();
    rt.mech.root.position.set(x, y, z);
    rt.gaitDist += Math.hypot(x - prev.x, z - prev.z);
    rt.mech.root.rotation.y = a.yaw;
    rt.gaitAxis.copy(a.axis);
    if (!a.hold) S.facing = a.dir;
    rt.walkWeight = Math.min(1, rt.walkWeight + dt * 5);
    if (u >= 1) { rt.anims.shift(); }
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
    // front split: one foot slides forward on the ground, hold, then step back together
    if (updateSlip(a, dt)) rt.anims.shift();
  } else if (a.type === 'fall') {
    if (a.from === undefined) { a.from = rt.mech.root.rotation.y; a.delta = shortAngle(a.to - a.from); captureFeet(); spawnDust(10); }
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
