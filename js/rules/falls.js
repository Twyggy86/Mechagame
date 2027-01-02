import {
  HEAT_MAX, HEAT_WARN, JUMP_RISK, LIMP_RISK, LIMP_THRESHOLD, MODES, RISK_DOWNHILL, RISK_FALL_FRACTION, RISK_LIGHT, RISK_OVERHEAT, RUN_RISK, STAND_HEAT, TERRAIN,
} from '../data/rules.js';
import { ANIM } from '../data/anim-config.js';
import { DIR_NAMES, dirAngle, hexToWorld, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, applyArmorDamage, budget, damagedLeg, remaining, standCost } from '../core/state.js';
import { testKind } from '../core/world.js';
import { addHeat, triggerShutdown } from './heat.js';
import { rollSlipOutcome } from './slip-outcome.js';

export { rollSlipOutcome };

export function setRoll(v) { rt.forcedRoll = v; }

export function riskRoll() { return rt.forcedRoll !== null ? rt.forcedRoll : Math.random() * 100; }

// risk in % for entering hex `to` from `from` in `mode`; 0 = no roll
export function riskChance(from, to, mode, heat) {
  if (testKind(to)) return 100;
  let base = 0;
  if (mode === 'run') {
    base = RUN_RISK[to.t] || 0;
    if (to.e < from.e) base += RISK_DOWNHILL;
  } else if (mode === 'jump') {
    base = JUMP_RISK[to.t] || 0;
  }
  if (S.legDmg.some(d => d >= LIMP_THRESHOLD && d < 100)) base += LIMP_RISK;
  if (base <= 0) return 0;
  if (heat > HEAT_WARN) base += RISK_OVERHEAT;
  if (S.kind === 'light') base -= RISK_LIGHT;
  return Math.max(0, base);
}

export function fallenMessage() {
  return 'Mech leží po pádu. Vstaň tlačítkem „Vstát“ (' + standCost() + ' BP, +5 % tepla), pak se můžeš hýbat se zbylými BP.';
}

export function computeRouteRisk(route) {
  rt.routeRisk.clear();
  if (!route || !S.preview || !route.entries) return;
  let heat = S.heat;
  for (const en of route.entries) {
    const ch = riskChance(en.from, en.to, S.mode, heat);
    heat = Math.min(HEAT_MAX, heat + en.cost * MODES[S.mode].heat);
    if (ch > 0) rt.routeRisk.set(key(en.to.q, en.to.r), ch);
  }
}

function detectEntryGait(mode, en) {
  if (mode === 'jump' || en?.jump) return 'jump';
  if (mode === 'run') return 'run';
  if (damagedLeg() >= 0) return 'limp';
  if (en?.style === 'rev') return 'back';
  if (en?.style === 'hold' || S.holdFacing) return rt.gaitStrafe ? 'strafe' : 'back';
  if (rt.arcActive) return 'arc';
  return 'walk';
}

function formatDamageLog(res) {
  const d = res.damage;
  if (!d || d.total <= 0) return '';
  const parts = [];
  if (d.base > 0) parts.push('pád ' + d.base);
  if (d.fallDrop > 0) parts.push('pád o ' + res.dropLevels + ' úr. +' + d.fallDrop);
  if (d.impact > 0) parts.push('náraz do překážky +' + d.impact);
  const armorParts = [];
  if (d.front > 0) armorParts.push('přední −' + d.front);
  if (d.rear > 0) armorParts.push('zadní −' + d.rear);
  return ' Poškození ' + d.total + ' (' + parts.join(', ') + '; pancíř ' + armorParts.join(', ') + ').';
}

const SIDE_CZ = { front: 'na břicho (přední pancíř)', back: 'na záda (zadní pancíř)', side: 'na bok' };
const BLOCK_CZ = {
  high: 'vysoký hex',
  impassable: 'neprůchodnou překážku',
  occupied: 'obsazený hex',
  edge: 'okraj mapy',
  obstacle: 'překážku',
};

