import * as THREE from 'three';
import { rt } from '../core/runtime.js';

export function initScene() {
  const canvas = document.getElementById('c');
  rt.canvas = canvas;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  rt.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x171c22);
  scene.fog = new THREE.Fog(0x171c22, 55, 110);
  scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x3a3328, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
  sun.position.set(14, 26, 10); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  scene.add(sun); scene.add(sun.target);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 0.7); rim.position.set(-12, 8, -12); scene.add(rim);

  // base plate under the map
  { const m = new THREE.Mesh(new THREE.CylinderGeometry(27, 28, 1.2, 6), new THREE.MeshStandardMaterial({ color: 0x232a31, flatShading: true, roughness: 1 }));
    m.position.y = -1.25; m.receiveShadow = true; scene.add(m); }

  rt.scene = scene;
  rt.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
  rt.clock = new THREE.Clock();
  rt.puffGeo = new THREE.DodecahedronGeometry(1, 0);
  rt.smokeGroup = new THREE.Group(); scene.add(rt.smokeGroup);
  rt.routeGroup = new THREE.Group(); scene.add(rt.routeGroup);
  rt.arrowGroup = new THREE.Group(); scene.add(rt.arrowGroup);
  rt.deco = new THREE.Group(); scene.add(rt.deco);
}
