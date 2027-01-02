import {
  FALL_BASE_DAMAGE,
  FALL_DROP_DAMAGE_PER_LEVEL,
  FALL_RUN_BONUS_DAMAGE,
  FALL_RUN_DISPLACE_CHANCE,
  FALL_RUN_ROTATE_CHANCE,
  FALL_WALK_ROTATE_CHANCE,
  MAX_CLIMB,
  SLIP_IMPACT_DAMAGE,
  SLIP_RUN_DISPLACE_CHANCE,
  SLIP_SLOPE_DISPLACE_BONUS,
  SLIP_TURN_CHANCE,
  SLIP_WATER_DISPLACE_BONUS,
} from '../data/rules.js';
import { DIRS, dirVec, hexToWorld, key, nearestDir } from '../core/hex.js';
import { H, passable } from '../core/world.js';

// Deterministic FNV-1a 32-bit hash over situation parameters (no frame timing / Date.now).
export function hashSeed(parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = String(p ?? '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Deterministic Mulberry32 PRNG returning [0, 1).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveMomentum(momentumDir, fromHex, toHex, facing, gait) {
  if (momentumDir && (Math.abs(momentumDir.x || 0) > 1e-4 || Math.abs(momentumDir.z || 0) > 1e-4)) {
    const len = Math.hypot(momentumDir.x, momentumDir.z);
    return { x: momentumDir.x / len, z: momentumDir.z / len };
  }
  if (fromHex && toHex && (fromHex.q !== toHex.q || fromHex.r !== toHex.r)) {
    const pa = hexToWorld(fromHex.q, fromHex.r);
    const pb = hexToWorld(toHex.q, toHex.r);
    const dx = pb.x - pa.x, dz = pb.z - pa.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) return { x: dx / len, z: dz / len };
  }
  const v = dirVec(facing || 0);
  if (gait === 'back') return { x: -v.x, z: -v.z };
  return { x: v.x, z: v.z };
}

function isHexOccupied(h, occupied) {
  if (!h || !occupied) return false;
  if (typeof occupied === 'function') return !!occupied(h);
  if (occupied instanceof Set) return occupied.has(key(h.q, h.r));
  return false;
}

