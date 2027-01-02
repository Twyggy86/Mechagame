import * as THREE from 'three';
import { ANIM, ANIM_DEFAULT, applyAnimJSON, changedAnim, exportAnim, resetAnim, resetGroup, sampleKeys } from '../data/anim-config.js';
import { MECH_SCALE } from '../data/rules.js';
import { rt } from '../core/runtime.js';
import { S } from '../core/state.js';
import { buildHeavy, buildLight } from '../models/index.js';
import { poseMech } from '../anim/pose.js';
import { updateAnim, queueTurn } from '../anim/queue.js';
import { releaseFeet } from '../anim/feet.js';
import { damagedLegIndex, limpDurations, limpTravelSpeed } from '../anim/limp.js';
import { updateDust, updateSmoke, updateSparks } from '../anim/smoke.js';
import { updateSlipFx, clearSlipFx } from '../anim/slip/terrain.js';
import { DIR_NAMES, dirAngle } from '../core/hex.js';
import { rollSlipOutcome } from '../rules/slip-outcome.js';
import { CLIPS as CLIP_MODS } from '../anim/clips/registry.js';
import { requestTransition } from '../anim/transition.js';

const STORE = 'mechagame-anim';
const CLIPS = [
  ['walk', CLIP_MODS.walk.label], ['run', CLIP_MODS.run.label], ['back', CLIP_MODS.back.label], ['strafe', CLIP_MODS.strafe.label],
  ['turn', CLIP_MODS.turn.label], ['arc', CLIP_MODS.arc.label],
  ['limpL', 'Kulhání L'], ['limpR', 'Kulhání P'],
  ['limpTurnL', 'Kulhání otočení L'], ['limpTurnR', 'Kulhání otočení P'],
  ['limpStrafeL', 'Kulhání úkrok L'], ['limpStrafeR', 'Kulhání úkrok P'],
  ['limpArcL', 'Kulhání zatáčka L'], ['limpArcR', 'Kulhání zatáčka P'],
  ['slip', 'Uklouznutí'], ['fall', CLIP_MODS.fall.label],
  ['shut', CLIP_MODS.shutdown.label], ['idle', CLIP_MODS.idle.label],
];

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x171c22);
scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x3a3328, 1.1));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2); sun.position.set(8, 16, 6); scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(18, 48), new THREE.MeshStandardMaterial({ color: 0x3d4a38, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
scene.add(new THREE.GridHelper(24, 24, 0x6d7c62, 0x2c382c));
rt.scene = scene;
rt.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
rt.renderer = renderer;
rt.puffGeo = new THREE.DodecahedronGeometry(1, 0);
rt.smokeGroup = new THREE.Group(); scene.add(rt.smokeGroup);
rt.thrusters = new THREE.Group();
rt.clock = new THREE.Clock();
rt.refreshOverlays = () => {};

const cam = { az: 0.8, el: 0.45, dist: 9, target: new THREE.Vector3(0, 1.4, 0) };
let clip = 'walk', playing = true, loop = true, rate = 1, time = 0, treadmill = true, ghostsOn = false;
let kind = 'heavy';
const history = [];
const samples = [];
const slipUi = { entry: 'walk', foot: 0, speed: 3.3, dir: -1, outcome: 'slip', terrain: 'plain', forceDisplace: false, forceBlocked: false, landingSide: 'auto' };
const TERRAIN_COLOR = { plain: 0x3d4a38, water: 0x2f5560, rubble: 0x4a453c, forest: 0x2f4a30 };

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) applyAnimJSON(JSON.parse(raw));
  } catch (e) { /* keep defaults */ }
}
function save() { localStorage.setItem(STORE, JSON.stringify({ version: 1, anim: exportAnim() })); }

function spawn(next) {
  kind = next;
  S.kind = next;
  if (rt.mech) scene.remove(rt.mech.root);
  rt.mech = next === 'heavy' ? buildHeavy(false) : buildLight(false);
  rt.mech.kind = next;
  rt.mech.root.scale.setScalar(MECH_SCALE);
  scene.add(rt.mech.root);
  rt.mech.pelvis.add(rt.thrusters);
  resetClip();
}

