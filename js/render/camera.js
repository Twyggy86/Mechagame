import * as THREE from 'three';
import { MECH_SCALE } from '../data/rules.js';
import { worldToHex } from '../core/hex.js';
import { rt } from '../core/runtime.js';
import { H } from '../core/world.js';

export function viewSize() { return { w: rt.canvas.clientWidth, h: rt.canvas.clientHeight }; }

export function resize() {
  const { w, h } = viewSize();
  rt.renderer.setSize(w, h, false);
  const asp = w / h;
  // baseHalf is half-height in world units at zoom 1; on portrait screens widen slightly
  let hh = rt.cam.baseHalf / rt.cam.zoom;
  if (asp < 1) hh *= Math.min(1.9, 1 / asp * 0.82);
  rt.camera.left = -hh * asp; rt.camera.right = hh * asp; rt.camera.top = hh; rt.camera.bottom = -hh;
  rt.camera.updateProjectionMatrix();
}

export function placeCamera() {
  const el = Math.atan(1 / Math.SQRT2); // true isometric elevation ~35.26°
  const d = 70;
  let shake = rt.camShake || 0;
  // Landing shake fades in instead of jumping to full offset on the contact frame.
  if (rt.landShakeAmp) {
    const env = Math.sin(Math.PI * Math.min(1, (rt.landShakeT || 0) / rt.landShakeDur));
    shake += rt.landShakeAmp * env * Math.sin((rt.landShakeT || 0) * 55);
    if ((rt.landShakeT || 0) >= rt.landShakeDur) rt.landShakeAmp = 0;
  }
  rt.camera.position.set(
    rt.cam.target.x + d * Math.cos(el) * Math.sin(rt.cam.az) + shake,
    rt.cam.target.y + d * Math.sin(el) + shake * 0.4,
    rt.cam.target.z + d * Math.cos(el) * Math.cos(rt.cam.az),
  );
  rt.camera.lookAt(rt.cam.target);
  rt.camShake *= 0.82;
}

export function centerOnMech() {
  rt.cam.target.set(rt.mech.root.position.x, rt.mech.root.position.y + 1.5 * MECH_SCALE, rt.mech.root.position.z);
}

// Orbit the view around the hex the mech stands on, so that hex stays at the same screen point.
export function rotateAroundMech(delta) {
  const mx = rt.mech.root.position.x;
  const mz = rt.mech.root.position.z;
  const dx = rt.cam.target.x - mx;
  const dz = rt.cam.target.z - mz;
  const c = Math.cos(delta), s = Math.sin(delta);
  rt.cam.target.x = mx + dx * c + dz * s;
  rt.cam.target.z = mz - dx * s + dz * c;
  rt.cam.az += delta;
}

export function screenToGround(cx, cy, planeY = 0) {
  const rect = rt.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
  rt.raycaster.setFromCamera(ndc, rt.camera);
  const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
  const p = new THREE.Vector3();
  rt.raycaster.ray.intersectPlane(pl, p);
  return p;
}

export function pick(cx, cy) {
  const rect = rt.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
  rt.raycaster.setFromCamera(ndc, rt.camera);
  if (rt.arrowsVisible) {
    const hits = rt.raycaster.intersectObjects(rt.arrows, false);
    if (hits.length) return { arrow: hits[0].object.userData.dir };
  }
  const hits = rt.raycaster.intersectObjects(rt.pickables, false);
  if (hits.length) return { hex: hits[0].object.userData.hex };
  // fallback: ground projection
  const p = screenToGround(cx, cy, 0);
  if (p) { const c = worldToHex(p.x, p.z); const h = H(c.q, c.r); if (h) return { hex: h }; }
  return {};
}

export function setZoom(z) { rt.cam.zoom = THREE.MathUtils.clamp(z, 0.45, 3); resize(); }

export function panBy(dx, dy) {
  const { w, h } = viewSize();
  const worldPerPx = (rt.camera.top - rt.camera.bottom) / h;
  // screen right vector and screen up vector projected on ground
  const right = new THREE.Vector3().setFromMatrixColumn(rt.camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(rt.camera.matrixWorld, 1);
  const move = new THREE.Vector3();
  move.addScaledVector(right, -dx * worldPerPx);
  // vertical screen drag moves along ground in camera forward direction
  const fwd = new THREE.Vector3(up.x, 0, up.z).normalize();
  const scale = 1 / Math.max(0.2, Math.hypot(up.x, up.z));
  move.addScaledVector(fwd, dy * worldPerPx * scale);
  rt.cam.target.add(move);
  const lim = 26; rt.cam.target.x = THREE.MathUtils.clamp(rt.cam.target.x, -lim, lim); rt.cam.target.z = THREE.MathUtils.clamp(rt.cam.target.z, -lim, lim);
}
