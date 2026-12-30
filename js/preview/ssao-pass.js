import {
  DepthTexture, DepthFormat, UnsignedIntType, MeshNormalMaterial, WebGLRenderTarget,
  ShaderMaterial, UniformsUtils, Color,
} from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Compact WebGL SSAO. Three r188 ships SSAO only as a TSL node, so the preview uses this pass.
const SSAOShader = {
  uniforms: {
    tNormal: { value: null },
    tDepth: { value: null },
    resolution: { value: null },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 100 },
    radius: { value: 0.45 },
    intensity: { value: 0.38 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform vec2 resolution;
    uniform float cameraNear;
    uniform float cameraFar;
    uniform float radius;
    uniform float intensity;
    varying vec2 vUv;
    float viewZ(float d) {
      float z = d * 2.0 - 1.0;
      return (2.0 * cameraNear * cameraFar) / (cameraFar + cameraNear - z * (cameraFar - cameraNear));
    }
    void main() {
      float depth = texture2D(tDepth, vUv).x;
      if (depth > 0.999) { gl_FragColor = vec4(1.0); return; }
      float z = viewZ(depth);
      vec3 n = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
      float occ = 0.0;
      vec2 px = radius / resolution;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec2 off = vec2(cos(a), sin(a)) * px * (1.0 + float(i) * 0.35);
        float sz = viewZ(texture2D(tDepth, vUv + off).x);
        float dz = z - sz;
        occ += step(0.02, dz) * (1.0 - smoothstep(0.02, radius * 2.5, dz));
      }
      float ao = 1.0 - intensity * (occ / 8.0) * (0.65 + 0.35 * n.z);
      gl_FragColor = vec4(vec3(ao), 1.0);
    }
  `,
};

const CompositeShader = {
  uniforms: { tDiffuse: { value: null }, tAO: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tAO;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float ao = texture2D(tAO, vUv).r;
      gl_FragColor = vec4(c.rgb * ao, c.a);
    }
  `,
};

export class SimpleSSAOPass extends Pass {
  constructor(scene, camera, width, height) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.normalMaterial = new MeshNormalMaterial();
    this.depthTexture = new DepthTexture(width, height);
    this.depthTexture.format = DepthFormat;
    this.depthTexture.type = UnsignedIntType;
    this.normalTarget = new WebGLRenderTarget(width, height, { depthTexture: this.depthTexture });
    this.aoTarget = new WebGLRenderTarget(width, height);
    this.ssaoMaterial = new ShaderMaterial({
      uniforms: UniformsUtils.clone(SSAOShader.uniforms),
      vertexShader: SSAOShader.vertexShader,
      fragmentShader: SSAOShader.fragmentShader,
    });
    this.compositeMaterial = new ShaderMaterial({
      uniforms: UniformsUtils.clone(CompositeShader.uniforms),
      vertexShader: CompositeShader.vertexShader,
      fragmentShader: CompositeShader.fragmentShader,
    });
    this.quad = new FullScreenQuad(this.ssaoMaterial);
    this.clearColor = new Color(0, 0, 0);
  }
  setSize(width, height) {
    this.normalTarget.setSize(width, height);
    this.aoTarget.setSize(width, height);
  }
  render(renderer, writeBuffer, readBuffer) {
    const prev = this.scene.overrideMaterial;
    this.scene.overrideMaterial = this.normalMaterial;
    renderer.setRenderTarget(this.normalTarget);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.scene.overrideMaterial = prev;

    this.ssaoMaterial.uniforms.tNormal.value = this.normalTarget.texture;
    this.ssaoMaterial.uniforms.tDepth.value = this.depthTexture;
    this.ssaoMaterial.uniforms.resolution.value = [this.normalTarget.width, this.normalTarget.height];
    this.ssaoMaterial.uniforms.cameraNear.value = this.camera.near;
    this.ssaoMaterial.uniforms.cameraFar.value = this.camera.far;
    this.quad.material = this.ssaoMaterial;
    renderer.setRenderTarget(this.aoTarget);
    this.quad.render(renderer);

    this.compositeMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    this.compositeMaterial.uniforms.tAO.value = this.aoTarget.texture;
    this.quad.material = this.compositeMaterial;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() {
    this.normalTarget.dispose();
    this.aoTarget.dispose();
    this.ssaoMaterial.dispose();
    this.compositeMaterial.dispose();
    this.normalMaterial.dispose();
    this.quad.dispose();
  }
}
