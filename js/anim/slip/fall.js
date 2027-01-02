import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE, mechTime } from '../../data/rules.js';
import { dirAngle, shortAngle } from '../../core/hex.js';
import { rt } from '../../core/runtime.js';
import { S, damagedLeg, remaining, standCost } from '../../core/state.js';
import { groundAt } from '../../core/world.js';
import { releaseFeet, smooth } from '../feet.js';
import { spawnImpactFx } from './terrain.js';

const fallOffset = new THREE.Vector3();

export function unshiftedRoot(out = new THREE.Vector3()) {
  const root = rt.mech.root;
  if (root.userData.shifted && root.userData.basePos) return out.copy(root.userData.basePos);
  return out.copy(root.position);
}

export function setUnshiftedRoot(x, y, z) {
  const root = rt.mech.root;
  if (!root.userData.basePos) root.userData.basePos = new THREE.Vector3();
  root.userData.basePos.set(x, y, z);
  if (root.userData.shifted) {
    root.position.copy(root.userData.basePos).add(fallOffset);
  } else {
    root.position.set(x, y, z);
  }
}

export function restFootAt(idx, yaw, out = new THREE.Vector3(), baseOverride = null) {
  const L = rt.mech.legs[idx];
  const base = baseOverride || unshiftedRoot();
  const lx = L.hip.position.x * MECH_SCALE, lz = L.A[1] * MECH_SCALE;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.set(base.x + lx * c + lz * s, 0, base.z - lx * s + lz * c);
  out.y = groundAt(out.x, out.z) + L.ankleH * MECH_SCALE;
  return out;
}

// Three fall orientations:
// - 'front': lands face-down on reverse-knee knees + front torso (+pitch)
// - 'back': lands on rear (-pitch)
// - 'side': lands on left (fallSide = -1) or right (fallSide = +1)
export function fallOrient(fp, landingSide = S.landingSide, fallSide = S.fallSide) {
  const side = fallSide < 0 ? -1 : 1;
  if (landingSide === 'front') {
    return { pitch: fp * 1.28, roll: fp * 0.12 * side };
  }
  if (landingSide === 'back') {
    return { pitch: -fp * 1.32, roll: fp * 0.10 * side };
  }
  return { pitch: fp * 0.14, roll: fp * 1.42 * side };
}

// Root drop and shift so the fallen mech rests on the terrain. Called from pose.js.
export function applyFallRoot(m, fp) {
  if (fp <= 1e-4) {
    if (m.root.userData.shifted && m.root.userData.basePos) {
      m.root.position.copy(m.root.userData.basePos);
      m.root.userData.shifted = false;
    }
    fallOffset.set(0, 0, 0);
    m.root.rotation.x = 0;
    m.root.rotation.z = 0;
    return;
  }
  m.root.rotation.order = 'YXZ';
  const orient = fallOrient(fp);
  m.root.rotation.z = orient.roll;
  m.root.rotation.x = orient.pitch;
  const py = m.pelvisY * MECH_SCALE;
  const shiftSide = py * Math.sin(orient.roll) * 0.78;
  const shiftFwd = -py * Math.sin(orient.pitch) * 0.25;
  const yaw = m.root.rotation.y;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  if (!m.root.userData.basePos) m.root.userData.basePos = new THREE.Vector3();
  const bp = m.root.userData.basePos;
  if (!m.root.userData.shifted) bp.copy(m.root.position);
  else bp.copy(m.root.position).sub(fallOffset);
  const ground = groundAt(bp.x, bp.z);
  const liftScale = S.landingSide === 'front' ? 0.85 : S.landingSide === 'back' ? 0.92 : 1.0;
  fallOffset.set(
    cy * shiftSide + sy * shiftFwd,
    fp * ANIM.shared.fallLift * liftScale * MECH_SCALE + (ground - bp.y) * fp,
    -sy * shiftSide + cy * shiftFwd,
  );
  m.root.position.copy(bp).add(fallOffset);
  m.root.userData.shifted = true;
}

export function clearFallRoot(m) {
  if (m?.root?.userData) {
    if (m.root.userData.shifted && m.root.userData.basePos) {
      m.root.position.copy(m.root.userData.basePos);
    }
    m.root.userData.shifted = false;
  }
  fallOffset.set(0, 0, 0);
  m.root.rotation.x = 0;
  m.root.rotation.z = 0;
}

export function beginStandaloneFall(a) {
  a.from = rt.mech.root.rotation.y;
  a.delta = shortAngle((a.to ?? a.from) - a.from);
  rt.footCtl = [0, 1].map(i => {
    const p = new THREE.Vector3();
    rt.mech.legs[i].ankle.getWorldPosition(p);
    return { pos: p, yaw: a.from, pitch: 0 };
  });
  if (!rt.slipSlide) {
    rt.slipSlide = new THREE.Vector3(Math.sin(a.from), 0, Math.cos(a.from));
  }
  spawnImpactFx(rt.slipTerrain || 'plain', unshiftedRoot(), rt.slipSlide, 1);
}

