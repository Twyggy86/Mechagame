import { MODES } from '../data/rules.js';
import { rt } from '../core/runtime.js';
import { S, canAct, facingLocked } from '../core/state.js';
import { panBy, pick, setZoom } from '../render/camera.js';
import { centerOnMech } from '../render/camera.js';
import { standUp } from '../rules/falls.js';
import { applyMechScale } from '../render/mech.js';
import { addWaypoint, cancelRoute, confirmMove, handleTap, newTurn, switchKind } from './actions.js';

const $ = id => document.getElementById(id);

function hoverAt(cx, cy) {
  const p = pick(cx, cy);
  const h = p.hex || null;
  if (h !== S.hover) { S.hover = h; rt.refreshOverlays(); }
}

export function bindInput() {
  const canvas = rt.canvas;
  const pointers = new Map();
  let dragStart = null, dragged = false, lastPinch = 0, downShift = false;
  const THRESH = 9;

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) { dragStart = [e.clientX, e.clientY]; dragged = false; downShift = e.shiftKey; }
    if (pointers.size === 2) { dragged = true; lastPinch = 0; }
  });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') hoverAt(e.clientX, e.clientY);
      return;
    }
    const [px, py] = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (lastPinch) setZoom(rt.cam.zoom * d / lastPinch);
      lastPinch = d; return;
    }
    if (!dragged && dragStart && Math.hypot(e.clientX - dragStart[0], e.clientY - dragStart[1]) > THRESH) dragged = true;
    if (dragged) {
      const dx = e.clientX - px, dy = e.clientY - py;
      panBy(dx, dy);
    } else if (e.pointerType === 'mouse') hoverAt(e.clientX, e.clientY);
  });
  function endPointer(e) {
    const wasTap = pointers.size === 1 && !dragged && dragStart;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastPinch = 0;
    if (wasTap && e.type === 'pointerup') handleTap(e.clientX, e.clientY, downShift, pick);
    if (pointers.size === 0) dragStart = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', e => { e.preventDefault(); setZoom(rt.cam.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
  canvas.addEventListener('pointerleave', () => { if (S.hover) { S.hover = null; rt.refreshOverlays(); } });

  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    if (S.busy || !canAct()) return;
    if (S.lockedMode) { S.log = 'Režim je zamčen do konce tahu (' + MODES[S.lockedMode].name.toLowerCase() + '). Změnit ho lze až v novém tahu.'; rt.refreshOverlays(); return; }
    S.mode = b.dataset.mode; S.preview = null; S.waypoints = [];
    S.log = S.mode === 'jump' ? 'Skok: vyber hex do vzdálenosti 3, i přes překážky a útesy. Teplo +10 % za hex.' : MODES[S.mode].name + ': ' + MODES[S.mode].mp + ' BP, teplo +' + MODES[S.mode].heat + ' % za každý BP.';
    rt.refreshOverlays();
  }));
  document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => switchKind(b.dataset.kind)));
  $('go').addEventListener('click', confirmMove);
  $('wp').addEventListener('click', addWaypoint);
  $('cancel').addEventListener('click', cancelRoute);
  $('next').addEventListener('click', newTurn);
  $('facing').addEventListener('click', () => { if (!canAct() || facingLocked()) return; S.facingMode = !S.facingMode; if (S.facingMode) rt.arrived = true; else rt.arrived = false; rt.refreshOverlays(); });
  $('tl').addEventListener('click', () => { if (S.shutdown) return; S.twist = Math.max(-Math.PI / 3, S.twist - Math.PI / 3); rt.refreshOverlays(); });
  $('tr').addEventListener('click', () => { if (S.shutdown) return; S.twist = Math.min(Math.PI / 3, S.twist + Math.PI / 3); rt.refreshOverlays(); });
  $('tc').addEventListener('click', () => { if (S.shutdown) return; S.twist = 0; rt.refreshOverlays(); });
  $('hold').addEventListener('click', () => {
    if (S.busy || !canAct() || S.mode !== 'walk') return;
    S.holdFacing = !S.holdFacing;
    S.log = S.holdFacing ? 'Držet natočení: mech si při chůzi drží natočení nohou, dozadu couvá a do stran jde úkrokem.' : 'Natočení se při chůzi otáčí po směru kroku.';
    rt.refreshOverlays();
  });
  $('stand').addEventListener('click', standUp);
  $('camL').addEventListener('click', () => { rt.cam.az -= Math.PI / 3; });
  $('camR').addEventListener('click', () => { rt.cam.az += Math.PI / 3; });
  const scale = $('scale');
  const scalev = $('scalev');
  const showScale = v => { scalev.textContent = Number(v).toFixed(2).replace('.', ','); };
  showScale(scale.value);
  scale.addEventListener('input', () => {
    showScale(scale.value);
    if (S.busy) rt.pendingScale = Number(scale.value);
    else { rt.pendingScale = null; applyMechScale(scale.value); }
  });
  $('camC').addEventListener('click', () => { centerOnMech(); });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') cancelRoute();
    if (e.key === 'Enter') confirmMove();
  });
}
