import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE, mechTempo } from '../../data/rules.js';
import { R, dirAngle } from '../../core/hex.js';
import { rt } from '../../core/runtime.js';
import { S, damagedLeg, limping } from '../../core/state.js';
import { groundAt } from '../../core/world.js';
import { unshiftedRoot } from './fall.js';
import { feelOf, gaitProfile, gaitScale, slideAxes } from './poses.js';
import { frictionOf, jerkOf, slideFactor, terrainAt } from './terrain.js';

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export function currentGait(a) {
  if (a?.gait) return a.gait;
  if (a?.fromJump || rt.jumpLift > 0.02) return 'jump';
  if (rt.shuffleActive) return 'turn';
  if (limping() && rt.walkWeight > 0.15) return 'limp';
  if (rt.arcActive) return 'arc';
  if (rt.gaitStrafe) return 'strafe';
  if (rt.gaitBack) return 'back';
  if (rt.gaitRun && rt.walkWeight > 0.15) return 'run';
  if (rt.walkWeight > 0.15) return 'walk';
  return 'stand';
}

function facingVec(yaw = rt.mech.root.rotation.y) {
  return new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
}

export function momentumVector(gait, a) {
  if (a?.slideDir) {
    const v = a.slideDir.clone ? a.slideDir.clone() : new THREE.Vector3(a.slideDir.x || 0, 0, a.slideDir.z || 0);
    v.y = 0;
    if (v.lengthSq() > 1e-8) return v.normalize();
  }
  if (a?.slideYaw != null) return facingVec(a.slideYaw);
  const live = rt.rootVel;
  if (live && live.lengthSq() > 0.04) {
    const v = live.clone();
    v.y = 0;
    if (gait === 'arc' && rt.arcSide) {
      const { side } = slideAxes(v);
      v.addScaledVector(side, (ANIM.shared.slip.arcOut || 0.38) * rt.arcSide);
    }
    if (v.lengthSq() > 1e-8) return v.normalize();
  }
  const yaw = rt.mech.root.rotation.y;
  const fwd = facingVec(yaw);
  if (gait === 'back') return fwd.multiplyScalar(-1);
  if (gait === 'strafe') {
    const axis = rt.gaitAxis && rt.gaitAxis.lengthSq() > 0.01 ? rt.gaitAxis.clone() : new THREE.Vector3(1, 0, 0);
    axis.y = 0;
    return axis.normalize();
  }
  if (gait === 'arc') {
    const axis = rt.gaitAxis && rt.gaitAxis.lengthSq() > 0.01 ? rt.gaitAxis.clone().normalize() : fwd;
    const { side } = slideAxes(axis);
    axis.addScaledVector(side, (ANIM.shared.slip.arcOut || 0.38) * (rt.arcSide || 1));
    return axis.normalize();
  }
  if ((gait === 'walk' || gait === 'run' || gait === 'limp' || gait === 'jump') && rt.gaitAxis && rt.gaitAxis.lengthSq() > 0.01) {
    return rt.gaitAxis.clone().setY(0).normalize();
  }
  return fwd;
}

export function entrySpeed(gait, a) {
  if (a?.speed != null) return a.speed;
  if (rt.rootVel && rt.rootVel.lengthSq() > 0.01) return rt.rootVel.length();
  const tempo = mechTempo();
  if (gait === 'run') return ANIM.shared.runSpeed * tempo;
  if (gait === 'walk' || gait === 'limp' || gait === 'arc') return ANIM.shared.walkSpeed * tempo;
  if (gait === 'back') return ANIM.shared.walkSpeed * ANIM.shared.backSpeed * tempo;
  if (gait === 'strafe') return ANIM.shared.walkSpeed * ANIM.shared.strafeSpeed * tempo;
  if (gait === 'jump') return ANIM.shared.runSpeed * tempo * 0.85;
  return 0.15;
}

function leadingJumpFoot() {
  const dir = momentumVector('jump');
  let best = 0, bestDot = -Infinity;
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Vector3();
    rt.mech.legs[i].ankle.getWorldPosition(p);
    const d = (p.x - rt.mech.root.position.x) * dir.x + (p.z - rt.mech.root.position.z) * dir.z;
    if (d > bestDot) { bestDot = d; best = i; }
  }
  return best;
}

export function slippingFoot(gait, a) {
  if (a?.slipFoot === 0 || a?.slipFoot === 1) return a.slipFoot;
  if (gait === 'limp') {
    const dmg = damagedLeg();
    if (dmg === 0 || dmg === 1) return dmg;
  }
  if (gait === 'jump') return leadingJumpFoot();
  if (gait === 'stand' || gait === 'turn') {
    if (rt.lastMovedFoot === 0 || rt.lastMovedFoot === 1) return rt.lastMovedFoot;
  }
  if (rt.landLeg === 0 || rt.landLeg === 1) return rt.landLeg;
  return 0;
}

