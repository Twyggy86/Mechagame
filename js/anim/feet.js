import * as THREE from 'three';
import { ANIM } from '../data/anim-config.js';
import { MECH_SCALE, mechTime } from '../data/rules.js';
import { shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, legDmgIndex } from '../core/state.js';
import { LIMP_THRESHOLD } from '../data/rules.js';

function Sleg(idx) {
  const side = rt.mech.legs[idx].side;
  const d = S.legDmg[legDmgIndex(side)];
  return d >= LIMP_THRESHOLD && d < 100;
}
import { groundAt } from '../core/world.js';

export const smooth = u => u * u * (3 - 2 * u);

export function restFootWorld(idx, yaw, out = new THREE.Vector3()) {
  const L = rt.mech.legs[idx];
  const lx = L.hip.position.x * MECH_SCALE, lz = L.A[1] * MECH_SCALE;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // three.js rotation.y: x' = x cos + z sin, z' = -x sin + z cos
  out.set(rt.mech.root.position.x + lx * c + lz * s, 0, rt.mech.root.position.z - lx * s + lz * c);
  out.y = groundAt(out.x, out.z) + L.ankleH * MECH_SCALE;
  return out;
}

export function captureFeet() {
  const yaw = rt.mech.root.rotation.y;
  rt.footCtl = [0, 1].map(i => ({ pos: restFootWorld(i, yaw), yaw, pitch: 0 }));
}

export function releaseFeet() { rt.footCtl = [null, null]; }

// plan a shuffle: alternating steps, ~one step per 30° (a pair per 60°)
export function planShuffle(a) {
  a.from = rt.mech.root.rotation.y;
  a.delta = shortAngle(a.to - a.from);
  // normalise 'to' so the interpolation ends exactly at an equivalent angle
  a.toN = a.from + a.delta;
  const mag = Math.abs(a.delta);
  a.n = mag < 0.03 ? 0 : Math.max(2, Math.ceil(mag / (Math.PI / 6) - 1e-6));
  const limp = Sleg(0) ? 0 : Sleg(1) ? 1 : -1;
  a.limp = limp;
  a.dur = mechTime(Math.max(0.25, a.n * 0.17) * (limp >= 0 ? ANIM.shared.limpShuffle : 1));
  a.steps = [];
  captureFeet();
  // which foot starts: the one on the outside of the turn is fine; alternate
  // While limping, only the healthy leg steps. The damaged foot stays on the ground and is dragged.
  const first = a.delta > 0 ? 1 : 0;
  const healthy = limp >= 0 ? 1 - limp : -1;
  for (let k = 0; k < a.n; k++) {
    const leg = healthy >= 0 ? healthy : (first + k) % 2;
    const landYaw = k >= a.n - 2 ? a.toN : a.from + a.delta * ((k + 1) / a.n);
    a.steps.push({ leg, t0: k / a.n, t1: (k + 1) / a.n, landYaw, start: null, land: null });
  }
  a.planned = true;
}

export function updateShuffle(a, u) {
  const e = smooth(u);
  rt.mech.root.rotation.y = a.from + a.delta * e;
  for (const st of a.steps) {
    const f = rt.footCtl[st.leg];
    if (u < st.t0) continue;
    if (!st.start) { st.start = f.pos.clone(); st.startYaw = f.yaw; st.land = restFootWorld(st.leg, st.landYaw); }
    if (u >= st.t1) {
      // replanted: fixed in the world
      f.pos.copy(restFootWorld(st.leg, st.landYaw, st.land));
      f.yaw = st.landYaw; f.pitch = 0;
    } else {
      const q = (u - st.t0) / (st.t1 - st.t0);
      const sq = smooth(q);
      f.pos.copy(st.start).lerp(st.land, sq);
      const lift = Math.sin(Math.PI * q);
      f.pos.y = st.start.y + (st.land.y - st.start.y) * sq + ANIM.shared.shuffleLift * MECH_SCALE * lift * lift;
      f.yaw = st.startYaw + shortAngle(st.landYaw - st.startYaw) * sq;
      f.pitch = -0.12 * Math.sin(Math.PI * q);
    }
  }
  if (a.limp >= 0) updateLimpTurn(a, u);
}