let limpLabHold = null;
function resetClip(fromLoop) {
  const canDisplace = slipUi.entry === 'run' || slipUi.entry === 'jump';
  for (const id of ['slipDisplace', 'slipBlocked']) document.getElementById(id).disabled = !canDisplace;
  time = 0;
  rt.anims.length = 0;
  rt.gaitDist = 0;
  rt.walkWeight = 0;
  rt.fallPose = 0;
  rt.crouchPose = 0;
  rt.shutPose = 0;
  rt.slipPhase = null;
  rt.slipDrop = 0;
  rt.slipPitch = 0;
  rt.slipRoll = 0;
  rt.slipCtx = null;
  rt.slipSlide = null;
  rt.slipArm = [0, 0];
  rt.slipArmOut = [0, 0];
  rt.slipTerrain = clip === 'slip' ? slipUi.terrain : null;
  rt.jumpLift = 0;
  rt.rootVel.set(0, 0, 0);
  clearSlipFx();
  rt.shuffleActive = false;
  rt.arcActive = false;
  rt.slipQueued = false;
  releaseFeet();
  S.shutdown = false; S.fallen = false; S.legDmg = [0, 0]; S.facing = 0; S.busy = false;
  S.fallSide = 1;
  rt.mech.root.position.set(0, 0, 0);
  rt.mech.root.rotation.set(0, 0, 0);
  rt.mech.root.userData.shifted = false;
  history.length = 0;
  samples.length = 0;
  rt.labTurnRate = 0;
  rt.limpWalk = null;
  rt.limpIdleFeet = null;
  rt.limpIdleFootYaw = null;
  if (clip.startsWith('limp')) {
    const isLeft = clip.endsWith('L');
    if (fromLoop && limpLabHold === 'repaired') S.legDmg = [0, 0];
    else S.legDmg = isLeft ? [85, 0] : [0, 85];
    if (!fromLoop) limpLabHold = 'damaged';
  } else if (!fromLoop) limpLabHold = null;
  if (clip === 'turn') queueTurn(dirAngle(1), 1, false);
  // In-place limp turn to the healthy side: left damaged -> turn right (-60°); right damaged -> turn left (+60°).
  if (clip === 'limpTurnL') queueTurn(-Math.PI / 3, 1, false);
  if (clip === 'limpTurnR') queueTurn(Math.PI / 3, 5, false);
  if (clip === 'slip') {
    ground.material.color.setHex(TERRAIN_COLOR[slipUi.terrain] || TERRAIN_COLOR.plain);
    if (slipUi.entry === 'turn') queueTurn(dirAngle(1), 1, false);
    if (slipUi.entry === 'limp') S.legDmg = slipUi.foot === 0 ? [85, 0] : [0, 85];
  } else {
    ground.material.color.setHex(TERRAIN_COLOR.plain);
    rt.slipTerrain = null;
  }
  if (clip === 'fall') {
    S.fallen = true;
    rt.slipSlide = new THREE.Vector3(0.2, 0, 1).normalize();
    rt.anims.push({ type: 'slip', t: 0, outcome: 'fall', gait: 'stand', slipFoot: 0, speed: 0.4, terrain: 'plain', to: 0.4 });
    rt.anims.push({ type: 'standup', t: 0, dur: ANIM.shared.standDur });
  }
}

function slipOverrides() {
  const yaw = slipUi.dir < 0 ? null : slipUi.dir * Math.PI / 180;
  const momDir = yaw != null ? { x: Math.sin(yaw), z: Math.cos(yaw) } : null;
  const dmgLeg = slipUi.entry === 'limp' ? slipUi.foot : -1;
  const rolled = rollSlipOutcome({
    outcome: slipUi.outcome,
    fromHex: null,
    toHex: null,
    facing: S.facing,
    mode: slipUi.entry === 'run' ? 'run' : slipUi.entry === 'jump' ? 'jump' : 'walk',
    gait: slipUi.entry,
    speed: slipUi.speed,
    momentumDir: momDir,
    slipFoot: slipUi.foot,
    dmgLeg,
    kind,
    turn: 1,
    terrain: slipUi.terrain,
    forceDisplace: (slipUi.entry === 'run' || slipUi.entry === 'jump') && slipUi.forceDisplace,
    forceBlocked: (slipUi.entry === 'run' || slipUi.entry === 'jump') && slipUi.forceBlocked,
    forceLandingSide: slipUi.landingSide === 'auto' ? null : slipUi.landingSide,
  });
  S.facing = rolled.finalFacing;
  S.landingSide = rolled.landingSide;
  S.fallSide = rolled.fallSide;
  const sum = document.getElementById('slipSummary');
  if (sum) {
    sum.textContent = (rolled.outcome === 'fall' ? 'Pád (' + rolled.landingSide + ')' : 'Uklouznutí')
      + ' · čelem ' + DIR_NAMES[rolled.finalFacing]
      + (rolled.displaced ? ' · posun +1 hex' : rolled.blocked ? ' · náraz do překážky' : ' · vlastní hex')
      + (rolled.damage.total > 0 ? ' · škoda ' + rolled.damage.total + ' (P−' + rolled.damage.front + ' Z−' + rolled.damage.rear + ')' : '');
  }
  return {
    type: 'slip', t: 0, outcome: slipUi.outcome, gait: slipUi.entry, slipFoot: slipUi.foot,
    speed: slipUi.speed, terrain: slipUi.terrain, fromJump: slipUi.entry === 'jump',
    slideYaw: yaw, to: dirAngle(rolled.finalFacing), dir: rolled.finalFacing, rolled,
  };
}

