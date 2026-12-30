import * as THREE from 'three';
import { MECH_SCALE, MOVE_SPEED } from './data/rules.js';
import { dirAngle, hexToWorld } from './core/hex.js';
import { rt } from './core/runtime.js';
import { S, remaining, legDmgIndex } from './core/state.js';
import { H, hexes, topY } from './core/world.js';
import { riskChance, setRoll } from './rules/falls.js';
import { stepCost } from './rules/movement.js';
import { updateAnim } from './anim/queue.js';
import { poseMech } from './anim/pose.js';
import { updateTwist } from './anim/twist.js';
import { updateDust, updateGlass, updateSmoke, updateSparks } from './anim/smoke.js';
import { updateSlipFx } from './anim/slip/terrain.js';
import { centerOnMech, placeCamera, resize } from './render/camera.js';
import { updateReachPulse } from './render/overlays.js';
import { updateFootprints } from './render/footprints.js';
import { addTestHexMarkers } from './render/labels.js';
import { buildMapMeshes } from './render/map.js';
import { applyMechScale, placeMechAtStart } from './render/mech.js';
import { initArrows, refreshOverlays } from './render/overlays.js';
import { initScene } from './render/scene.js';
import { bindInput } from './ui/input.js';

rt.refreshOverlays = refreshOverlays;

initScene();
buildMapMeshes();
initArrows();
addTestHexMarkers();
placeMechAtStart();
bindInput();

window.addEventListener('resize', resize);
window.addEventListener('resize', () => refreshOverlays());

resize();
centerOnMech();
refreshOverlays();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(rt.clock.getDelta(), 0.25);
  const t = rt.clock.elapsedTime;
  updateAnim(dt);
  if (rt.pendingScale != null && !S.busy) {
    applyMechScale(rt.pendingScale);
    rt.pendingScale = null;
  }
  const target = S.shutdown ? 1 : 0;
  // fallen idle pose (unless an animation drives it)
  if (!rt.anims.length || (rt.anims[0].type !== 'fall' && rt.anims[0].type !== 'standup' && rt.anims[0].type !== 'slip')) {
    const ft = S.fallen ? 1 : 0;
    rt.fallPose += (ft - rt.fallPose) * Math.min(1, dt * 3);
    if (Math.abs(ft - rt.fallPose) < 0.002) rt.fallPose = ft;
    if (!S.fallen) rt.crouchPose = 0;
  }
  rt.shutPose += (target - rt.shutPose) * Math.min(1, dt * 2.2);
  if (Math.abs(target - rt.shutPose) < 0.002) rt.shutPose = target;
  updateTwist(dt);
  poseMech(t, dt);
  updateSmoke(dt, t);
  updateDust(dt);
  updateSparks(dt);
  updateSlipFx(dt);
  updateGlass();
  updateReachPulse(t);
  updateFootprints(t);
  placeCamera();
  rt.renderer.render(rt.scene, rt.camera);
}
animate();

function screenOf(q, r, yOff = 0.1) {
  const h = H(q, r); const p = hexToWorld(q, r); p.y = topY(h) + yOff;
  const v = p.clone().project(rt.camera);
  const rect = rt.canvas.getBoundingClientRect();
  return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
}

function arrowScreen(i) {
  const a = rt.arrows[i]; const p = new THREE.Vector3(); a.getWorldPosition(p); p.y += 0.1;
  const v = p.project(rt.camera); const rect = rt.canvas.getBoundingClientRect();
  return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
}

// debug/test API
window.__proto = {
  S, hexes, reach: () => rt.reach,
  screenOf,
  arrowScreen,
  state() {
    return { pos: { ...S.pos }, facing: S.facing, twist: S.twist, turn: S.turn, spent: S.spent, remaining: remaining(), heat: S.heat, mode: S.mode, kind: S.kind,
      busy: S.busy, preview: S.preview ? { q: S.preview.q, r: S.preview.r } : null, waypoints: S.waypoints.map(h => ({ q: h.q, r: h.r })),
      reachCount: rt.reach.size, highlightCount: [...rt.hexViews.values()].filter(v => v.overlay.visible && v.overlay.material.opacity > 0.05).length, routeVisible: rt.routeGroup.children.length, arrowsVisible: rt.arrowsVisible, shutdown: S.shutdown, shutNext: S.shutNext, shutPose: rt.shutPose, puffs: rt.puffs.length,
      root: rt.mech.root.position.toArray(), anims: rt.anims.length,
      lockedMode: S.lockedMode, holdFacing: S.holdFacing, hexesMoved: S.hexesMoved, movedKind: S.movedKind, fallen: S.fallen, fallMode: S.fallMode,
      damage: S.damage, fallPose: rt.fallPose, crouchPose: rt.crouchPose, shuffleActive: rt.shuffleActive, rootRot: [rt.mech.root.rotation.x, rt.mech.root.rotation.y, rt.mech.root.rotation.z],
      torsoTwist: rt.mech.torso.rotation.y, twistVis: rt.twistVis, slipPhase: rt.slipPhase, slipDrop: rt.slipDrop, animType: rt.anims.length ? rt.anims[0].type : null,
      mechScale: MECH_SCALE, rootScale: rt.mech.root.scale.x, moveSpeed: MOVE_SPEED,
      manualShut: S.manualShut, restartPenalty: S.restartPenalty, endFacing: S.endFacing,
      legDmg: [...S.legDmg], limping: S.legDmg.some(d => d >= 80 && d < 100), budget: remaining() + S.spent,
      pelvisY: rt.mech.pelvis.position.y, arc: !!rt.arcActive,
      torsoRoll: rt.mech.torso.rotation.z, limpPhase: rt.limpPhase, limpDrag: !!rt.limpDrag,
      sparks: rt.sparks.length, wisps: rt.wisps.length,
      knee: (() => { const i = rt.mech.legs.findIndex(L => S.legDmg[legDmgIndex(L.side)] >= 80 && S.legDmg[legDmgIndex(L.side)] < 100); if (i < 0) return null; const p = new THREE.Vector3(); rt.mech.legs[i].knee.getWorldPosition(p); return p.toArray(); })(),
      outlineCount: rt.reachOutline ? rt.reachOutline.children.length : 0,
      stripeCount: [...rt.hexViews.values()].filter(v => v.stripes && v.stripes.visible).length,
      feet: rt.mech.legs.map((L, i) => { const p = new THREE.Vector3(); L.ankle.getWorldPosition(p); return { p: p.toArray(), ctl: rt.footCtl[i] ? rt.footCtl[i].pos.toArray() : null }; }),
      hud: { acc: document.getElementById('acc').textContent, def: document.getElementById('def').textContent, lock: document.getElementById('modelock').textContent },
      buttons: Object.fromEntries(['walk','run','jump'].map(mo => [mo, document.querySelector('[data-mode=' + mo + ']').disabled]).concat([['facing', document.getElementById('facing').disabled], ['hold', document.getElementById('hold').disabled], ['stand', document.getElementById('stand').disabled], ['standVisible', !document.getElementById('stand').hidden]])),
      risk: [...rt.routeRisk.entries()], finalFacing: rt.routeGroup.userData.finalFacing ?? null,
    };
  },
  reachableList() { return [...rt.reach.entries()].map(([k, v]) => ({ k, ...v })); },
  stepCost, H, riskChance,
  setRoll,
  setFacingDirect(i) { S.facing = i; rt.mech.root.rotation.y = dirAngle(i); },
  dirAngle,
};
