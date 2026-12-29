import * as THREE from 'three';
import { TEST_HEX } from '../data/maps/test.js';
import { R, dirVec, hexToWorld } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { H, topY } from '../core/world.js';
import { prism } from './map.js';

export function textSprite(text, fg, bg, border) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.strokeStyle = border; g.lineWidth = 8;
  const rr = 26;
  g.beginPath(); g.moveTo(rr, 6); g.arcTo(506, 6, 506, 122, rr); g.arcTo(506, 122, 6, 122, rr); g.arcTo(6, 122, 6, 6, rr); g.arcTo(6, 6, 506, 6, rr); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = fg; g.font = 'bold 62px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 68, 480);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.renderOrder = 20;
  return sp;
}

// permanent labels of the test hexes
export function addTestHexMarkers() {
  for (const [k, kind] of Object.entries(TEST_HEX)) {
    const [q, r] = k.split(',').map(Number); const h = H(q, r);
    const c = hexToWorld(q, r);
    const col = kind === 'slip' ? 0xffb020 : 0xff3b6b;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.8, 0.11, 6, 6), new THREE.MeshBasicMaterial({ color: col }));
    ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 6; ring.position.set(c.x, topY(h) + 0.08, c.z); rt.scene.add(ring);
    const disc = new THREE.Mesh(prism(R * 0.8, 0.04), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
    disc.position.set(c.x, topY(h) + 0.04, c.z); rt.scene.add(disc);
    const lab = textSprite(kind === 'slip' ? 'TEST: UKLOUZNUTÍ' : 'TEST: PÁD', '#ffffff', kind === 'slip' ? 'rgba(150,90,0,.92)' : 'rgba(150,20,50,.92)', '#ffffff');
    lab.scale.set(3.6, 0.9, 1);
    const outward = kind === 'slip' ? dirVec(1) : dirVec(5); // slip: south, fall: north-east, away from the start
    lab.position.set(c.x + outward.x * 1.6, topY(h) + 2.4, c.z + outward.z * 1.6);
    rt.scene.add(lab);
    // pole
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 5), new THREE.MeshBasicMaterial({ color: col }));
    pole.position.set(c.x + outward.x * 1.6, topY(h) + 1.0, c.z + outward.z * 1.6); rt.scene.add(pole);
    lab.position.x += 0;
  }
}
