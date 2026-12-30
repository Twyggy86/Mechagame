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
  heavy: { amp: 0.11, runAmp: 0.16, turnAmp: 0.06, backAmp: 0.07, crouch: 0.10, roll: 0.032, armLag: 0.14, shake: 0.045, leanWalk: 0.062, leanRun: 0.12, leanBack: 0.028, leanRate: 4.2, stride: 1.05, stepLift: 0.40, slipTempo: 0.84, slipDrop: 0.34, slipShake: 0.08, slipStagger: 0.42, slipFlail: 0.32 },
  light: { amp: 0.07, runAmp: 0.11, turnAmp: 0.04, backAmp: 0.045, crouch: 0.07, roll: 0.024, armLag: 0.08, shake: 0, leanWalk: 0.055, leanRun: 0.11, leanBack: 0.024, leanRate: 8.5, stride: 1.35, stepLift: 0.46, slipTempo: 1.22, slipDrop: 0.22, slipShake: 0.03, slipStagger: 0.28, slipFlail: 0.55 },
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
      terrain: { plain: 1, water: 1.38, rubble: 0.78, forest: 0.9 },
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
    shuffleLift: 0.26,
    sparkSize: 0.05,
    sparkCap: 28,
    wispCap: 8,
    lateral: 0.05,
    armSwing: 0.10,
    jumpLift: 0.35,
    steps: {
      strideTol: 0.15,
      closeDur: 0.38,
      startDur: 0.28,
      halfStep: 0.5,
      weightShift: 0.08,
      weightDip: 0.04,
      midLead: 0.08,
      swingLift: 0.28,
      edgeNudge: 0.42,
      edgeRise: 0.28,
      printY: 0.04,
      pulseSpeed: 1.35,
      pulseWidth: 0.22,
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
