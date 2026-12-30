import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE, mechTime } from '../../data/rules.js';
import { dirAngle, shortAngle } from '../../core/hex.js';
import { rt } from '../../core/runtime.js';
import { S, remaining, standCost } from '../../core/state.js';
import { groundAt } from '../../core/world.js';
import { releaseFeet, smooth } from '../feet.js';
import { bodySlide } from './poses.js';
import { spawnSlipFx } from './terrain.js';

const fallOffset = new THREE.Vector3();

export function fallOrient(fp) {
  const yaw = rt.mech.root.rotation.y;
  const slide = rt.slipSlide;
  if (slide && slide.lengthSq() > 1e-6) {
    const { fwd, lat } = bodySlide(slide, yaw);
    return {
      pitch: fp * (0.18 + 1.05 * fwd),
      roll: fp * (1.28 * (Math.abs(lat) > 0.08 ? Math.sign(lat) : S.fallSide) * Math.max(0.35, Math.abs(lat) || 0.55)),
    };
  }
  return { pitch: fp * 0.12, roll: fp * 1.42 * S.fallSide };
}

// Root drop and shift so the fallen mech rests on the terrain. Called from pose.js.
export function applyFallRoot(m, fp) {
  m.root.rotation.order = 'YXZ';
  const orient = fallOrient(fp);
  m.root.rotation.z = orient.roll;
  m.root.rotation.x = orient.pitch;
  const py = m.pelvisY * MECH_SCALE;
  const shiftLocal = py * Math.sin(orient.roll) * 0.8;
  const yaw = m.root.rotation.y;
  if (!m.root.userData.basePos) m.root.userData.basePos = new THREE.Vector3();
  const bp = m.root.userData.basePos;
  if (!m.root.userData.shifted) bp.copy(m.root.position);
  else bp.copy(m.root.position).sub(fallOffset);
  const ground = groundAt(bp.x, bp.z);
  fallOffset.set(
    Math.cos(yaw) * shiftLocal,
    fp * ANIM.shared.fallLift * MECH_SCALE + (ground - bp.y) * fp,
    -Math.sin(yaw) * shiftLocal,
  );
  m.root.position.copy(bp).add(fallOffset);
  m.root.userData.shifted = true;
}

export function clearFallRoot(m) {
  if (m?.root?.userData) m.root.userData.shifted = false;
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
  spawnSlipFx(rt.slipTerrain || 'plain', rt.mech.root.position, rt.slipSlide, 1);
}

export function updateStandaloneFall(a, dt) {
  if (a.from === undefined) beginStandaloneFall(a);
  a.t += dt;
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
  }
  a.t += dt;
  const u = Math.min(1, a.t / mechTime(a.dur));
  if (u < 0.55) {
    const q = u / 0.55;
    rt.fallPose = 1 - smooth(q);
    rt.crouchPose = smooth(q);
  } else {
    const q = (u - 0.55) / 0.45;
    rt.fallPose = 0;
    rt.crouchPose = 1 - smooth(q);
  }
  rt.mech.root.rotation.y = a.from + a.delta * smooth(u);
  if (u >= 1) {
    rt.fallPose = 0;
    rt.crouchPose = 0;
    S.fallen = false;
    S.needStand = false;
    rt.slipSlide = null;
    clearFallRoot(rt.mech);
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
