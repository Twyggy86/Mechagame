import {
  HEAT_MAX, HEAT_WARN, JUMP_RISK, LIMP_RISK, LIMP_THRESHOLD, MODES, RISK_DOWNHILL, RISK_FALL_FRACTION, RISK_LIGHT, RISK_OVERHEAT, RUN_RISK, STAND_HEAT, TERRAIN,
} from '../data/rules.js';
import { ANIM } from '../data/anim-config.js';
import { DIR_NAMES, dirAngle, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, budget, remaining, standCost } from '../core/state.js';
import { testKind } from '../core/world.js';
import { addHeat, triggerShutdown } from './heat.js';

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
  if (mode === 'run' || !en.jump && mode === 'walk' && !S.holdFacing) { /* facing set by animation */ }
  if (en.jump || mode === 'run' || !S.holdFacing) {
    // legs face the movement direction
  }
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
    // drop the rest of the route
    rt.anims.splice(0);
    S.spent = budget();
    rt.moveCtx.stopped = outcome;
    const where = TERRAIN[en.to.t].name.toLowerCase();
    if (outcome === 'slip') {
      const shift = Math.random() < 0.5 ? -1 : 1;
      const nf = (S.facing + shift + 6) % 6;
      S.facing = nf;
      rt.anims.push({ type: 'slip', t: 0, dur: 2.3, to: dirAngle(nf), dir: nf, shift, fromRun: mode === 'run', fromJump: mode === 'jump', outcome: 'slip', gait: mode === 'jump' ? 'jump' : mode === 'run' ? 'run' : (S.holdFacing ? (rt.gaitStrafe ? 'strafe' : 'back') : (rt.arcActive ? 'arc' : (S.legDmg.some(d => d >= 80 && d < 100) ? 'limp' : 'walk'))) });
      S.log = (tk ? 'Testovací pole: mech uklouzl' : 'Mech uklouzl (' + where + ', riziko ' + Math.round(chance) + ' %, hod ' + Math.round(roll) + ')') +
        '. Pohyb končí na tomto hexu, zbylé BP propadly, natočení se posunulo o jednu stranu na ' + DIR_NAMES[nf] + '.';
    } else {
      const nf = Math.floor(Math.random() * 6);
      S.facing = nf;
      S.fallen = true; S.fallMode = mode; S.needStand = true;
      S.fallSide = Math.random() < 0.5 ? -1 : 1;
      S.damage++;
      rt.anims.push({ type: 'slip', t: 0, dur: 2.3, to: dirAngle(nf), dir: nf, fromRun: mode === 'run', fromJump: mode === 'jump', outcome: 'fall', gait: mode === 'jump' ? 'jump' : mode === 'run' ? 'run' : (S.holdFacing ? (rt.gaitStrafe ? 'strafe' : 'back') : (rt.arcActive ? 'arc' : (S.legDmg.some(d => d >= 80 && d < 100) ? 'limp' : 'walk'))) });
      S.log = (tk ? 'Testovací pole: mech spadl' : 'Mech spadl (' + where + ', riziko ' + Math.round(chance) + ' %, hod ' + Math.round(roll) + ')') +
        '. Pád: poškození trupu a nohou (pádů celkem: ' + S.damage + '). Natočení je náhodné (' + DIR_NAMES[nf] + '). Tento tah se už nemůže hýbat; příští tah musí nejdřív vstát.';
    }
    rt.anims.push({ type: 'settle', t: 0, dur: 0.2 });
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
