import { MODES } from '../data/rules.js';
import { dirAngle, dirBetween, hexDist, hexToWorld, key, nearestDir, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, canAct, facingLocked } from '../core/state.js';
import { H, topY } from '../core/world.js';
import { TERRAIN } from '../data/rules.js';
import { planRouteCut } from '../rules/movement.js';
import { applyTurnCooling, shutdownMessage } from '../rules/heat.js';
import { fallenMessage } from '../rules/falls.js';
import { queueTurn } from '../anim/queue.js';
import { releaseFeet } from '../anim/feet.js';
import { placeMechAt, spawnMech } from '../render/mech.js';

export function handleTap(cx, cy, shift, pick) {
  if (S.busy) return;
  const p = pick(cx, cy);
  if (p.arrow !== undefined) { setFacing(p.arrow); return; }
  const h = p.hex;
  if (!h) return;
  if (S.shutdown) { S.log = shutdownMessage() + ' Začni nový tah.'; rt.refreshOverlays(); return; }
  if (S.fallen) { S.log = fallenMessage(); rt.refreshOverlays(); return; }
  const k = key(h.q, h.r);
  if (S.preview === h) {
    if (shift) { addWaypoint(); return; }
    confirmMove(); return;
  }
  if (rt.reach.has(k)) {
    if (shift) { S.preview = h; addWaypoint(); return; }
    S.preview = h; rt.arrived = false; rt.refreshOverlays(); return;
  }
  // tap elsewhere: clear preview, keep waypoints
  S.preview = null;
  const t = TERRAIN[h.t];
  S.log = t.name + ', výška ' + h.e + ' – mimo dosah v tomto režimu.';
  rt.refreshOverlays();
}

export function addWaypoint() {
  if (!canAct() || !S.preview || S.mode === 'jump') return;
  const route = planRouteCut(S.preview);
  if (route.cut) { S.log = 'Přes testovací pole nelze vést průchozí bod – pohyb se na něm zastaví.'; rt.refreshOverlays(); return; }
  if (!route.ok || route.cost > remainingSafe()) return;
  if (S.preview !== H(S.pos.q, S.pos.r)) S.waypoints.push(S.preview);
  S.preview = null;
  S.log = 'Průchozí bod přidán. Vyber další hex trasy.';
  rt.refreshOverlays();
}

function remainingSafe() {
  return Math.max(0, MODES[S.mode].mp - S.spent);
}

export function cancelRoute() { if (!canAct()) return; S.preview = null; S.waypoints = []; S.log = 'Trasa zrušena.'; rt.refreshOverlays(); }

export function setFacing(i) {
  if (S.busy || !canAct()) return;
  if (facingLocked()) { S.log = 'Po běhu je natočení nohou zamčené do konce tahu. Trup lze otočit o ±60°.'; rt.refreshOverlays(); return; }
  if (i === S.facing && Math.abs(shortAngle(dirAngle(i) - rt.mech.root.rotation.y)) < 0.01) return;
  S.facing = i;
  queueTurn(dirAngle(i), i, true);
  S.busy = true; rt.refreshOverlays();
}

export function confirmMove() {
  if (!S.preview || S.busy || !canAct()) return;
  const route = planRouteCut(S.preview);
  if (!route.ok || route.cost > remainingSafe() || !route.entries.length) return;
  S.preview = null; S.waypoints = [];
  rt.arrived = false; S.facingMode = false;
  S.busy = true;
  S.lockedMode = S.mode;
  const mode = S.mode;
  const hold = mode === 'walk' && S.holdFacing;
  rt.moveCtx = { mode, cost: 0, heatAdd: 0, hexes: 0, stopped: null, last: null };
  for (const en of route.entries) {
    if (en.jump) {
      const pa = hexToWorld(en.from.q, en.from.r), pb = hexToWorld(en.to.q, en.to.r);
      const ang = Math.atan2(pb.x - pa.x, pb.z - pa.z);
      queueTurn(ang, nearestDir(ang), false);
      rt.anims.push({ type: 'jump', a: en.from, b: en.to, t: 0, dur: 0.9 + hexDist(en.from, en.to) * 0.25 });
    } else {
      if (!hold) queueTurn(dirAngle(en.dir ?? dirBetween(en.from, en.to)), dirBetween(en.from, en.to), false);
      rt.anims.push({ type: 'step', a: en.from, b: en.to, t: 0, dir: dirBetween(en.from, en.to), run: mode === 'run', hold });
    }
    rt.anims.push({ type: 'arrive', en, mode });
  }
  rt.anims.push({ type: 'settle', t: 0, dur: 0.25 });
  rt.refreshOverlays();
}

export function newTurn() {
  if (S.busy) return;
  S.turn++;
  const cool = applyTurnCooling();
  S.spent = 0; S.moved = null;
  S.lockedMode = null; S.hexesMoved = 0; S.movedKind = null;
  const wasShut = S.shutdown;
  S.shutdown = S.shutNext || S.heat >= 100;
  S.shutNext = false;
  S.preview = null; S.waypoints = []; rt.arrived = false; S.facingMode = false;
  S.log = S.shutdown ? 'Mech je ' + (S.heat >= 100 ? 'stále přehřátý a vypnutý' : 'vypnutý kvůli přehřátí') + ' a tento tah vynechá. Chlazení −' + cool + ' %.'
    : (wasShut ? 'Mech se ochladil a znovu zapnul. Chlazení −' + cool + ' %.' : 'Nový tah. Chlazení −' + cool + ' %.');
  if (S.fallen) S.log += ' ' + (S.shutdown ? 'Mech leží po pádu.' : fallenMessage());
  rt.refreshOverlays();
}

export function switchKind(kind) {
  if (S.busy) return;
  S.kind = kind; spawnMech(S.kind);
  releaseFeet();
  placeMechAt(H(S.pos.q, S.pos.r));
  rt.mech.root.rotation.y = dirAngle(S.facing);
  rt.refreshOverlays();
}

export { topY };