export function updateStandaloneFall(a, dt) {
  if (a.from === undefined) beginStandaloneFall(a);
  a.t += dt / (ANIM.shared.slip?.fallTimeScale ?? 2);
  const u = Math.min(1, a.t / mechTime(a.dur));
  rt.fallPose = u * u;
  rt.mech.root.rotation.y = a.from + a.delta * smooth(Math.min(1, u * 1.3));
  rt.walkWeight = Math.max(0, rt.walkWeight - dt * 4);
  if (u >= 1) {
    rt.fallPose = 1;
    rt.mech.root.rotation.y = a.from + a.delta;
    releaseFeet();
    return true;
  }
  return false;
}

export function updateStandup(a, dt) {
  if (a.from === undefined) {
    a.from = rt.mech.root.rotation.y;
    a.delta = shortAngle(dirAngle(S.facing) - a.from);
    a.fall0 = rt.fallPose;
    a.footFrom = [0, 1].map(i => {
      const p = new THREE.Vector3();
      if (rt.footCtl[i]?.pos) p.copy(rt.footCtl[i].pos);
      else rt.mech.legs[i].ankle.getWorldPosition(p);
      return p;
    });
    if (!rt.footCtl[0] || !rt.footCtl[1]) {
      rt.footCtl = a.footFrom.map(p => ({ pos: p.clone(), yaw: a.from, pitch: 0 }));
    }
  }
  if (!a.footYawFrom) a.footYawFrom = [0, 1].map(i => rt.footCtl[i]?.yaw ?? a.from);
  a.t += dt;
  const u = Math.min(1, a.t / mechTime(a.dur));
  if (u < 0.55) {
    const q = u / 0.55;
    rt.fallPose = a.fall0 * (1 - smooth(q));
    rt.crouchPose = smooth(q);
  } else {
    const q = (u - 0.55) / 0.45;
    rt.fallPose = 0;
    rt.crouchPose = 1 - smooth(q);
  }
  rt.slipDrop = 0;
  rt.slipPitch = 0;
  rt.slipRoll = 0;
  rt.mech.root.rotation.y = a.from + a.delta * smooth(u);
  const footU = smooth(u);
  for (let i = 0; i < 2; i++) {
    const rest = restFootAt(i, rt.mech.root.rotation.y);
    const pos = a.footFrom[i].clone().lerp(rest, footU);
    if (!rt.footCtl[i]) rt.footCtl[i] = { pos, yaw: rt.mech.root.rotation.y, pitch: 0 };
    else {
      rt.footCtl[i].pos.copy(pos);
      rt.footCtl[i].yaw = a.footYawFrom[i] + shortAngle(rt.mech.root.rotation.y - a.footYawFrom[i]) * footU;
      rt.footCtl[i].pitch = 0;
    }
  }
  if (u >= 1) {
    rt.fallPose = 0;
    rt.crouchPose = 0;
    S.fallen = false;
    S.needStand = false;
    rt.slipSlide = null;
    clearFallRoot(rt.mech);
    // Discard the planted feet and gait state from before the fall.
    // The limp idle pose and the next limp cycle both reuse this stored stance.
    const yaw = dirAngle(S.facing);
    rt.mech.root.rotation.y = yaw;
    const damaged = damagedLeg();
    rt.limpWalk = null;
    rt.limpIdleFeet = damaged >= 0 ? [0, 1].map(i => restFootAt(i, yaw)) : null;
    rt.limpIdleFootYaw = damaged >= 0 ? [yaw, yaw] : null;
    rt.limpPlant = [null, null];
    rt.limpSwingFrom = null;
    rt.limpLand = null;
    rt.limpDragFrom = null;
    rt.limpDrag = false;
    rt.limpVaultBase = null;
    rt.limpKneePull = null;
    rt.limpPelvisPrev = null;
    rt.limpPhase = rt.limpPrevPhase = damaged >= 0 ? 'stance' : null;
    rt.stanceLock = [null, null];
    rt.gaitAxis.set(Math.sin(yaw), 0, Math.cos(yaw));
    rt.rootVel.set(0, 0, 0);
    rt.arcActive = false;
    rt.arcSide = 0;
    rt.lastStep = null;
    releaseFeet();
    return true;
  }
  return false;
}

export function finishStandup() {
  S.busy = false;
  rt.arrived = true;
  if (S.shutdown) {
    rt.arrived = false;
    S.log = 'Mech vstal, ale přehřál se na 100 % a vypnul se. Vynechá i příští tah.';
  } else {
    S.log = 'Mech vstal (' + standCost() + ' BP, +5 % tepla). Zbývá ' + remaining() + ' BP, můžeš pokračovat v pohybu.';
  }
  rt.refreshOverlays();
}
