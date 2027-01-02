import { MODES, RESTART_BP, TURN_BP } from '../data/rules.js';
import { DIR_NAMES, dirAngle, dirBetween, hexDist, hexToWorld, key, nearestDir, shortAngle } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, budget, canAct, damagedLeg, facingLocked, remaining, resetArmor, turnSteps } from '../core/state.js';
import { H, topY } from '../core/world.js';
import { TERRAIN } from '../data/rules.js';
import { facingTurnCost, planRouteCut, plannedFinalFacing, routeEndFacing, routeFacingOptions, routeTotalCost } from '../rules/movement.js';
import { applyTurnCooling, manualShutdown, shutdownMessage } from '../rules/heat.js';
import { addHeat } from '../rules/heat.js';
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
    S.preview = h; S.endFacing = null; rt.arrived = false; rt.refreshOverlays(); return;
  }
  if (S.facePreview != null) { S.facePreview = null; S.log = 'Náhled natočení zrušen.'; rt.refreshOverlays(); return; }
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
  return Math.max(0, budget() - S.spent);
}

export function cancelRoute() {
  if (S.facePreview != null) { S.facePreview = null; S.log = 'Náhled natočení zrušen.'; rt.refreshOverlays(); return; }
  if (!canAct()) return;
  S.preview = null; S.waypoints = []; S.log = 'Trasa zrušena.'; rt.refreshOverlays();
}

export function setFacing(i) {
  if (S.busy || !canAct()) return;
  if (facingLocked()) { S.log = 'Po běhu je natočení nohou zamčené do konce tahu. Trup lze otočit o ±60°.'; rt.refreshOverlays(); return; }
  // While a route is previewed, the arrow only chooses the facing at the end of the move.
  if (S.preview) {
    // The end-facing arrow picks the cheapest route that ends in this facing
    // (forward walk, sidestep / hold, reverse arc, or arrival plus an allowed in-place turn).
    if (S.mode === 'walk' || S.mode === 'run') {
      const route = planRouteCut(S.preview, null);
      const opts = route.facingOptions || routeFacingOptions(route);
      const o = opts.get(i);
      if (!o) {
        S.log = damagedLeg() >= 0 ? 'S poškozenou nohou se tímto směrem natočit nelze.' : 'Tímto směrem se na cílovém hexu natočit nelze.';
        rt.refreshOverlays(); return;
      }
      if (o.cost > remaining()) { S.log = 'Na toto konečné natočení nezbývá dost BP.'; rt.refreshOverlays(); return; }
      const def = route.defaultFacing;
      S.endFacing = i === def ? null : i;
      const style = o.turnCost > 0 ? 'po přesunu otočením na místě' : o.gait === 'rev' ? 'couváním po oblouku' : o.gait === 'hold' ? 's drženým natočením (úkrok/couvání)' : 'chůzí vpřed';
      S.log = 'Konečné natočení ' + DIR_NAMES[i] + ' ' + style + ': ' + o.cost + ' BP.';
      rt.refreshOverlays();
      return;
    }
    const route = planRouteCut(S.preview);
    const base = plannedFinalFacing(route);
    const cost = facingTurnCost(base, i);
    const total = route.cost + (isFinite(cost) ? cost : 99);
    if (!isFinite(cost)) { S.log = damagedLeg() >= 0 ? 'S poškozenou nohou se tímto směrem natočit nelze.' : 'Na toto konečné natočení nezbývá dost BP.'; rt.refreshOverlays(); return; }
    if (total > remaining()) { S.log = 'Na toto konečné natočení nezbývá dost BP.'; rt.refreshOverlays(); return; }
    S.endFacing = i === base ? null : i;
    S.log = S.endFacing == null ? 'Konečné natočení podle posledního kroku, bez příplatku.' : 'Konečné natočení navíc ' + cost + ' BP.';
    rt.refreshOverlays();
    return;
  }
  if (i === S.facing && Math.abs(shortAngle(dirAngle(i) - rt.mech.root.rotation.y)) < 0.01) return;
  const cost = facingTurnCost(S.facing, i);
  if (!isFinite(cost)) { S.log = 'S poškozenou nohou se nelze otáčet na poškozenou stranu.'; rt.refreshOverlays(); return; }
  const steps = turnSteps(S.facing, i);
  if (cost > remaining()) { S.log = 'Na otočení nezbývá dost BP (' + cost + ' BP).'; rt.refreshOverlays(); return; }
  if (S.facePreview !== i) {
    S.facePreview = i;
    S.log = 'Náhled natočení: −' + cost + ' BP, zbývá ' + (remaining() - cost) + ' BP. Druhé klepnutí potvrdí.';
    rt.refreshOverlays();
    return;
  }
  S.facePreview = null;
  S.spent += cost;
  addHeat(cost * MODES.walk.heat);
  // A paid turn in place locks the mode to walk.
  S.lockedMode = 'walk';
  S.mode = 'walk';
  S.facing = i;
  queueTurn(dirAngle(i), i, true);
  S.busy = true;
  S.log = 'Otočení o ' + (steps * 60) + '° stojí ' + cost + ' BP. Režim je zamčen na chůzi.';
  if (S.heat >= 100) { S.shutdown = true; S.shutNext = true; S.manualShut = false; }
  rt.refreshOverlays();
}

export function shutReactor() {
  if (!manualShutdown()) {
    S.log = S.movedKind === 'run' || S.movedKind === 'jump'
      ? 'Reaktor lze odstavit jen po stání nebo chůzi, ne po běhu ani skoku.'
      : 'Reaktor teď nelze odstavit.';
    rt.refreshOverlays();
    return;
  }
  rt.refreshOverlays();
}

