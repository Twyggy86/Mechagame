import { ACC_NONE, ACC_RUN_JUMP, ACC_WALK, COOL_MANUAL, COOL_MANUAL_WATER, DEFENSE_HEXES_PER_BONUS, HEAT_MAX, HEAT_WARN, LIMP_DEFENSE_DIV, LIMP_THRESHOLD, MANUAL_VULN, MECH_ARMOR, MODES, RESTART_ACC, RESTART_BP, TERRAIN } from '../data/rules.js';
import { canManualShutdown } from '../rules/heat.js';
import { routeTotalCost } from '../rules/movement.js';
import { DIR_NAMES, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, budget, canAct, facingLocked, remaining, standCost } from '../core/state.js';
import { H, testKind } from '../core/world.js';
import { plannedFinalFacing } from '../rules/movement.js';
import { shutdownMessage } from '../rules/heat.js';

const $ = id => document.getElementById(id);

export function updateHud(route) {
  $('turn').textContent = S.turn;
  $('mp').textContent = ((S.shutdown && !S.manualShut) ? 0 : remaining()) + '/' + budget();
  const heat = Math.round(S.heat);
  $('heatv').textContent = heat + ' %';
  const hb = $('heatbar'); hb.style.width = heat + '%';
  hb.style.background = heat >= HEAT_MAX ? '#ff3b3b' : heat > HEAT_WARN ? '#ff8a33' : '#4fc3f7';
  $('heatwarn').textContent = S.manualShut && S.shutdown
    ? 'Odstaveno – nehybný cíl, zranitelnost +' + MANUAL_VULN + ' % na zásah'
    : S.shutdown
    ? (S.heat >= HEAT_MAX && !S.shutNext ? 'Vypnuto – mech je stále přehřátý, tento tah vynechá'
      : S.shutNext ? 'Vypnuto – přehřátí, mech vynechá i příští tah'
      : 'Vypnuto – přehřátí, tento tah vynechá') + (S.fallen ? ' · leží po pádu' : '')
    : S.fallen ? 'Mech leží po pádu – nejdřív musí vstát'
    : heat >= HEAT_MAX ? 'Přehřátí' : heat > HEAT_WARN ? 'Pozor: nad 80 % klesá přesnost' : '';
  const here = H(S.pos.q, S.pos.r);
  $('pos').textContent = here.q + ', ' + here.r;
  $('face').textContent = DIR_NAMES[S.facing] + (S.fallen ? ' (leží)' : '');
  const mk = S.movedKind;
  let acc = mk === 'walk' ? 10 : (mk === 'run' || mk === 'jump') ? 30 : 0;
  if (S.restartPenalty) acc += RESTART_ACC;
  $('acc').textContent = acc ? '−' + acc + ' %' : ACC_NONE;
  const moved = S.manualShut ? 0 : S.hexesMoved;
  let def = Math.floor(moved / DEFENSE_HEXES_PER_BONUS);
  if (S.legDmg.some(d => d >= LIMP_THRESHOLD && d < 100)) def = Math.floor(def / LIMP_DEFENSE_DIV);
  $('def').textContent = '+' + def + ' (' + moved + ' hexů)';
  const amax = MECH_ARMOR[S.kind] || MECH_ARMOR.heavy;
  if ($('armor') && S.armor) $('armor').textContent = 'P ' + S.armor.front + '/' + amax.front + ' · Z ' + S.armor.rear + '/' + amax.rear;
  $('dmg').textContent = String(S.damage);
  $('twistv').textContent = (S.twist > 0 ? '+' : '') + Math.round(S.twist * 180 / Math.PI) + '°';

  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
  $('modelock').textContent = S.lockedMode ? 'režim zamčen do konce tahu' : '';
  $('modelock').hidden = !S.lockedMode;
  const modeBtn = $('modeBtn');
  modeBtn.classList.toggle('locked', !!S.lockedMode);
  modeBtn.title = S.lockedMode ? 'Režim zamčen do konce tahu' : 'Režim pohybu';
  $('modeLockBadge').hidden = !S.lockedMode;
  const pic = $('modePic');
  pic.className = S.mode;
  const hold = $('hold');
  hold.classList.toggle('on', S.holdFacing);
  hold.disabled = S.mode !== 'walk' || !canAct() || S.busy;
  hold.textContent = 'Držet natočení (couvání): ' + (S.holdFacing ? 'zap.' : 'vyp.');
  const sb = $('stand');
  sb.hidden = !S.fallen;
  sb.disabled = !S.fallen || S.shutdown || S.busy || remaining() < standCost();
  sb.textContent = 'Vstát (' + standCost() + ' BP, +5 % tepla)';
  document.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('on', b.dataset.kind === S.kind));
  const limpSide = S.legDmg[0] >= LIMP_THRESHOLD ? 'left' : S.legDmg[1] >= LIMP_THRESHOLD ? 'right' : 'none';
  document.querySelectorAll('[data-limp]').forEach(b => b.classList.toggle('on', b.dataset.limp === limpSide));
  $('facing').classList.toggle('on', S.facingMode);

  const info = $('info');
  const go = $('go');
  const wp = $('wp');
  const cancel = $('cancel');
  let html = '';
  const focus = S.preview || S.hover;
  if (S.preview && route) {
    const t = TERRAIN[S.preview.t];
    const heatAdd = route.cost * MODES[S.mode].heat;
    const totalCost = routeTotalCost(route);
    const afford = route.ok && totalCost <= remaining();
    let extra = '';
    if (route.cut) extra += '<br><span class="warn">Trasa vede přes testovací pole – pohyb se zastaví na něm.</span>';
    if (rt.routeRisk.size) {
      const parts = [];
      for (const en of route.entries) { const ch = rt.routeRisk.get(key(en.to.q, en.to.r)); if (ch !== undefined) parts.push(testKind(en.to) ? 'testovací pole (vždy)' : Math.round(ch) + ' %'); }
      extra += '<br><span class="warn">Riziko uklouznutí/pádu: ' + parts.join(', ') + '</span>';
    }
    if (S.mode !== 'walk' && route.entries && route.entries.length) extra += '<br>Konečné natočení: ' + DIR_NAMES[plannedFinalFacing(route)] + (S.mode === 'run' ? ' (po běhu zamčeno)' : '');
    if (S.mode === 'walk' && S.holdFacing) extra += '<br>Drží natočení ' + DIR_NAMES[S.facing] + ' (couvání/úkroky).';
    html = '<b>' + t.name + '</b> · výška ' + S.preview.e + (t.note ? ' · ' + t.note : '') +
      '<br>' + (S.mode === 'jump' ? 'Skok' : 'Trasa') + ': ' + totalCost + ' BP' + (totalCost !== route.cost ? ' (včetně natočení)' : '') + (S.waypoints.length ? ' · průchozí body: ' + S.waypoints.length : '') +
      ' · teplo +' + heatAdd + ' %' + (afford ? '' : ' · <span class="bad">mimo dosah</span>') +
      extra +
      '<br><span class="muted">Druhé klepnutí nebo tlačítko potvrdí.</span>';
    go.disabled = !afford || S.busy;
    go.textContent = S.mode === 'jump' ? 'Skočit' : 'Jít';
    wp.disabled = S.mode === 'jump' || S.busy;
    cancel.disabled = false;
  } else if (focus) {
    const t = TERRAIN[focus.t];
    const rc = rt.reach.get(key(focus.q, focus.r));
    html = '<b>' + t.name + '</b> · výška ' + focus.e + (t.note ? ' · ' + t.note : '') +
      '<br>' + (isFinite(t.cost) ? 'cena ' + t.cost + ' BP + převýšení' : 'neprůchodné pěšky') +
      (rc ? ' · odtud ' + rc.cost + ' BP' : '');
    go.disabled = true; go.textContent = S.mode === 'jump' ? 'Skočit' : 'Jít';
    wp.disabled = true; cancel.disabled = S.waypoints.length === 0;
  } else {
    html = '<span class="muted">' + S.log + '</span>';
    go.disabled = true; go.textContent = S.mode === 'jump' ? 'Skočit' : 'Jít';
    wp.disabled = true; cancel.disabled = S.waypoints.length === 0;
  }
  if (S.shutdown) {
    html = '<span class="muted">' + shutdownMessage() + (S.fallen ? ' Mech navíc leží po pádu; vstane až po opětovném zapnutí.' : '') + '</span>';
    go.disabled = true; wp.disabled = true; cancel.disabled = true;
  } else if (S.fallen) {
    html = '<span class="muted">' + S.log + '</span>';
    go.disabled = true; wp.disabled = true; cancel.disabled = true;
  }
  for (const id of ['tl', 'tc', 'tr']) $(id).disabled = S.shutdown;
  $('facing').disabled = S.shutdown || S.fallen || facingLocked();
  const modeOpen = canAct() || (S.manualShut && !S.lockedMode && !S.fallen);
  const limp = S.legDmg.some(d => d >= LIMP_THRESHOLD && d < 100);
  document.querySelectorAll('[data-mode]').forEach(b => {
    const blocked = limp && (b.dataset.mode === 'run' || b.dataset.mode === 'jump');
    const noJump = S.restartedTurn && b.dataset.mode === 'jump';
    b.disabled = !modeOpen || !!S.lockedMode || blocked || noJump;
    b.title = blocked ? 'Kulhání: jen chůze' : noJump ? 'Po nahození reaktoru nelze skákat' : '';
  });
  if (limp && S.mode !== 'walk' && !S.lockedMode) S.mode = 'walk';
  info.innerHTML = html;
  info.style.top = '';
  $('tools').style.top = '';
  if (window.innerWidth < 800) {
    const top = ($('top').getBoundingClientRect().bottom + 8) + 'px';
    info.style.top = top;
    $('tools').style.top = top;
  }
  const shut = $('shut');
  const restart = $('restart');
  const stay = $('stayoff');
  shut.hidden = !canManualShutdown();
  const water = H(S.pos.q, S.pos.r).t === 'water';
  shut.title = 'příští tah −' + (water ? COOL_MANUAL_WATER : COOL_MANUAL) + ' % tepla, nahození ' + RESTART_BP + ' BP, nepřátelé +' + MANUAL_VULN + ' % na zásah';
  shut.textContent = 'Odstavit';
  restart.hidden = !(S.manualShut && S.shutdown && !S.fallen && S.turn > S.manualShutTurn);
  restart.disabled = remaining() < RESTART_BP || S.busy;
  restart.title = 'Nahození stojí ' + RESTART_BP + ' BP, přesnost tento tah navíc −' + RESTART_ACC + ' %';
  stay.hidden = !(S.manualShut && S.shutdown);
  $('go').style.display = '';
}