function seek(target) {
  resetClip();
  const steps = Math.max(1, Math.round(target * 30));
  for (let i = 0; i < steps; i++) drive(target / steps);
  time = target;
  poseMech(target, 1 / 30);
}

function clipDuration() {
  if (clip === 'turn') return 1.4;
  if (clip === 'limpTurnL' || clip === 'limpTurnR') {
    const stepDeg = Math.max(10, ANIM.shared.limpTurnStepDeg ?? 30);
    return Math.max(1, Math.round(60 / stepDeg)) * limpDurations().total + 0.4;
  }
  if (clip === 'limpArcL' || clip === 'limpArcR' || clip === 'limpStrafeL' || clip === 'limpStrafeR') {
    return limpDurations().total * 3;
  }
  if (clip === 'slip') return slipUi.outcome === 'fall' ? 6.4 : 4.2;
  if (clip === 'fall') return 7.5;
  if (clip === 'shut') return 4.2;
  return 2.4;
}

function drive(dt) {
  const dur = clipDuration();
  time += dt;
  if (time > dur) {
    if (loop) resetClip(true);
    else { time = dur; playing = false; }
  }
  const slipWarm = clip === 'slip' && time < 0.7 && slipUi.entry !== 'stand' && slipUi.entry !== 'turn';
  const limpStrafe = clip === 'limpStrafeL' || clip === 'limpStrafeR';
  const limpArc = clip === 'limpArcL' || clip === 'limpArcR';
  const moving = clip === 'walk' || clip === 'run' || clip === 'back' || clip === 'strafe' || clip === 'arc' || clip === 'limpL' || clip === 'limpR' || limpStrafe || limpArc || slipWarm;
  if (moving) {
    const gait = slipWarm ? slipUi.entry : clip;
    const isStrafe = gait === 'strafe' || limpStrafe;
    let speed = slipWarm ? slipUi.speed : (gait === 'run' ? ANIM.shared.runSpeed : ANIM.shared.walkSpeed) * (gait === 'back' ? ANIM.shared.backSpeed : isStrafe ? ANIM.shared.strafeSpeed : 1);
    if (!slipWarm && damagedLegIndex() >= 0) {
      const direction = gait === 'back' ? ANIM.shared.backSpeed : isStrafe ? ANIM.shared.strafeSpeed : 1;
      speed = limpTravelSpeed() / MECH_SCALE * (ANIM.shared.walkSpeed / 3.3) * direction;
    }
    rt.walkWeight = 1;
    rt.gaitRun = gait === 'run';
    rt.gaitBack = gait === 'back' || isStrafe;
    rt.gaitStrafe = isStrafe;
    const ds = speed * dt * MECH_SCALE;
    if (limpArc) {
      const turnSign = clip === 'limpArcL' ? -1 : 1; // left damaged -> turn right (-); right damaged -> turn left (+)
      const C = Math.max(0.12, (ANIM.shared.limpHealthyStride ?? 1.05) * MECH_SCALE);
      const rateYaw = turnSign * (ANIM.shared.limpWalkTurnDeg ?? 25) * (Math.PI / 180) / C;
      rt.arcActive = true;
      rt.arcSide = turnSign;
      rt.labTurnRate = rateYaw;
      rt.mech.root.rotation.y += rateYaw * ds;
      const yaw = rt.mech.root.rotation.y;
      rt.gaitAxis.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    } else {
      rt.labTurnRate = 0;
      if (limpStrafe) {
        // Left damaged -> sidestep right (-X); right damaged -> sidestep left (+X).
        rt.gaitAxis.set(clip === 'limpStrafeL' ? -1 : 1, 0, 0);
      } else {
        rt.gaitAxis.set(gait === 'strafe' ? 1 : 0, 0, gait === 'back' ? -1 : 1).normalize();
      }
      if (gait === 'arc') {
        rt.arcActive = true;
        rt.arcSide = 1;
        rt.mech.root.rotation.y = Math.sin(time * 1.4) * 0.7;
      } else {
        rt.arcActive = false;
        rt.mech.root.rotation.y = 0;
      }
    }
    rt.rootVel.copy(rt.gaitAxis).multiplyScalar(speed * MECH_SCALE);
    rt.gaitDist += ds;
    if (!treadmill) rt.mech.root.position.addScaledVector(rt.gaitAxis, ds);
    if (gait === 'limp') S.legDmg = slipUi.foot === 0 ? [85, 0] : [0, 85];
    if (gait === 'jump') rt.jumpLift = Math.max(0, 1 - time / 0.7);
  } else if (clip === 'idle') {
    rt.walkWeight = 0;
  } else if (clip === 'shut') {
    S.shutdown = time < 2.2;
    if (time >= 2.2 && time < 2.25) rt.restartJolt = 0.45;
    rt.shutPose += ((S.shutdown ? 1 : 0) - rt.shutPose) * Math.min(1, dt * 2.2);
    rt.walkWeight = 0;
  }
  if (clip === 'slip' && time >= 0.7 && !rt.slipQueued) {
    rt.landLeg = slipUi.foot;
    rt.lastMovedFoot = slipUi.foot;
    rt.arcActive = slipUi.entry === 'arc';
    if (slipUi.outcome === 'fall') S.fallen = true;
    rt.anims.push(slipOverrides());
    rt.slipQueued = true;
  }
  if (clip === 'turn' || clip === 'limpTurnL' || clip === 'limpTurnR' || clip === 'slip' || clip === 'fall') updateAnim(dt);
  if (treadmill && moving) {
    rt.mech.root.position.x = 0;
    rt.mech.root.position.z = 0;
  }
}

