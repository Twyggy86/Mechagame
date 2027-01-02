// Single live animation config. The game and the animation lab both read ANIM.
// Lab sliders mutate this object; defaults stay in ANIM_DEFAULT.

const limpKeys = () => ([
  { id: 'krok', t: 0.00, pelvis: 0.00, roll: 0, pitch: 0, healthyLift: 0.00, damagedLift: 0, healthyFwd: -0.28, damagedFwd: 0.00 },
  { id: 'zdvih', t: 0.16, pelvis: 0.03, roll: 4, pitch: 0.02, healthyLift: 0.34, damagedLift: 0, healthyFwd: -0.05, damagedFwd: -0.08 },
  { id: 'dopad', t: 0.36, pelvis: -0.08, roll: 10, pitch: 0.04, healthyLift: 0.00, damagedLift: 0, healthyFwd: 0.32, damagedFwd: -0.22 },
  { id: 'nejniz', t: 0.44, pelvis: -0.25, roll: 10, pitch: 0.05, healthyLift: 0.00, damagedLift: 0, healthyFwd: 0.22, damagedFwd: -0.28 },
  { id: 'tah', t: 0.62, pelvis: -0.05, roll: 5, pitch: 0.02, healthyLift: 0.00, damagedLift: 0, healthyFwd: 0.08, damagedFwd: -0.12 },
  { id: 'klid', t: 1.00, pelvis: 0.00, roll: 0, pitch: 0, healthyLift: 0.00, damagedLift: 0, healthyFwd: -0.28, damagedFwd: 0.00 },
]);

const walkKeys = () => ([
  { id: 'dopadL', t: 0.00, pelvis: -0.10, roll: 0.03, pitch: 0 },
  { id: 'stredL', t: 0.25, pelvis: 0.00, roll: 0.00, pitch: 0 },
  { id: 'dopadP', t: 0.50, pelvis: -0.10, roll: -0.03, pitch: 0 },
  { id: 'stredP', t: 0.75, pelvis: 0.00, roll: 0.00, pitch: 0 },
  { id: 'dopadL2', t: 1.00, pelvis: -0.10, roll: 0.03, pitch: 0 },
]);