// Roll the full slip/fall outcome up front using a deterministic seeded RNG.
// Side-landing armor rule: front fall -> 100% front armor; back fall -> 100% rear armor;
// side fall -> 50/50 split between front and rear armor (odd point to front).
export function rollSlipOutcome(params = {}) {
  const outcome = params.outcome === 'fall' ? 'fall' : 'slip';
  const fromHex = params.fromHex || null;
  const toHex = params.toHex || null;
  const facing = ((params.facing ?? 0) % 6 + 6) % 6;
  const mode = params.mode || 'walk';
  const gait = params.gait || mode || 'walk';
  const speed = Number(params.speed ?? 0);
  const slipFoot = params.slipFoot === 1 ? 1 : 0;
  const dmgLeg = params.dmgLeg ?? -1; // -1 healthy, 0 left damaged (+X), 1 right damaged (-X)
  const kind = params.kind === 'light' ? 'light' : 'heavy';
  const turn = params.turn ?? 1;
  const terrain = params.terrain || toHex?.t || 'plain';
  const slope = (fromHex && toHex) ? (toHex.e - fromHex.e) : 0;

  const mom = resolveMomentum(params.momentumDir, fromHex, toHex, facing, gait);
  const dispDir = nearestDir(Math.atan2(mom.x, mom.z));

  const seed = params.seed != null
    ? (params.seed >>> 0)
    : hashSeed([
        turn,
        fromHex ? fromHex.q : 'x', fromHex ? fromHex.r : 'x',
        toHex ? toHex.q : 'x', toHex ? toHex.r : 'x',
        facing, mode, gait, terrain, slope, slipFoot, dmgLeg, kind,
        Math.round(speed * 10), outcome,
      ]);
  const rng = mulberry32(seed);

  const isFast = mode === 'run' || mode === 'jump' || gait === 'run' || gait === 'jump';
  const canDisplace = gait === 'run' || gait === 'jump';
  let displaceChance = 0;
  if (canDisplace) {
    displaceChance = outcome === 'fall' ? FALL_RUN_DISPLACE_CHANCE : SLIP_RUN_DISPLACE_CHANCE;
    if (slope < 0) displaceChance += SLIP_SLOPE_DISPLACE_BONUS;
    if (terrain === 'water') displaceChance += SLIP_WATER_DISPLACE_BONUS;
    displaceChance = Math.max(0, Math.min(0.95, displaceChance));
  }

  const dispRoll = rng();
  const wantsDisplace = canDisplace && !!(params.forceDisplace || params.forceBlocked || dispRoll < displaceChance);

  let finalHex = toHex;
  let displaced = false;
  let blocked = false;
  let blockedHex = null;
  let blockedReason = null;
  let dropLevels = 0;

  if (wantsDisplace) {
    if (toHex) {
      const [dq, dr] = DIRS[dispDir];
      const cand = H(toHex.q + dq, toHex.r + dr);
      if (params.forceBlocked) {
        blocked = true;
        blockedHex = cand || null;
        blockedReason = 'obstacle';
      } else if (!cand) {
        blocked = true;
        blockedReason = 'edge';
      } else if (!passable(cand)) {
        blocked = true;
        blockedHex = cand;
        blockedReason = 'impassable';
      } else if (cand.e - toHex.e > MAX_CLIMB) {
        blocked = true;
        blockedHex = cand;
        blockedReason = 'high';
      } else if (isHexOccupied(cand, params.occupied)) {
        blocked = true;
        blockedHex = cand;
        blockedReason = 'occupied';
      } else {
        finalHex = cand;
        displaced = true;
        dropLevels = Math.max(0, toHex.e - cand.e);
      }
    } else {
      // Lab mode without a hex grid: honor forceBlocked / forceDisplace directly.
      if (params.forceBlocked) {
        blocked = true;
        blockedReason = 'obstacle';
      } else {
        displaced = true;
      }
    }
  }

  // Rotation roll: nearest of the 6 hex facings; unchanged if no rotation rolled.
  let facingDelta = 0;
  const rotRoll = rng();
  const magRoll = rng();
  const signRoll = rng();
  // Positive facingDelta = clockwise (DIRS order).
  const defaultSign = dmgLeg === 0 ? -1 : dmgLeg === 1 ? 1 : (slipFoot === 0 ? -1 : 1);
  const rotSign = signRoll < 0.65 ? defaultSign : -defaultSign;

  if (outcome === 'slip') {
    if (rotRoll < SLIP_TURN_CHANCE) facingDelta = rotSign; // at most ±60°
  } else if (isFast) {
    if (rotRoll < FALL_RUN_ROTATE_CHANCE) {
      const mag = magRoll < 0.45 ? 1 : magRoll < 0.80 ? 2 : 3; // 60°, 120°, or 180°
      facingDelta = mag === 3 ? 3 : rotSign * mag;
    }
  } else {
    if (rotRoll < FALL_WALK_ROTATE_CHANCE) {
      const mag = magRoll < 0.75 ? 1 : 2; // 60° or 120°
      facingDelta = rotSign * mag;
    }
  }
  const finalFacing = ((facing + facingDelta) % 6 + 6) % 6;

  // Landing side & roll sign.
  // In model space (+Z forward, +X left), root.rotation.z > 0 tilts +Y toward -X (pilot's right),
  // and root.rotation.z < 0 tilts +Y toward +X (pilot's left).
  // So left leg damaged (dmgLeg === 0) falls left -> fallSide = -1; right leg damaged (dmgLeg === 1) -> fallSide = +1.
  let landingSide = params.forceLandingSide || null;
  let fallSide = dmgLeg === 0 ? -1 : dmgLeg === 1 ? 1 : (slipFoot === 0 ? -1 : 1);
  const sideRoll = rng();
  if (!landingSide) {
    if (dmgLeg >= 0) {
      landingSide = 'side';
      fallSide = dmgLeg === 0 ? -1 : 1;
    } else if (gait === 'back') {
      landingSide = sideRoll < 0.80 ? 'back' : 'side';
    } else if (gait === 'strafe' || gait === 'arc') {
      landingSide = sideRoll < 0.75 ? 'side' : sideRoll < 0.90 ? 'front' : 'back';
    } else if (isFast) {
      landingSide = sideRoll < 0.55 ? 'front' : sideRoll < 0.90 ? 'side' : 'back';
    } else if (gait === 'walk') {
      landingSide = sideRoll < 0.45 ? 'back' : sideRoll < 0.80 ? 'side' : 'front';
    } else {
      landingSide = sideRoll < 0.55 ? 'side' : sideRoll < 0.85 ? 'back' : 'front';
    }
  }
  if (dmgLeg < 0 && rng() < 0.35) fallSide = -fallSide;

  // Damage calculation & armor allocation.
  const base = outcome === 'fall'
    ? (FALL_BASE_DAMAGE[kind] || 6) + (isFast ? FALL_RUN_BONUS_DAMAGE : 0)
    : 0;
  const fallDrop = dropLevels > 0 ? dropLevels * FALL_DROP_DAMAGE_PER_LEVEL : 0;
  const impact = blocked ? (SLIP_IMPACT_DAMAGE[kind] || 5) : 0;
  const total = base + fallDrop + impact;

  let front = 0, rear = 0;
  if (total > 0) {
    if (outcome === 'fall') {
      if (landingSide === 'front') front = total;
      else if (landingSide === 'back') rear = total;
      else {
        front = Math.ceil(total / 2);
        rear = Math.floor(total / 2);
      }
    } else {
      // Blocked slip impact: allocate by travel direction.
      if (gait === 'back') rear = total;
      else if (gait === 'strafe') {
        front = Math.ceil(total / 2);
        rear = Math.floor(total / 2);
      } else front = total;
    }
  }

  return {
    seed,
    outcome,
    fromHex: toHex,
    finalHex,
    dispDir,
    momentumDir: mom,
    displaced,
    blocked,
    blockedHex,
    blockedReason,
    dropLevels,
    finalFacing,
    facingDelta,
    landingSide,
    fallSide,
    damage: { base, fallDrop, impact, total, front, rear },
  };
}
