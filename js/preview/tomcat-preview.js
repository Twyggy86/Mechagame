import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildHeavy } from '../models/heavy.js';
import { buildTomcatHD, countTriangles, PAINTS } from '../models/tomcat-hd.js';
import { MECH_SCALE_DEFAULT } from '../data/rules.js';
import { SimpleSSAOPass } from './ssao-pass.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2128);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 2.3, 0);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

scene.add(new THREE.HemisphereLight(0xd5e2f0, 0x3a342c, 0.55));
const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
key.position.set(6, 10, 5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -8;
key.shadow.camera.right = 8;
key.shadow.camera.top = 8;
key.shadow.camera.bottom = -8;
key.shadow.bias = -0.0004;
scene.add(key);
const rim = new THREE.DirectionalLight(0x8fb4ff, 0.55);
rim.position.set(-6, 4, -5);
scene.add(rim);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(9, 48),
  new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.92, metalness: 0.04 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

let paint = 'olive';
let hd = buildTomcatHD(paint);
scene.add(hd.root);

const old = buildHeavy(false);
old.root.visible = false;
scene.add(old.root);

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
const ssaoPass = new SimpleSSAOPass(scene, camera, 1, 1);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.4, 0.88);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(ssaoPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

let useSSAO = true;
let useBloom = true;
let view = 'front34';

const VIEWS = {
  front: { pos: [0, 2.5, 9.2], target: [0, 2.3, 0.2] },
  rear: { pos: [0, 2.6, -9.2], target: [0, 2.3, -0.2] },
  left: { pos: [-9.4, 2.5, 0.2], target: [0, 2.3, 0] },
  front34: { pos: [6.4, 3.4, 7.2], target: [0, 2.3, 0.2] },
  rear34: { pos: [-5.2, 6.4, -6.6], target: [0, 2.4, -0.2] },
  torso: { pos: [1.3, 3.9, 5.1], target: [0, 3.45, 0.15] },
  compare: { pos: [8.5, 7.2, 8.5], target: [0, 1.6, 0] },
};

function setView(name) {
  view = name;
  const compare = name === 'compare';
  old.root.visible = compare;
  hd.root.scale.setScalar(compare ? MECH_SCALE_DEFAULT : 1);
  old.root.scale.setScalar(MECH_SCALE_DEFAULT);
  hd.root.position.set(compare ? 1.7 : 0, 0, 0);
  old.root.position.set(compare ? -1.7 : 0, 0, 0);
  const v = VIEWS[name] || VIEWS.front34;
  camera.position.set(...v.pos);
  controls.target.set(...v.target);
  controls.update();
  document.getElementById('cap').textContent = compare ? 'Left: current TomCat    Right: HD TomCat    game scale 0.75' : 'Drag to orbit';
}

function rebuild(nextPaint) {
  paint = nextPaint;
  scene.remove(hd.root);
  hd = buildTomcatHD(paint);
  scene.add(hd.root);
  setView(view);
}

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  ssaoPass.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

const paintSel = document.getElementById('paint');
for (const [id, p] of Object.entries(PAINTS)) {
  const opt = document.createElement('option');
  opt.value = id; opt.textContent = p.name;
  paintSel.appendChild(opt);
}
paintSel.addEventListener('change', () => rebuild(paintSel.value));
document.getElementById('ssao').addEventListener('change', (e) => { useSSAO = e.target.checked; ssaoPass.enabled = useSSAO; });
document.getElementById('bloom').addEventListener('change', (e) => { useBloom = e.target.checked; bloomPass.enabled = useBloom; });
document.querySelectorAll('[data-view]').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));

function frame() {
  controls.update();
  ssaoPass.enabled = useSSAO && view !== 'compare';
  bloomPass.enabled = useBloom;
  if (useSSAO || useBloom) composer.render();
  else renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
setView('front34');
requestAnimationFrame(frame);

window.__tomcatPreview = {
  setView,
  setPaint: (id) => { paintSel.value = id; rebuild(id); },
  setPost: (ssao, bloom) => {
    useSSAO = ssao; useBloom = bloom;
    document.getElementById('ssao').checked = ssao;
    document.getElementById('bloom').checked = bloom;
  },
  shotMode: (on) => document.body.classList.toggle('shot', !!on),
  triangles: () => countTriangles(hd.root),
  ready: true,
};