export const ANIM_DEFAULT = {
  heavy: { limpTempo: 1, amp: 0.11, runAmp: 0.16, turnAmp: 0.06, backAmp: 0.07, crouch: 0.10, roll: 0.032, armLag: 0.14, shake: 0.045, leanWalk: 0.062, leanRun: 0.12, leanBack: 0.028, leanRate: 4.2, stride: 1.05, stepLift: 0.40, slipTempo: 0.84, slipDrop: 0.34, slipShake: 0.08, slipStagger: 0.42, slipFlail: 0.32, stepFxScale: 1 },
  light: { limpTempo: 1.18, amp: 0.07, runAmp: 0.11, turnAmp: 0.04, backAmp: 0.045, crouch: 0.07, roll: 0.024, armLag: 0.08, shake: 0, leanWalk: 0.055, leanRun: 0.11, leanBack: 0.024, leanRate: 8.5, stride: 1.35, stepLift: 0.46, slipTempo: 1.22, slipDrop: 0.22, slipShake: 0.03, slipStagger: 0.28, slipFlail: 0.55, stepFxScale: 0.7 },
  shared: {
    walkSpeed: 3.3,
    runSpeed: 5.4,
    backSpeed: 0.60,
    strafeSpeed: 0.70,
    backStride: 0.62,
    backLift: 0.45,
    arcHalf: 0.5,
    arcInner: 0.72,
    arcOuter: 1.22,
    slip: {
      distStand: 0.35,
      distBack: 0.7,
      distWalk: 1.15,
      distRun: 1.7,
      distJump: 1.45,
      distMin: 0.22,
      distMax: 2.2,
      durStand: 1.7,
      durBack: 1.9,
      durWalk: 2.15,
      durRun: 2.35,
      durJump: 2.2,
      speedMin: 0.35,
      speedMax: 1.7,
      lossShare: 0.42,
      catchShare: 0.26,
      recoverShare: 0.32,
      pitch: 0.34,
      roll: 0.28,
      braceDrop: 0.12,
      staggerSpeed: 2.4,
      arcOut: 0.38,
      fxCap: 24,
      lossSec: 0.20,
      struggleMinSec: 0.42,
      struggleMaxSec: 0.78,
      impactSec: 0.30,
      settleSec: 0.22,
      fallStruggleTimeScale: 4 / 3, // fall only: initial loss and balance/catch steps
      fallTimeScale: 2,              // fall only: going down through impact
      terrain: { plain: 1, water: 1.45, rubble: 0.72, forest: 0.9 },
      friction: { plain: 1.0, water: 0.45, rubble: 1.75, forest: 1.15 },
      jerk: { plain: 0.05, water: 0.0, rubble: 0.25, forest: 0.08 },
    },
    idleFade: 1.0,
    idleFreq: 1.6,
    idleAmp: 0.03,
    fallLift: 0.72,
    fallDur: 1.0,
    standDur: 1.6,
    limpPhaseA: 0.36,
    limpRollDeg: 10,
    limpDrag: 0.42,
    limpShuffle: 1.4,
    limpImpact: 0.10,
    // Limp v2. Times are seconds at the default size and speed slider.
    limpTransitionSec: 0.55,      // sink into the damaged stance when a leg becomes damaged
    limpRecoverSec: 0.70,         // stand back up after the leg is repaired
    limpStanceDrop: 0.18,         // knee sink in the damaged stance, model units
    limpStanceShift: 0.16,        // lateral shift of pelvis and torso over the damaged foot, model units
    limpStanceRollDeg: 8,         // roll toward the damaged side in the damaged stance
    limpDamagedKneeLimitDeg: 55,  // damaged knee bend limit while loaded
    limpUnloadRollDeg: 5,         // extra lean onto the damaged leg before the healthy step
    limpUnloadSec: 0.324,         // real seconds at default speed
    limpSpeedScale: 1 / 3,         // nominal limp travel speed; defaults give about 1/3 of normal walking
    limpHealthyStride: 1.05,      // healthy step, model units (~79 cm at default scale)
    limpHealthyLift: 0.22,
    limpHealthyStepSec: 0.485,
    limpTransferSec: 0.439,        // move weight over the healthy foot and rise
    limpTransferShift: 0.22,      // lateral move toward the healthy foot, model units
    limpTransferRise: 0.12,       // rise during the weight transfer, model units
    limpRollSpeed: 0.22,           // speed of the welded pelvis+torso sway spring (1 = same as body)
    limpPelvisRollScale: 1.5,     // welded pelvis+torso lean, multiple of limpStanceRollDeg/unload roll
    limpTransferArc: 0.12,        // extra lift peak as the body vaults over the healthy foot, model units
    limpDamagedUnloadKneeDeg: 12, // damaged knee straightens a little as load leaves it
    limpPelvisMaxStep: 0.09,     // max pelvis offset change per 1/30 s, model units
    limpKneeDropMax: 0.42,        // extra pelvis drop allowed while fitting the damaged knee
    limpDragSec: 0.635,            // damaged foot slides along the ground to rejoin
    limpSettleSec: 0.416,          // sink back onto the damaged leg
    limpMassLagSec: 0.10,         // torso/pelvis mass lag, seconds
    limpOvershoot: 0.12,          // small settle overshoot of the lagged body (0 = none)
    limpSettleSink: 0.045,        // extra compression when weight lands on the damaged leg
    limpSettleShake: 0.016,       // subtle camera shake on the damaged-leg settle (0 = none)
    limpArmLagSec: 0.22,          // arms follow the torso with this delay
    limpTransferForwardShare: 0.55, // fraction of the cycle forward travel done in transfer
    limpTransferPitchDeg: 4,      // forward torso pitch during the transfer surge
    limpSwingBack: 0.08,
    limpWalkTurnDeg: 25,          // max heading turn per walking limp cycle, degrees
    limpTurnStepDeg: 30,          // degrees per in-place limp turn cycle (60° = 2 cycles)
    limpKneePullSmoothSec: 0.16,  // ease of the horizontal damaged-knee pull          // extra pelvis hold-back while the healthy leg reaches, model units

    shuffleLift: 0.26,
    sparkSize: 0.05,
    sparkCap: 28,
    wispCap: 8,
    lateral: 0.05,
    armSwing: 0.10,
    jumpLift: 0.35,
    // Jump start: jets ignite, dust burst, mech stays on the ground, then lifts off smoothly.
    // Times are real seconds (not scaled by the movement-speed slider).
    jump: {
      groundHoldSec: 1.0,   // seconds on the ground after ignition before lift-off
      liftAccelSec: 2.0,    // seconds to accelerate from speed 0 to the normal flight speed
      braceCrouch: 0.05,    // subtle crouch while bracing on the ground (0 = none)
      braceShake: 0.012,    // subtle shake while the jets burn on the ground (0 = none)
      // Interior knee angles in flight (180 = straight). Left/right are from the pilot's view.
      flightKneeAngleLeftDeg: 160,
      flightKneeAngleRightDeg: 145,
      flightLegLowerSec: 0, // seconds before touchdown used to return the legs to the landing pose
      liftFootReleaseReach: 0.97,   // release each pinned foot when hip-to-foot distance reaches this share of leg length
      liftFootReleaseBlendSec: 1.5,// seconds for a released foot to blend into its flight pose
      liftVerticalBias: 0.6,        // 0 = original arc, 1 = fully vertical at the start of lift-off
      liftVerticalPhaseSec: 1.2,    // initial lift-off time with reduced horizontal travel
      liftHorizontalRampSec: 1.5,   // time after that phase to smoothly rejoin the original flight arc
      // Jump landing. Times are real seconds; distances are mech units (scaled by mech size).
      landReachSec: 0.3,            // before touchdown: legs reach down/forward from the flight pose to the foot targets
      landFootStaggerSec: 0.08,     // the leading foot touches down this much earlier than the other
      landCrouchDepth: 0.5,         // pelvis drop at full compression (deeper than the start brace)
      landCrouchSec: 0.14,          // fast compression after contact
      landRecoverSec: 0.75,         // slow rise back to standing
      landBounce: 0.12,             // small spring overshoot while rising (share of crouch depth)
      landTorsoPitchDeg: 12,         // slight forward torso pitch during absorption
      landLeanBackDeg: 10,          // backward torso lean while the legs reach forward
      landArmLagSec: 0.18,          // arms/weapons lag behind the pelvis and swing down, then settle
      landArmSwingDeg: 12,          // how far the arms swing down on landing (degrees)
      landArmDropSec: 0.35,         // time for the arms to swing down (smooth)
      landArmRecoverSec: 1.0,       // time for the arms to return
      landBrakeSpeedThreshold: 2.0, // brake thrust only if horizontal speed before landing exceeds this (world units/s)
      landBrakeSec: 0.6,            // duration of the brake thrust before touchdown
      landMaxAbsorbSpeed: 1.3,      // horizontal speed the brake reduces to (world units/s)
      landLeadPerSpeed: 0.22,       // pelvis-behind-feet distance at touchdown per unit of residual speed (s)
      landMaxLead: 0.6,             // maximum pelvis-behind-feet distance (mech units)
      landRetroBurstSec: 0,      // short retro flare just before contact when not braking (0 = off; jets fire only when braking)
      landDust: {
        count: 30,                  // dust particles in the landing ring (stronger than ignition)
        radius: 2.3,                // how far the landing dust spreads
        lifetime: 1.7,              // seconds until landing dust fades
        rise: 1.0,                  // upward speed of landing dust
      },
      landCameraShake: { amp: 0.07, sec: 0.3 }, // subtle shake at contact, scaled by jump height
      dust: {
        count: 18,          // dust particles in the ignition burst
        radius: 1.5,        // how far the dust spreads from the feet (mech units)
        lifetime: 1.5,      // seconds until a dust particle fades out
        swirl: 1.4,         // swirl speed around the mech (rad/s, 0 = straight radial)
        rise: 0.8,          // upward speed of the kicked-up dust (mech units/s)
      },
    },
    transition: {
      blendTime: 0.25,
      pairs: { 'walk>slip': 0.22, 'run>slip': 0.18, 'jump>slip': 0.2, 'back>slip': 0.22, 'strafe>slip': 0.22, 'arc>slip': 0.2, 'limp>slip': 0.22, 'idle>slip': 0.18, 'slip>idle': 0.24, 'slip>walk': 0.22, 'walk>run': 0.25 },
    },
  },
  keys: { limp: limpKeys(), walk: walkKeys() },
};