// called when the mech has entered a hex
export function onArrive(a) {
  const en = a.en, mode = a.mode;
  S.pos = { q: en.to.q, r: en.to.r };
  S.spent += en.cost;
  const heatBefore = S.heat;
  S.heat = Math.min(HEAT_MAX, S.heat + en.cost * MODES[mode].heat);
  S.hexesMoved += en.hexes;
  S.movedKind = mode;
  rt.moveCtx.cost += en.cost; rt.moveCtx.hexes += en.hexes;

  let outcome = null;
  const tk = testKind(en.to);
  const chance = riskChance(en.from, en.to, mode, heatBefore);
  let roll = null;
  if (tk) outcome = tk;
  else if (chance > 0) {
    roll = riskRoll();
    if (roll < chance * RISK_FALL_FRACTION) outcome = 'fall';
    else if (roll < chance) outcome = 'slip';
  }
  if (outcome) {
    // Cancel remaining route and any pending end-facing turn.
    rt.anims.splice(0);
    rt.pendingEndFacing = null;
    S.spent = budget();
    rt.moveCtx.stopped = outcome;

    const gait = detectEntryGait(mode, en);
    const dmgLeg = damagedLeg();
    const slipFoot = (rt.landLeg === 0 || rt.landLeg === 1) ? rt.landLeg : 0;
    const speed = rt.rootVel && rt.rootVel.lengthSq() > 0.01 ? rt.rootVel.length() : 0;
    const momDir = (rt.rootVel && rt.rootVel.lengthSq() > 0.04)
      ? { x: rt.rootVel.x, z: rt.rootVel.z }
      : null;

    const res = rollSlipOutcome({
      outcome,
      fromHex: en.from,
      toHex: en.to,
      facing: S.facing,
      mode,
      gait,
      speed,
      momentumDir: momDir,
      slipFoot,
      dmgLeg,
      kind: S.kind,
      turn: S.turn,
      terrain: en.to.t,
      ...(rt.forcedSlipOpts || null),
    });

    S.lastSlipOutcome = res;
    if (res.finalHex) S.pos = { q: res.finalHex.q, r: res.finalHex.r };
    S.facing = res.finalFacing;
    S.fallSide = res.fallSide;
    S.landingSide = res.landingSide;
    if (res.damage.total > 0) applyArmorDamage(res.damage.front, res.damage.rear);

    const targetPos = res.finalHex ? hexToWorld(res.finalHex.q, res.finalHex.r) : null;
    const where = TERRAIN[en.to.t].name.toLowerCase();
    const dispText = res.displaced
      ? ' Sklouzl na hex (' + res.finalHex.q + ', ' + res.finalHex.r + ')' + (res.dropLevels > 0 ? ' (o ' + res.dropLevels + ' úr. níž)' : '') + '.'
      : res.blocked
      ? ' Zastavil se u okraje hexu o ' + (BLOCK_CZ[res.blockedReason] || 'překážku') + '.'
      : '';
    const faceText = res.facingDelta === 0
      ? ' Natočení zůstalo ' + DIR_NAMES[res.finalFacing] + '.'
      : ' Nové natočení: ' + DIR_NAMES[res.finalFacing] + '.';
    const dmgText = formatDamageLog(res);

    if (outcome === 'slip') {
      rt.anims.push({
        type: 'slip',
        t: 0,
        dur: 2.3,
        to: dirAngle(res.finalFacing),
        dir: res.finalFacing,
        shift: res.facingDelta,
        fromRun: mode === 'run',
        fromJump: mode === 'jump',
        outcome: 'slip',
        gait,
        slipFoot,
        terrain: en.to.t,
        slideDir: res.momentumDir,
        targetPos,
        rolled: res,
      });
      S.log = (tk ? 'Testovací pole: mech uklouzl' : 'Mech uklouzl (' + where + ', riziko ' + Math.round(chance) + ' %, hod ' + Math.round(roll) + ')') +
        '.' + dispText + faceText + dmgText + ' Pohyb končí, zbylé BP propadly.';
    } else {
      S.fallen = true;
      S.fallMode = mode;
      S.needStand = true;
      S.damage++;
      rt.anims.push({
        type: 'slip',
        t: 0,
        dur: 2.3,
        to: dirAngle(res.finalFacing),
        dir: res.finalFacing,
        fromRun: mode === 'run',
        fromJump: mode === 'jump',
        outcome: 'fall',
        gait,
        slipFoot,
        terrain: en.to.t,
        slideDir: res.momentumDir,
        targetPos,
        rolled: res,
      });
      S.log = (tk ? 'Testovací pole: mech spadl' : 'Mech spadl (' + where + ', riziko ' + Math.round(chance) + ' %, hod ' + Math.round(roll) + ')') +
        ' ' + (SIDE_CZ[res.landingSide] || 'na bok') + '.' + dispText + faceText + dmgText +
        ' Tento tah se už nemůže hýbat; příští tah musí nejdřív vstát.';
    }
    rt.anims.push({ type: 'settle', t: 0, dur: ANIM.shared.slip?.settleSec ?? 0.22 });
  }
  if (S.heat >= 100 && !S.shutdown) {
    triggerShutdown();
    rt.arrived = false;
    if (!outcome) { rt.anims.splice(0); rt.anims.push({ type: 'settle', t: 0, dur: 0.2 }); rt.moveCtx.stopped = 'overheat'; }
    S.log = (outcome ? S.log + ' ' : '') + 'Přehřátí na 100 % – mech se vypnul a vynechá i příští tah.' + (S.fallen ? ' Zůstává ležet.' : '');
  }
  rt.refreshOverlays();
}

export function standUp() {
  if (!S.fallen || S.shutdown || S.busy) return;
  const cost = standCost();
  if (remaining() < cost) { S.log = 'Na vstání nezbývá dost BP.'; rt.refreshOverlays(); return; }
  S.spent += cost;
  addHeat(STAND_HEAT);
  S.busy = true;
  S.preview = null; S.waypoints = [];
  rt.anims.push({ type: 'standup', t: 0, dur: ANIM.shared.standDur });
  if (S.heat >= HEAT_MAX) { S.shutdown = true; S.shutNext = true; }
  rt.refreshOverlays();
}
