import * as THREE from 'three';
import { ANIM } from '../../data/anim-config.js';
import { shortAngle } from '../../core/hex.js';

// Slide frame: +along follows the momentum, +side is left of that vector.
export function slideAxes(dir) {
  const along = dir.clone();
  along.y = 0;
  if (along.lengthSq() < 1e-8) along.set(0, 0, 1);
  along.normalize();
  const side = new THREE.Vector3(along.z, 0, -along.x);
  return { along, side };
}

export function bodySlide(dir, yaw) {
  const { along } = slideAxes(dir);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // three.js yaw: local +Z maps to (sin yaw, cos yaw), local +X maps to (cos yaw, -sin yaw)
  const fwd = along.x * s + along.z * c;
  const lat = along.x * c - along.z * s;
  return { fwd, lat, along };
}

// Counter-lean is opposite the slide, expressed in the body frame.
export function counterLean(dir, yaw, pitchAmp, rollAmp) {
  const { fwd, lat } = bodySlide(dir, yaw);
  return {
    pitch: -fwd * pitchAmp,
    roll: -lat * rollAmp,
  };
}

export function feelOf(kind) {
  const bob = ANIM[kind] || ANIM.heavy;
  const slip = ANIM.shared.slip;
  return {
    tempo: bob.slipTempo ?? (kind === 'light' ? 1.22 : 0.84),
    drop: bob.slipDrop ?? (kind === 'light' ? 0.22 : 0.34),
    shake: bob.slipShake ?? (kind === 'light' ? 0.03 : 0.08),
    stagger: bob.slipStagger ?? (kind === 'light' ? 0.28 : 0.42),
    flail: bob.slipFlail ?? (kind === 'light' ? 0.55 : 0.32),
    flailFreq: kind === 'light' ? 15 : 8.5,
    pitch: slip.pitch,
    roll: slip.roll,
  };
}

export function gaitScale(gait) {
  const slip = ANIM.shared.slip;
  if (gait === 'run') return { dist: slip.distRun, dur: slip.durRun };
  if (gait === 'jump') return { dist: slip.distJump, dur: slip.durJump };
  if (gait === 'walk' || gait === 'limp' || gait === 'arc') return { dist: slip.distWalk, dur: slip.durWalk };
  if (gait === 'back' || gait === 'strafe') return { dist: slip.distBack, dur: slip.durBack };
  return { dist: slip.distStand, dur: slip.durStand };
}

// Gait-specific slip/fall entry profiles.
const GAIT_PROFILES = {
  walk:   { catchSteps: 1, pitchBias: -0.22, rollBias: 0.00, splitLat: 0.08, spinYaw: 0.00, buckleDrop: 0.05 },
  run:    { catchSteps: 2, pitchBias:  0.18, rollBias: 0.06, splitLat: 0.10, spinYaw: 0.00, buckleDrop: 0.06 },
  back:   { catchSteps: 1, pitchBias: -0.34, rollBias: 0.00, splitLat: 0.06, spinYaw: 0.00, buckleDrop: 0.06 },
  strafe: { catchSteps: 1, pitchBias: -0.05, rollBias: 0.24, splitLat: 0.42, spinYaw: 0.00, buckleDrop: 0.08 },
  arc:    { catchSteps: 2, pitchBias:  0.06, rollBias: 0.28, splitLat: 0.22, spinYaw: 0.18, buckleDrop: 0.05 },
  turn:   { catchSteps: 1, pitchBias: -0.06, rollBias: 0.16, splitLat: 0.14, spinYaw: 0.36, buckleDrop: 0.04 },
  jump:   { catchSteps: 2, pitchBias:  0.14, rollBias: 0.08, splitLat: 0.14, spinYaw: 0.00, buckleDrop: 0.30 },
  limp:   { catchSteps: 1, pitchBias:  0.04, rollBias: 0.34, splitLat: 0.10, spinYaw: 0.06, buckleDrop: 0.26 },
  stand:  { catchSteps: 1, pitchBias: -0.10, rollBias: 0.12, splitLat: 0.10, spinYaw: 0.00, buckleDrop: 0.04 },
};

export function gaitProfile(gait) {
  return GAIT_PROFILES[gait] || GAIT_PROFILES.walk;
}

// Friction-braked slide progress [0..1]: low friction (water) decelerates slowly,
// high friction (rubble) brakes sharply with micro-jerks.
export function frictionCurve(u, friction = 1.0, jerk = 0) {
  const x = Math.max(0, Math.min(1, u));
  const p = 1 + Math.max(0.25, friction);
  let y = 1 - Math.pow(1 - x, p);
  if (jerk > 0 && x > 0.05 && x < 0.95) {
    y += Math.sin(x * Math.PI * 6) * 0.035 * jerk * (1 - x);
  }
  return Math.max(0, Math.min(1, y));
}

export function keyPose(name, feel) {
  const slip = ANIM.shared.slip;
  if (name === 'loss') {
    return { drop: feel.drop, pitch: feel.pitch, roll: feel.roll, brace: slip.braceDrop, flail: feel.flail, slide: 1 };
  }
  if (name === 'catch') {
    return { drop: feel.drop * 1.12, pitch: feel.pitch * 0.72, roll: feel.roll * 0.8, brace: slip.braceDrop * 1.25, flail: feel.flail * 0.78, slide: 1 };
  }
  if (name === 'stagger') {
    return { drop: feel.drop * 0.78, pitch: feel.pitch * 0.45, roll: feel.roll * 0.45, brace: slip.braceDrop * 0.7, flail: feel.flail * 0.6, slide: 1 };
  }
  if (name === 'recover') {
    return { drop: 0, pitch: 0, roll: 0, brace: 0, flail: 0, slide: 0 };
  }
  return { drop: feel.drop * 1.4, pitch: feel.pitch * 0.2, roll: feel.roll * 1.3, brace: slip.braceDrop, flail: feel.flail * 0.5, slide: 1.15 };
}

export function yawToward(from, to, u) {
  return from + shortAngle(to - from) * u;
}

export function smoother(u) {
  const x = Math.max(0, Math.min(1, u));
  return x * x * x * (x * (x * 6 - 15) + 10);
}
