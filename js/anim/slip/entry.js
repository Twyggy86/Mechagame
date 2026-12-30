import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { MECH_SCALE, mechTempo } from '../../data/rules.js';
import { dirAngle } from '../../core/hex.js';
import { rt } from '../../core/runtime.js';
import { S, limping } from '../../core/state.js';
import { feelOf, gaitScale, slideAxes } from './poses.js';
import { slideFactor, terrainAt } from './terrain.js';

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
      // Outward is away from the curve centre. A right-hand arc (arcSide > 0) banks left, so outward is +side.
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
  if (gait === 'jump') return leadingJumpFoot();
  if (gait === 'stand' || gait === 'turn') {
    if (rt.lastMovedFoot === 0 || rt.lastMovedFoot === 1) return rt.lastMovedFoot;
  }
  if (rt.stepPlan && (rt.landLeg === 0 || rt.landLeg === 1)) return rt.landLeg;
  if (rt.landLeg === 0 || rt.landLeg === 1) return rt.landLeg;
  return 0;
}

function captureFeet() {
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
  const scale = gaitScale(gait);
  const slip = ANIM.shared.slip;
  const speedRef = Math.max(0.2, ANIM.shared.walkSpeed * mechTempo());
  const speedK = clamp(speed / speedRef, slip.speedMin, slip.speedMax);
  const dist = clamp(scale.dist * speedK * slideFactor(terrain) * feel.tempo * MECH_SCALE, slip.distMin * MECH_SCALE, slip.distMax * MECH_SCALE);
  const dur = (scale.dur / feel.tempo) * (0.85 + 0.15 * speedK);
  captureFeet();
  rt.stanceLock = [null, null];
  const yaw0 = rt.mech.root.rotation.y;
  const yaw1 = a.to != null ? a.to : dirAngle(S.facing);
  const outcome = a.outcome || (a.type === 'fall' ? 'fall' : 'slip');
  return {
    gait,
    slipFoot,
    braceFoot: 1 - slipFoot,
    vel: dir.clone().multiplyScalar(speed),
    speed,
    dir,
    dist,
    dur,
    terrain,
    feel,
    outcome,
    yaw0,
    yaw1,
    fromFeet: rt.footCtl.map(f => f.pos.clone()),
    fromBob: rt.mech.pelvis.position.y - rt.mech.pelvisY,
    fromPitch: rt.mech.torso.rotation.x,
    fromRoll: rt.mech.torso.rotation.z,
    t: 0,
    lossT: dur * slip.lossShare,
    catchT: dur * slip.catchShare,
    recoverT: dur * slip.recoverShare,
    fallT: ANIM.shared.fallDur / feel.tempo,
    stagger: speed >= slip.staggerSpeed,
    fxOnce: false,
    impactOnce: false,
    planned: true,
  };
}
