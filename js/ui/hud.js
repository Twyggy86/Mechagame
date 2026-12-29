import { ACC_NONE, ACC_RUN_JUMP, ACC_WALK, DEFENSE_HEXES_PER_BONUS, HEAT_MAX, HEAT_WARN, MODES, TERRAIN } from '../data/rules.js';
import { DIR_NAMES, key } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { S, budget, canAct, facingLocked, remaining, standCost } from '../core/state.js';
import { H, testKind } from '../core/world.js';
import { plannedFinalFacing } from '../rules/movement.js';
import { shutdownMessage } from '../rules/heat.js';

const $ = id => document.getElementById(id);

export function updateHud(route) {
  $('turn').textContent = S.turn;
  $('mp').textContent = (S.shutdown ? 0 : remaining()) + '/' + budget();
  const heat = Math.round(S.heat);
  $('heatv').textContent = heat + ' %';
  const hb = $('heatbar'); hb.style.width = heat + '%';
  hb.style.background = heat >= HEAT_MAX ? '#ff3b3b' : heat > HEAT_WARN ? '#ff8a33' : '#4fc3f7';
  $('heatwarn').textContent = S.shutdown
    ? (S.heat >= HEAT_MAX && !S.shutNext ? 'Vypnuto – mech je stále přehřátý, tento tah vynechá'
      : S.shutNext ? 'Vypnuto – přehřátí, mech vynechá i příští tah'
      : 'Vypnuto – přehřátí, tento tah vynechá') + (S.fallen ? ' · leží po pádu' : '')
    : S.fallen ? 'Mech leží po pádu – nejdřív musí vstát'
    : heat >= HEAT_MAX ? 'Přehřátí' : heat > HEAT_WARN ? 'Pozor: nad 80 % klesá přesnost' : '';
  const here = H(S.pos.q, S.pos.r);
  $('pos').textContent = here.q + ', ' + here.r;
  $('face').textContent = DIR_NAMES[S.facing] + (S.fallen ? ' (leží)' : '');
  const mk = S.movedKind;
  $('acc').textContent = mk === 'walk' ? ACC_WALK : (mk === 'run' || mk === 'jump') ? ACC_RUN_JUMP : ACC_NONE;
  $('def').textContent = '+' + Math.floor(S.hexesMoved / DEFENSE_HEXES_PER_BONUS) + ' (' + S.hexesMoved + ' hexů)';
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
    const afford = route.ok && route.cost <= remaining();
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
      '<br>' + (S.mode === 'jump' ? 'Skok' : 'Trasa') + ': ' + route.cost + ' BP' + (S.waypoints.length ? ' · průchozí body: ' + S.waypoints.length : '') +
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
  document.querySelectorAll('[data-mode]').forEach(b => { b.disabled = !canAct() || !!S.lockedMode; });
  info.innerHTML = html;
  info.style.top = '';
  $('tools').style.top = '';
  if (window.innerWidth < 800) {
    const top = ($('top').getBoundingClientRect().bottom + 8) + 'px';
    info.style.top = top;
    $('tools').style.top = top;
  }
  $('go').style.display = '';
}