function captureFeet() {
  rt.mech.root.updateMatrixWorld(true);
  rt.footCtl = [0, 1].map(i => {
    const p = new THREE.Vector3();
    if (rt.footCtl[i]?.pos) p.copy(rt.footCtl[i].pos);
    else rt.mech.legs[i].ankle.getWorldPosition(p);
    return { pos: p, yaw: rt.footCtl[i]?.yaw ?? rt.mech.root.rotation.y, pitch: rt.footCtl[i]?.pitch || 0 };
  });
}

export function buildSlipContext(a = {}) {
  const gait = currentGait(a);
  const dir = momentumVector(gait, a);
  const speed = entrySpeed(gait, a);
  const slipFoot = slippingFoot(gait, a);
  const terrain = a.terrain || terrainAt(rt.mech.root.position.x, rt.mech.root.position.z);
  const feel = feelOf(rt.mech.kind);
  const profile = gaitProfile(gait);
  const scale = gaitScale(gait);
  const slip = ANIM.shared.slip;
  const friction = frictionOf(terrain);
  const jerk = jerkOf(terrain);

  const speedRef = Math.max(0.2, ANIM.shared.walkSpeed * mechTempo());
  const speedK = clamp(speed / speedRef, slip.speedMin, slip.speedMax);
  const dist = clamp(
    scale.dist * speedK * slideFactor(terrain) * feel.tempo * MECH_SCALE,
    slip.distMin * MECH_SCALE,
    slip.distMax * MECH_SCALE,
  );

  // Rhythm: loss ~0.2 s, balance struggle 0.4–0.8 s, impact ~0.3 s.
  const tempoScale = clamp(1 / Math.max(0.55, feel.tempo), 0.78, 1.28);
  const lossT = clamp((slip.lossSec ?? 0.20) * tempoScale, 0.15, 0.30);
  const minS = slip.struggleMinSec ?? 0.42;
  const maxS = slip.struggleMaxSec ?? 0.78;
  const baseStruggle = profile.catchSteps >= 2 ? (minS + (maxS - minS) * 0.72) : (minS + (maxS - minS) * 0.28);
  const struggleT = clamp(baseStruggle * tempoScale * (0.9 + 0.12 * speedK), minS * 0.85, maxS * 1.15);
  const recoverT = clamp(0.32 * tempoScale, 0.24, 0.46);
  const impactT = clamp((slip.impactSec ?? 0.30) * tempoScale, 0.24, 0.42);

  captureFeet();
  rt.stanceLock = [null, null];

  const fromRoot = unshiftedRoot();
  const fromVel = rt.rootVel ? rt.rootVel.clone().setY(0) : dir.clone().multiplyScalar(speed);
  const yaw0 = rt.mech.root.rotation.y;
  const yaw1 = a.to != null ? a.to : dirAngle(S.facing);
  const outcome = a.outcome || (a.type === 'fall' ? 'fall' : 'slip');
  const rolled = a.rolled || null;
  const blocked = !!rolled?.blocked;
  const displaced = !!rolled?.displaced;

  let targetRoot;
  if (a.targetPos) {
    targetRoot = new THREE.Vector3(a.targetPos.x, groundAt(a.targetPos.x, a.targetPos.z), a.targetPos.z);
  } else if (displaced) {
    const tx = fromRoot.x + dir.x * R * 1.5;
    const tz = fromRoot.z + dir.z * R * 1.5;
    targetRoot = new THREE.Vector3(tx, groundAt(tx, tz), tz);
  } else {
    targetRoot = fromRoot.clone();
  }

  const landingSide = rolled?.landingSide || S.landingSide || 'side';
  const fallSide = rolled?.fallSide ?? S.fallSide ?? 1;
  S.landingSide = landingSide;
  S.fallSide = fallSide;

  const arm0 = rt.mech.arms?.[-1]?.rotation?.x ?? 0;
  const arm1 = rt.mech.arms?.[1]?.rotation?.x ?? 0;
  rt.slipArmLag = [arm0 * 0.4, arm1 * 0.4];

  return {
    gait,
    profile,
    slipFoot,
    braceFoot: 1 - slipFoot,
    vel: fromVel.clone(),
    fromVel,
    speed,
    dir,
    dist,
    terrain,
    friction,
    jerk,
    feel,
    outcome,
    rolled,
    blocked,
    displaced,
    landingSide,
    fallSide,
    fromRoot,
    targetRoot,
    curY: fromRoot.y,
    yaw0,
    yaw1,
    fromFeet: rt.footCtl.map(f => f.pos.clone()),
    fromBob: rt.mech.pelvis.position.y - rt.mech.pelvisY,
    fromPitch: rt.mech.torso.rotation.x,
    fromRoll: rt.mech.torso.rotation.z,
    fromTwist: rt.twistVis || 0,
    t: 0,
    lossT,
    struggleT,
    recoverT,
    impactT,
    totalT: outcome === 'fall' ? (lossT + struggleT + impactT) : (lossT + struggleT + recoverT),
    lossEnd: null,
    struggleEnd: null,
    catchPlan: null,
    fxOnce: false,
    stepFxOnce: [false, false],
    obstacleHitOnce: false,
    impactOnce: false,
    planned: true,
  };
}