function placeCam() {
  rt.camera.position.set(
    cam.target.x + cam.dist * Math.cos(cam.el) * Math.sin(cam.az),
    cam.target.y + cam.dist * Math.sin(cam.el),
    cam.target.z + cam.dist * Math.cos(cam.el) * Math.cos(cam.az),
  );
  rt.camera.lookAt(cam.target);
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  rt.camera.aspect = w / Math.max(1, h);
  rt.camera.updateProjectionMatrix();
  const plot = document.getElementById('plot');
  plot.width = plot.clientWidth * devicePixelRatio;
  plot.height = plot.clientHeight * devicePixelRatio;
}

function record() {
  const feet = rt.mech.legs.map(L => { const p = new THREE.Vector3(); L.ankle.getWorldPosition(p); return p; });
  samples.push({
    t: time / clipDuration(),
    pelvis: rt.mech.pelvis.position.y,
    roll: rt.mech.torso.rotation.z,
    pitch: rt.mech.torso.rotation.x,
    l: feet[0].y, r: feet[1].y,
    slide: Math.hypot(feet[0].x, feet[0].z),
  });
  if (samples.length > 240) samples.shift();
  if (ghostsOn && samples.length % 8 === 0) {
    const g = rt.mech.root.clone(true);
    g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.18; o.material.depthWrite = false; } });
    scene.add(g);
    history.push(g);
    if (history.length > 3) scene.remove(history.shift());
  }
}