export const ANIM = structuredClone(ANIM_DEFAULT);

export function resetAnim() {
  const fresh = structuredClone(ANIM_DEFAULT);
  ANIM.heavy = fresh.heavy;
  ANIM.light = fresh.light;
  ANIM.shared = fresh.shared;
  ANIM.keys = fresh.keys;
}

export function resetGroup(path) {
  const fresh = structuredClone(ANIM_DEFAULT);
  if (path === 'heavy' || path === 'light' || path === 'shared') ANIM[path] = fresh[path];
  else if (path === 'limp' || path === 'walk') ANIM.keys[path] = fresh.keys[path];
}

function walk(obj, prefix, out) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p, out);
    else out[p] = v;
  }
  return out;
}

export function exportAnim() {
  return {
    heavy: structuredClone(ANIM.heavy),
    light: structuredClone(ANIM.light),
    shared: structuredClone(ANIM.shared),
    keys: structuredClone(ANIM.keys),
  };
}

export function flattenAnim(src = ANIM) {
  const flat = walk(src, '', {});
  for (const key of Object.keys(flat)) if (key.startsWith('clips.')) delete flat[key];
  return flat;
}

export function changedAnim() {
  const now = flattenAnim(ANIM);
  const base = flattenAnim(ANIM_DEFAULT);
  const changed = {};
  for (const [k, v] of Object.entries(now)) {
    if (JSON.stringify(v) !== JSON.stringify(base[k])) changed[k] = v;
  }
  return changed;
}