// Limp turn: unload, healthy sideways step with body rotation, transfer, damaged slide, settle.
function updateLimpTurn(a, u) {
  const damaged = a.limp;
  const healthy = 1 - damaged;
  const A = ANIM.shared;
  const parts = [
    Math.max(0.05, A.limpUnloadSec ?? 0.28),
    Math.max(0.05, A.limpHealthyStepSec ?? 0.42),
    Math.max(0.05, A.limpTransferSec ?? 0.38),
    Math.max(0.05, A.limpDragSec ?? 0.55),
    Math.max(0.05, A.limpSettleSec ?? 0.36),
  ];
  const sum = parts.reduce((x, y) => x + y, 0);
  const b1 = parts[0] / sum;
  const b2 = b1 + parts[1] / sum;
  const b3 = b2 + parts[2] / sum;
  const b4 = b3 + parts[3] / sum;
  let phase = 'settle';
  if (u < b1) phase = 'unload';
  else if (u < b2) phase = 'healthy';
  else if (u < b3) phase = 'transfer';
  else if (u < b4) phase = 'drag';
  rt.limpPhase = phase;
  rt.limpTurnPhase = phase;
  rt.limpTurnU = u;
  rt.limpTurnBounds = [b1, b2, b3, b4];

  // Body rotates only while the healthy leg makes the sideways step.
  let yawU = 0;
  if (u >= b2) yawU = 1;
  else if (u > b1) yawU = smooth((u - b1) / Math.max(1e-4, b2 - b1));
  rt.mech.root.rotation.y = a.from + a.delta * yawU;

  const hf = rt.footCtl[healthy];
  const df = rt.footCtl[damaged];
  if (!a.limpTurn) {
    a.limpTurn = {
      h0: hf.pos.clone(), hYaw0: hf.yaw,
      d0: df.pos.clone(), dYaw0: df.yaw,
    };
  }
  const T = a.limpTurn;
  const hLand = restFootWorld(healthy, a.toN);
  const dLand = restFootWorld(damaged, a.toN);

  if (u < b1) {
    hf.pos.copy(T.h0); df.pos.copy(T.d0);
  } else if (u < b2) {
    const q = smooth((u - b1) / Math.max(1e-4, b2 - b1));
    hf.pos.copy(T.h0).lerp(hLand, q);
    const lift = Math.sin(Math.PI * ((u - b1) / Math.max(1e-4, b2 - b1)));
    hf.pos.y = T.h0.y + (hLand.y - T.h0.y) * q + ANIM.shared.shuffleLift * MECH_SCALE * lift * lift;
    hf.yaw = T.hYaw0 + shortAngle(a.toN - T.hYaw0) * q;
    df.pos.copy(T.d0);
    df.pos.y = groundAt(df.pos.x, df.pos.z) + rt.mech.legs[damaged].ankleH * MECH_SCALE;
  } else {
    hf.pos.copy(hLand);
    hf.yaw = a.toN;
    if (u < b3) {
      df.pos.copy(T.d0);
    } else if (u < b4) {
      const q = smooth((u - b3) / Math.max(1e-4, b4 - b3));
      df.pos.copy(T.d0).lerp(dLand, q);
      rt.limpDrag = true;
    } else {
      df.pos.copy(dLand);
    }
    df.pos.y = groundAt(df.pos.x, df.pos.z) + rt.mech.legs[damaged].ankleH * MECH_SCALE;
    df.yaw = a.toN;
  }
  df.pitch = 0;
  hf.pitch = 0;
  if (phase !== 'drag') rt.limpDrag = false;
}