export function restartReactor() {
  if (!S.manualShut || S.shutNext || S.busy || S.fallen || S.heat >= 100) return;
  if (S.turn <= S.manualShutTurn) { S.log = 'Reaktor lze nahodit až v příštím tahu.'; rt.refreshOverlays(); return; }
  if (remaining() < RESTART_BP) { S.log = 'Na nahození reaktoru nezbývá dost BP.'; rt.refreshOverlays(); return; }
  S.spent += RESTART_BP;
  S.manualShut = false;
  S.shutdown = false;
  S.restartPenalty = true;
  S.restartedTurn = true;
  S.lockedMode = null;
  rt.restartJolt = 0.45;
  S.log = 'Reaktor nahozen (' + RESTART_BP + ' BP). Přesnost tento tah navíc −10 %. Skok tento tah nelze.';
  rt.refreshOverlays();
}

export function stayShut() {
  if (!S.manualShut || S.busy) return;
  S.log = 'Reaktor zůstává vypnutý. Ukonči tah tlačítkem Nový tah; chlazení bude znovu vyšší.';
  rt.refreshOverlays();
}

export function confirmMove() {
  if (!S.preview || S.busy || !canAct()) return;
  const route = planRouteCut(S.preview);
  const total = routeTotalCost(route);
  if (!route.ok || total > remainingSafe() || !route.entries.length) return;
  const endFacing = S.endFacing;
  const chosen = route.chosen && !route.cut ? route.chosen : null;
  // Only an in-place turn that the chosen route actually needs is queued after the move.
  const pendingTurn = chosen ? (chosen.turnCost > 0 ? chosen.facing : null) : endFacing;
  S.preview = null; S.waypoints = []; S.endFacing = null;
  rt.arrived = false; S.facingMode = false;
  S.busy = true;
  S.lockedMode = S.mode;
  rt.pendingEndFacing = pendingTurn;
  const mode = S.mode;
  const hold = mode === 'walk' && S.holdFacing;
  rt.moveCtx = { mode, cost: 0, heatAdd: 0, hexes: 0, stopped: null, last: null };
  rt.lastStep = null;
  for (const en of route.entries) {
    if (en.jump) {
      const pa = hexToWorld(en.from.q, en.from.r), pb = hexToWorld(en.to.q, en.to.r);
      const ang = Math.atan2(pb.x - pa.x, pb.z - pa.z);
      queueTurn(ang, nearestDir(ang), false);
      rt.anims.push({ type: 'jump', a: en.from, b: en.to, t: 0, dur: 0.9 + hexDist(en.from, en.to) * 0.25 });
    } else {
      // First step, or a move after stopping: turn in place to the step direction, then walk.
      // Later direction changes on the same path stay on the visual arc. Hold-facing skips the turn.
      const firstStyle = en.style || (hold ? 'hold' : 'fwd');
      if (firstStyle === 'fwd' && !hold || firstStyle === 'fwd' && en.style) {
        if (rt.anims.every(an => an.type !== 'step')) {
          const dir = dirBetween(en.from, en.to);
          if (dir !== S.facing) queueTurn(dirAngle(dir), dir, false);
        }
      }
      if (en.pivotCost > 0) queueTurn(dirAngle(en.pivotFacing), en.pivotFacing, false);
      const style = en.style || (hold ? 'hold' : 'fwd');
      const stepHold = style === 'hold' || style === 'rev' ? true : (en.style ? false : hold);
      rt.anims.push({ type: 'step', a: en.from, b: en.to, t: 0, dir: dirBetween(en.from, en.to), run: mode === 'run', hold: stepHold, reverse: style === 'rev', afterPivot: en.pivotCost > 0 });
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
  S.restartPenalty = false;
  S.restartedTurn = false;
  S.endFacing = null;
  S.facePreview = null;
  const wasManual = S.manualShut && !S.shutNext;
  const forced = S.shutNext || S.heat >= 100;
  if (forced) {
    S.shutdown = true;
    S.manualShut = false;
    S.shutNext = false;
  } else if (wasManual) {
    S.shutdown = true;
    S.manualShut = true;
    S.shutNext = false;
  } else {
    S.shutdown = false;
    S.manualShut = false;
    S.shutNext = false;
  }
  S.preview = null; S.waypoints = []; rt.arrived = false; S.facingMode = false;
  if (forced) S.log = 'Mech je ' + (S.heat >= 100 ? 'stále přehřátý a vypnutý' : 'vypnutý kvůli přehřátí') + ' a tento tah vynechá. Chlazení −' + cool + ' %.';
  else if (wasManual) S.log = 'Reaktor zůstal odstavený. Chlazení −' + cool + ' %. Můžeš nahodit reaktor za 2 BP, nebo nechat vypnutý.';
  else S.log = 'Nový tah. Chlazení −' + cool + ' %.';
  if (S.fallen) S.log += ' ' + (S.shutdown ? 'Mech leží po pádu.' : fallenMessage());
  rt.refreshOverlays();
}

export function switchKind(kind) {
  if (S.busy) return;
  S.kind = kind; resetArmor(kind); spawnMech(S.kind);
  releaseFeet();
  placeMechAt(H(S.pos.q, S.pos.r));
  rt.mech.root.rotation.y = dirAngle(S.facing);
  rt.refreshOverlays();
}

export { topY };