function drawPlot() {
  const c = document.getElementById('plot');
  const ctx = c.getContext('2d');
  const w = c.width, h = c.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#10141a'; ctx.fillRect(0, 0, w, h);
  const series = [
    ['pelvis', '#7dcea0'], ['roll', '#f0c36a'], ['pitch', '#7fb3ff'], ['l', '#e08a8a'], ['r', '#c9a0ff'],
  ];
  for (const [key, col] of series) {
    ctx.strokeStyle = col; ctx.beginPath();
    samples.forEach((s, i) => {
      const x = (i / Math.max(1, samples.length - 1)) * w;
      const v = key === 'pelvis' ? (s.pelvis - 2.2) / 1.2 : key === 'l' || key === 'r' ? s[key] / 1.2 : s[key];
      const y = h * 0.5 - v * h * 0.35;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  const keys = clip.startsWith('limp') ? ANIM.keys.limp : ANIM.keys.walk;
  ctx.fillStyle = '#fff';
  for (const k of keys) ctx.fillRect(k.t * w - 1, 0, 2, 8 * devicePixelRatio);
  const play = (time / clipDuration()) * w;
  ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(play, 0); ctx.lineTo(play, h); ctx.stroke();
  if (rt.transitionAt) {
    const x = Math.min(1, (rt.transitionAt % clipDuration()) / clipDuration()) * w;
    ctx.strokeStyle = '#ff6a3a'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  const markers = (CLIP_MODS[clip] || CLIP_MODS.walk).markers || [];
  ctx.fillStyle = '#9ad';
  for (const m of markers) ctx.fillRect(m.t * w - 1, h - 10, 2, 10);
}

const SLIDERS = {
  walk: [['heavy.amp', 'Houpání TomCat', 0, 0.3], ['light.amp', 'Houpání TinyCat', 0, 0.3], ['shared.lateral', 'Boční posun', 0, 0.2], ['shared.idleAmp', 'Dech', 0, 0.1], ['heavy.stride', 'Krok TomCat', 0.4, 2], ['heavy.stepLift', 'Zdvih TomCat', 0.1, 0.8]],
  run: [['heavy.runAmp', 'Houpání běhu', 0, 0.3], ['heavy.crouch', 'Přikrčení', 0, 0.3], ['shared.runSpeed', 'Rychlost běhu', 1, 8]],
  back: [['shared.backSpeed', 'Rychlost couvání', 0.2, 1], ['shared.backStride', 'Krok couvání', 0.2, 1], ['shared.backLift', 'Zdvih couvání', 0.1, 1], ['heavy.backAmp', 'Houpání couvání', 0, 0.2]],
  strafe: [['shared.strafeSpeed', 'Rychlost úkroku', 0.2, 1]],
  turn: [['shared.shuffleLift', 'Zdvih přešlapu', 0.05, 0.6], ['heavy.turnAmp', 'Houpání otáčení', 0, 0.2], ['shared.limpShuffle', 'Kulhavé otáčení', 0.5, 2.5]],
  arc: [['shared.arcHalf', 'Délka oblouku', 0.2, 0.8], ['shared.arcInner', 'Vnitřní krok', 0.3, 1.2], ['shared.arcOuter', 'Vnější krok', 0.6, 1.8], ['heavy.leanWalk', 'Náklon', 0, 0.2]],
  limpL: [
    ['shared.limpTransitionSec', 'Přechod do postoje', 0.1, 2, 's'],
    ['shared.limpRecoverSec', 'Oprava postoje', 0.1, 2, 's'],
    ['shared.limpStanceDrop', 'Pokles v kolenou', 0, 0.5],
    ['shared.limpStanceShift', 'Posun nad poškozenou', 0, 0.5],
    ['shared.limpStanceRollDeg', 'Náklon k poškozené', 0, 25, '°'],
    ['shared.limpDamagedKneeLimitDeg', 'Ohyb poškozeného kolene', 20, 120, '°'],
    ['shared.limpUnloadRollDeg', 'Odlehčení náklon', 0, 15, '°'],
    ['shared.limpUnloadSec', 'Odlehčení', 0.05, 1, 's'],
    ['shared.limpHealthyStride', 'Krok zdravé nohy', 0.1, 1.4],
    ['shared.limpSpeedScale', 'Rychlost při kulhání (základ 1/3)', 0.1, 1],
    ['shared.limpHealthyLift', 'Zdvih zdravé nohy', 0, 0.6],
    ['shared.limpHealthyStepSec', 'Doba kroku', 0.1, 1.2, 's'],
    ['shared.limpTransferSec', 'Přenos váhy', 0.1, 1.2, 's'],
    ['shared.limpTransferShift', 'Posun nad zdravou', 0, 0.6],
    ['shared.limpTransferRise', 'Zdvih při přenosu', 0, 0.3],
    ['shared.limpRollSpeed', 'Rychlost kymácení', 0.15, 1.5],
    ['shared.limpPelvisRollScale', 'Náklon pánve (svařená s trupem)', 0, 3],
    ['shared.limpTransferArc', 'Vyhoupnutí nad zdravou nohu', 0, 0.4],
    ['shared.limpDamagedUnloadKneeDeg', 'Narovnání kolene', 0, 40, '°'],
    ['shared.limpPelvisMaxStep', 'Max. skok pánve', 0.01, 0.12],
    ['shared.limpKneeDropMax', 'Max. pokles kolene', 0.1, 0.8],
    ['shared.limpDragSec', 'Sunutí', 0.1, 1.5, 's'],
    ['shared.limpSettleSec', 'Dosazení', 0.1, 1.6, 's'],
    ['shared.limpMassLagSec', 'Setrvačnost trupu', 0.08, 0.8, 's'],
    ['shared.limpOvershoot', 'Překmit', 0, 0.4],
    ['shared.limpSettleSink', 'Dosazení stlačení', 0, 0.15],
    ['shared.limpSettleShake', 'Otřes dosednutí', 0, 0.06],
    ['shared.limpArmLagSec', 'Zpoždění paží', 0.05, 0.6, 's'],
    ['shared.limpTransferForwardShare', 'Podíl přesunu vpřed', 0.2, 0.9],
    ['shared.limpTransferPitchDeg', 'Předklon při přesunu', 0, 12, '°'],
    ['shared.limpSwingBack', 'Zadržení při kroku', 0, 0.3],
    ['shared.limpWalkTurnDeg', 'Zatáčení za krok', 5, 45, '°'],
    ['shared.limpTurnStepDeg', 'Otočení na místě', 10, 60, '°'],
    ['heavy.limpTempo', 'Tempo TomCat', 0.5, 1.6],
    ['light.limpTempo', 'Tempo TinyCat', 0.5, 1.8],
    ['shared.sparkSize', 'Jiskry', 0.05, 0.8],
  ],
  idle: [['shared.idleFreq', 'Frekvence dechu', 0.2, 4, 'Hz'], ['shared.idleAmp', 'Dech', 0, 0.1], ['shared.idleFade', 'Útlum klidu', 0.2, 3, 's'], ['heavy.armLag', 'Zpoždění paží', 0.02, 0.4, 's']],
  slip: [
    ['shared.slip.distWalk', 'Skluz chůze', 0.2, 2.4], ['shared.slip.distRun', 'Skluz běhu', 0.3, 2.8],
    ['shared.slip.distBack', 'Skluz couvání', 0.15, 1.8], ['shared.slip.distStand', 'Skluz stoje', 0.08, 1],
    ['shared.slip.distJump', 'Skluz doskoku', 0.3, 2.4], ['shared.slip.durWalk', 'Délka chůze', 0.8, 3.4, 's'],
    ['shared.slip.durRun', 'Délka běhu', 0.8, 3.6, 's'], ['shared.slip.pitch', 'Protináklon', 0, 0.8],
    ['shared.slip.roll', 'Boční náklon', 0, 0.7], ['shared.slip.staggerSpeed', 'Práh dokroku', 0.4, 6],
    ['shared.slip.arcOut', 'Vnější složka zatáčky', 0, 0.8], ['heavy.slipDrop', 'Pokles TomCat', 0.08, 0.6],
    ['light.slipDrop', 'Pokles TinyCat', 0.08, 0.5], ['heavy.slipTempo', 'Tempo TomCat', 0.5, 1.4],
    ['light.slipTempo', 'Tempo TinyCat', 0.6, 1.8], ['heavy.slipFlail', 'Paže TomCat', 0.05, 0.8],
    ['light.slipFlail', 'Paže TinyCat', 0.1, 1], ['heavy.slipShake', 'Otřes TomCat', 0, 0.2],
    ['shared.slip.terrain.water', 'Skluz vody', 0.6, 2], ['shared.slip.terrain.rubble', 'Skluz trosek', 0.4, 1.4],
    ['shared.slip.terrain.forest', 'Skluz lesa', 0.4, 1.4],
  ],
  fall: [['shared.fallLift', 'Zdvih po pádu', 0, 1.4], ['shared.fallDur', 'Pád', 0.3, 2, 's'], ['shared.standDur', 'Vstávání', 0.4, 2.5, 's']],
  shut: [['shared.idleFade', 'Útlum klidu', 0.2, 3, 's']],
};
SLIDERS.limpR = SLIDERS.limpTurnL = SLIDERS.limpTurnR = SLIDERS.limpStrafeL = SLIDERS.limpStrafeR = SLIDERS.limpArcL = SLIDERS.limpArcR = SLIDERS.limpL;

function getPath(path) {
  return path.split('.').reduce((o, k) => o[k], ANIM);
}
function setPath(path, v) {
  const parts = path.split('.');
  const last = parts.pop();
  parts.reduce((o, k) => o[k], ANIM)[last] = v;
}

function renderSliders() {
  const box = document.getElementById('sliders');
  box.innerHTML = '';
  const group = document.createElement('div');
  group.className = 'group';
  group.innerHTML = '<h2>Parametry klipu</h2>';
  const reset = document.createElement('button');
  reset.textContent = 'Obnovit skupinu';
  reset.onclick = () => { resetGroup(clip.startsWith('limp') ? 'limp' : 'shared'); save(); renderSliders(); };
  group.appendChild(reset);
  for (const [path, label, min, max, unit] of (SLIDERS[clip] || SLIDERS.walk)) {
    const lab = document.createElement('label');
    const val = getPath(path);
    lab.innerHTML = `${label} <input type="range" min="${min}" max="${max}" step="0.01" value="${val}"> <b>${Number(val).toFixed(2)}${unit || ''}</b>`;
    const input = lab.querySelector('input');
    input.oninput = () => { setPath(path, Number(input.value)); lab.querySelector('b').textContent = Number(input.value).toFixed(2) + (unit || ''); save(); };
    const one = document.createElement('button');
    one.textContent = '↺';
    one.onclick = () => { setPath(path, path.split('.').reduce((o, k) => o[k], ANIM_DEFAULT)); save(); renderSliders(); };
    lab.appendChild(one);
    group.appendChild(lab);
  }
  box.appendChild(group);
  renderKeys();
}

function renderKeys() {
  const box = document.getElementById('keys');
  box.innerHTML = '';
  const list = clip.startsWith('limp') ? ANIM.keys.limp : (clip === 'walk' || clip === 'run' ? ANIM.keys.walk : null);
  if (!list) return;
  list.forEach((k, i) => {
    const b = document.createElement('button');
    b.textContent = k.id;
    b.onclick = () => showKey(list, i);
    box.appendChild(b);
  });
}

function showKey(list, i) {
  const k = list[i];
  const box = document.getElementById('sliders');
  const group = document.createElement('div');
  group.className = 'group';
  group.innerHTML = `<h2>Klíč ${k.id}</h2>`;
  for (const field of Object.keys(k)) {
    if (field === 'id') continue;
    const lab = document.createElement('label');
    const min = field === 't' ? 0 : -0.4;
    const max = field === 't' ? 1 : field === 'roll' ? 25 : 0.6;
    lab.innerHTML = `${field} <input type="range" min="${min}" max="${max}" step="0.01" value="${k[field]}"> <b>${k[field]}</b>`;
    lab.querySelector('input').oninput = (e) => { k[field] = Number(e.target.value); lab.querySelector('b').textContent = k[field]; save(); };
    group.appendChild(lab);
  }
  box.appendChild(group);
}

function bind() {
  const sel = document.getElementById('clip');
  for (const [id, name] of CLIPS) { const o = document.createElement('option'); o.value = id; o.textContent = name; sel.appendChild(o); }
  sel.onchange = () => { clip = sel.value; document.getElementById('slipCtl').hidden = clip !== 'slip'; resetClip(); renderSliders(); };
  document.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('on', x === b));
    spawn(b.dataset.kind);
  });
  document.getElementById('play').onclick = () => { playing = !playing; document.getElementById('play').textContent = playing ? 'Pauza' : 'Přehrát'; };
  document.getElementById('loop').onclick = (e) => { loop = !loop; e.target.classList.toggle('on', loop); };
  document.getElementById('back').onclick = () => { playing = false; seek(Math.max(0, time - 1 / 30)); };
  document.getElementById('fwd').onclick = () => { playing = false; seek(Math.min(clipDuration(), time + 1 / 30)); };
  document.getElementById('scrub').oninput = (e) => { playing = false; seek((e.target.value / 1000) * clipDuration()); };
  document.getElementById('rate').oninput = (e) => { rate = Number(e.target.value); document.getElementById('ratev').textContent = rate.toFixed(1).replace('.', ',') + '×'; };
  document.getElementById('tread').onchange = (e) => { treadmill = e.target.checked; };
  document.getElementById('ghost').onchange = (e) => { ghostsOn = e.target.checked; if (!ghostsOn) { history.forEach(g => scene.remove(g)); history.length = 0; } };
  document.getElementById('copy').onclick = async () => {
    const payload = document.getElementById('changedOnly').checked ? { version: 1, changed: changedAnim() } : { version: 1, anim: exportAnim() };
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
  };
  document.getElementById('paste').onclick = async () => {
    applyAnimJSON(JSON.parse(await navigator.clipboard.readText()));
    save(); renderSliders();
  };
  document.getElementById('resetAll').onclick = () => { resetAnim(); localStorage.removeItem(STORE); renderSliders(); };
  const selB = document.getElementById('clipB');
  for (const [id, name] of CLIPS) { const o = document.createElement('option'); o.value = id; o.textContent = name; selB.appendChild(o); }
  document.getElementById('transMode').onclick = (e) => { e.target.classList.toggle('on'); };
  document.getElementById('switchNow').onclick = () => {
    const next = selB.value;
    requestTransition(next === 'limpL' || next === 'limpR' ? 'limp' : next === 'shut' ? 'shutdown' : next, 'now');
    clip = next;
    document.getElementById('clip').value = clip;
    document.getElementById('slipCtl').hidden = clip !== 'slip';
    resetClip();
    renderSliders();
  };
  document.getElementById('blend').oninput = (e) => {
    ANIM.shared.transition.blendTime = Number(e.target.value);
    document.getElementById('blendv').textContent = Number(e.target.value).toFixed(2).replace('.', ',') + ' s';
    save();
  };
  document.getElementById('slipEntry').onchange = (e) => { slipUi.entry = e.target.value; resetClip(); };
  document.querySelectorAll('[data-slip-foot]').forEach(b => b.onclick = () => {
    slipUi.foot = Number(b.dataset.slipFoot);
    document.querySelectorAll('[data-slip-foot]').forEach(x => x.classList.toggle('on', x === b));
    resetClip();
  });
  document.getElementById('slipSpeed').oninput = (e) => {
    slipUi.speed = Number(e.target.value);
    document.getElementById('slipSpeedv').textContent = slipUi.speed.toFixed(1).replace('.', ',');
  };
  document.getElementById('slipDir').oninput = (e) => {
    slipUi.dir = Number(e.target.value);
    document.getElementById('slipDirv').textContent = slipUi.dir < 0 ? 'auto' : Math.round(slipUi.dir) + '°';
  };
  document.querySelectorAll('[data-slip-out]').forEach(b => b.onclick = () => {
    slipUi.outcome = b.dataset.slipOut;
    document.querySelectorAll('[data-slip-out]').forEach(x => x.classList.toggle('on', x === b));
    resetClip();
  });
  document.getElementById('slipTerrain').onchange = (e) => { slipUi.terrain = e.target.value; resetClip(); };
  document.getElementById('slipSide').onchange = (e) => { slipUi.landingSide = e.target.value; resetClip(); };
  document.getElementById('slipDisplace').onchange = (e) => { slipUi.forceDisplace = e.target.checked; resetClip(); };
  document.getElementById('slipBlocked').onchange = (e) => { slipUi.forceBlocked = e.target.checked; resetClip(); };
  function triggerFromCurrent(outKind) {
    const map = { walk: 'walk', run: 'run', back: 'back', strafe: 'strafe', arc: 'arc', turn: 'turn', limpL: 'limp', limpR: 'limp', limpTurnL: 'turn', limpTurnR: 'turn', limpStrafeL: 'strafe', limpStrafeR: 'strafe', limpArcL: 'arc', limpArcR: 'arc', idle: 'stand' };
    if (clip !== 'slip' && map[clip]) {
      slipUi.entry = map[clip];
      if (clip.endsWith('L')) slipUi.foot = 0;
      else if (clip.endsWith('R')) slipUi.foot = 1;
      document.getElementById('slipEntry').value = slipUi.entry;
      document.querySelectorAll('[data-slip-foot]').forEach(x => x.classList.toggle('on', Number(x.dataset.slipFoot) === slipUi.foot));
    }
    slipUi.outcome = outKind;
    document.querySelectorAll('[data-slip-out]').forEach(x => x.classList.toggle('on', x.dataset.slipOut === outKind));
    clip = 'slip';
    document.getElementById('clip').value = 'slip';
    document.getElementById('slipCtl').hidden = false;
    resetClip();
    renderSliders();
  }
  document.getElementById('trigSlip').onclick = () => triggerFromCurrent('slip');
  document.getElementById('trigFall').onclick = () => triggerFromCurrent('fall');
  document.getElementById('toggle').onclick = () => document.getElementById('panel').classList.toggle('collapsed');
  let drag = null;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    cam.az -= (e.clientX - drag.x) * 0.008;
    cam.el = Math.max(0.1, Math.min(1.2, cam.el + (e.clientY - drag.y) * 0.008));
    drag = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', e => { cam.dist = Math.max(3, Math.min(22, cam.dist + e.deltaY * 0.01)); }, { passive: true });
  addEventListener('resize', resize);
}

loadSaved();
bind();
spawn('heavy');
renderSliders();
resize();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(rt.clock.getDelta(), 0.05) * (playing ? rate : 0);
  if (playing || dt === 0) drive(playing ? dt : 0);
  const t = rt.clock.elapsedTime;
  poseMech(t, Math.max(dt, 0.0001));
  updateSmoke(dt, t);
  updateDust(dt);
  updateSparks(dt);
  updateSlipFx(dt);
  if (playing) record();
  placeCam();
  renderer.render(scene, rt.camera);
  drawPlot();
  document.getElementById('scrub').value = String(Math.round((time / clipDuration()) * 1000));
}
frame();

window.__lab = { ANIM, sampleKeys, state: () => ({ clip, time, kind }) };

const limpDamageBtn = document.getElementById('limpDamage');
const limpRepairBtn = document.getElementById('limpRepair');
if (limpDamageBtn) limpDamageBtn.onclick = () => {
  const right = clip === 'limpR';
  S.legDmg = right ? [0, 85] : [85, 0];
  limpLabHold = 'damaged';
};
if (limpRepairBtn) limpRepairBtn.onclick = () => { S.legDmg = [0, 0]; limpLabHold = 'repaired'; };