export function setAnimPath(path, value) {
  const parts = path.split('.');
  let cur = ANIM;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    cur = cur[key];
    if (cur == null) return;
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(cur)) cur[Number(last)] = value;
  else cur[last] = value;
}

export function applyAnimJSON(data) {
  if (!data || typeof data !== 'object') throw new Error('Neplatné nastavení');
  if (data.anim) {
    const next = structuredClone(ANIM_DEFAULT);
    merge(next, data.anim);
    ANIM.heavy = next.heavy;
    ANIM.light = next.light;
    ANIM.shared = next.shared;
    ANIM.keys = next.keys;
    return;
  }
  if (data.changed) {
    for (const [path, value] of Object.entries(data.changed)) setAnimPath(path, value);
    return;
  }
  throw new Error('JSON musí obsahovat anim nebo changed');
}

function merge(dst, src) {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object') merge(dst[k], v);
    else dst[k] = structuredClone(v);
  }
}

// Catmull-Rom on a looping 0..1 timeline. C1 and no pops at the loop point.
export function sampleKeys(keys, t, field) {
  if (!keys || !keys.length) return 0;
  const u = ((t % 1) + 1) % 1;
  const n = keys.length;
  let i = 0;
  while (i < n - 1 && keys[i + 1].t < u) i++;
  const k1 = keys[i];
  const k2 = keys[Math.min(n - 1, i + 1)];
  const span = Math.max(1e-4, (k2.t - k1.t) || 1);
  const q = Math.min(1, Math.max(0, (u - k1.t) / span));
  const k0 = keys[(i - 1 + n) % n];
  const k3 = keys[(i + 2) % n];
  const p0 = k0[field] ?? 0, p1 = k1[field] ?? 0, p2 = k2[field] ?? 0, p3 = k3[field] ?? 0;
  const q2 = q * q, q3 = q2 * q;
  return 0.5 * ((2 * p1) + (-p0 + p2) * q + (2 * p0 - 5 * p1 + 4 * p2 - p3) * q2 + (-p0 + 3 * p1 - 3 * p2 + p3) * q3);
}
