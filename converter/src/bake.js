// Renders every animation slot of the avatar into frames (one image per layer per frame).
import * as THREE from 'three';
import { applyLayer, LAYER_BODY, LAYER_HAIR, LAYER_CLOTH } from './avatar.js';

const SUPERSAMPLE = 2;
const SIM_DT = 1 / 60;

export class Baker {
  /**
   * @param {object} opts
   *  vrm, splits, heightM: avatar height in meters
   *  heightPx: avatar height in output pixels
   *  yawDeg: how much the avatar is turned toward the viewer (0 = pure side view)
   */
  constructor({ vrm, splits, heightM, heightPx, yawDeg, physicsLayers }) {
    this.vrm = vrm;
    this.splits = splits;
    this.heightM = heightM;
    this.heightPx = heightPx;
    this.ppm = heightPx / heightM; // output pixels per meter
    this.physicsLayers = physicsLayers && (splits.layerHasContent[1] || splits.layerHasContent[2]);

    // working area around the feet anchor (in avatar heights)
    this.areaW = 2.2;
    this.areaUp = 1.55;
    this.areaDown = 0.35;
    this.outW = Math.ceil(this.areaW * heightPx);
    this.outH = Math.ceil((this.areaUp + this.areaDown) * heightPx);
    this.anchorX = this.outW / 2;           // anchor (feet center) in output pixels
    this.anchorY = this.areaUp * heightPx;

    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.outW * SUPERSAMPLE, this.outH * SUPERSAMPLE, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;
    const maxSize = this.renderer.capabilities.maxTextureSize;
    if (this.outW * SUPERSAMPLE > maxSize || this.outH * SUPERSAMPLE > maxSize) throw new Error('Render size too large for this GPU, pick a lower quality.');

    this.scene = new THREE.Scene();
    const light = new THREE.DirectionalLight(0xffffff, Math.PI);
    light.position.set(0.4, 1.0, 1.2).normalize();
    this.scene.add(light);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));

    this.holder = new THREE.Group();
    // VRM faces +Z after rotateVRM0. Turn it so it faces screen-right (+X), then back toward the viewer by yaw.
    this.holder.rotation.y = (90 - yawDeg) * Math.PI / 180;
    this.holder.add(vrm.scene);
    this.scene.add(this.holder);

    const halfW = (this.areaW * heightM) / 2;
    this.camera = new THREE.OrthographicCamera(-halfW, halfW, this.areaUp * heightM, -this.areaDown * heightM, -50, 50);
    this.camera.position.set(0, 0, 10);

    const n = this.outW * this.outH * SUPERSAMPLE * SUPERSAMPLE * 4;
    this.bufBlack = new Uint8Array(n);
    this.bufWhite = new Uint8Array(n);

    this.materials = new Set();
    vrm.scene.traverse((o) => {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => this.materials.add(m));
    });
  }

  dispose() {
    this.scene.remove(this.holder);
    this.holder.remove(this.vrm.scene);
    applyLayer(this.splits, -1);
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
  }

  _renderPass(layer, clearColor, buf) {
    const r = this.renderer;
    r.setClearColor(clearColor, 1);
    r.clear(true, true, true);
    if (layer !== LAYER_BODY) {
      // depth pre-pass with the whole avatar so hidden parts of this layer are not drawn
      applyLayer(this.splits, -1);
      for (const m of this.materials) m.colorWrite = false;
      r.render(this.scene, this.camera);
      for (const m of this.materials) m.colorWrite = true;
    }
    applyLayer(this.splits, layer);
    r.render(this.scene, this.camera);
    const gl = r.getContext();
    gl.readPixels(0, 0, this.outW * SUPERSAMPLE, this.outH * SUPERSAMPLE, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  }

  /**
   * Render one layer at the current pose. Returns a cropped straight-alpha RGBA image with its offset
   * relative to the feet anchor, or null when empty.
   */
  _captureLayer(layer) {
    this._renderPass(layer, 0x000000, this.bufBlack);
    this._renderPass(layer, 0xffffff, this.bufWhite);
    const W = this.outW, H = this.outH, SW = W * SUPERSAMPLE, SH = H * SUPERSAMPLE;
    const out = new Float32Array(W * H * 4); // premultiplied
    let minX = W, minY = H, maxX = -1, maxY = -1;
    const ss2 = SUPERSAMPLE * SUPERSAMPLE;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let sy = 0; sy < SUPERSAMPLE; sy++) {
          // readPixels is bottom-up
          const row = SH - 1 - (y * SUPERSAMPLE + sy);
          for (let sx = 0; sx < SUPERSAMPLE; sx++) {
            const i = (row * SW + x * SUPERSAMPLE + sx) * 4;
            const kb = this.bufBlack, kw = this.bufWhite;
            const alpha = 1 - ((kw[i] - kb[i]) + (kw[i + 1] - kb[i + 1]) + (kw[i + 2] - kb[i + 2])) / (3 * 255);
            r += kb[i]; g += kb[i + 1]; b += kb[i + 2]; a += Math.min(1, Math.max(0, alpha));
          }
        }
        const o = (y * W + x) * 4;
        out[o] = r / ss2 / 255; out[o + 1] = g / ss2 / 255; out[o + 2] = b / ss2 / 255; out[o + 3] = a / ss2;
        if (out[o + 3] > 0.01) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = ((y + minY) * W + (x + minX)) * 4;
        const d = (y * w + x) * 4;
        const a = out[s + 3];
        if (a <= 0.01) continue;
        data[d] = Math.min(255, Math.round(out[s] / a * 255));
        data[d + 1] = Math.min(255, Math.round(out[s + 1] / a * 255));
        data[d + 2] = Math.min(255, Math.round(out[s + 2] / a * 255));
        data[d + 3] = Math.round(a * 255);
      }
    }
    return { data, w, h, ox: minX - this.anchorX, oy: minY - this.anchorY };
  }

  _boneY(name) {
    const node = this.vrm.humanoid.getRawBoneNode(name);
    if (!node) return null;
    const v = new THREE.Vector3();
    node.getWorldPosition(v);
    // world y relative to the anchor -> output pixels, y down
    return Math.round(-(v.y - this.holder.position.y) * this.ppm);
  }

  _setCamera() {
    this.camera.position.set(this.holder.position.x, this.holder.position.y, 10);
    this.camera.updateMatrixWorld();
  }

  _step(mixer, dt, vel) {
    // virtual movement so spring bones react: vel in avatar heights per second (x forward, y down)
    this.holder.position.x += vel[0] * this.heightM * dt;
    this.holder.position.y -= vel[1] * this.heightM * dt;
    this.holder.updateMatrixWorld(true);
    mixer.update(dt);
    this.vrm.update(dt);
  }

  /**
   * Bake one clip. Returns frames: [{layers:[img|null x3], pivots:[hairPivotY, clothPivotY]}]
   */
  async bakeClip(clip, { fps, loop, vel = [0, 0], onFrame }) {
    const vrm = this.vrm;
    vrm.humanoid.resetNormalizedPose();
    this.holder.position.set(0, 0, 0);
    this.holder.updateMatrixWorld(true);
    const mixer = new THREE.AnimationMixer(vrm.scene);
    const action = mixer.clipAction(clip);
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = true;
    action.play();
    mixer.update(0);
    vrm.update(0);
    vrm.springBoneManager?.reset();

    const duration = Math.max(clip.duration, 1 / fps);
    // warm up the hair physics
    if (loop) {
      const warm = Math.max(1.5, duration * 2);
      const loops = Math.ceil(warm / duration);
      const steps = Math.round((loops * duration) / SIM_DT);
      const dt = (loops * duration) / steps;
      for (let i = 0; i < steps; i++) this._step(mixer, dt, vel);
    } else {
      action.paused = true;
      for (let i = 0; i < 60; i++) this._step(mixer, SIM_DT, vel);
      action.paused = false;
    }

    const count = loop ? Math.max(1, Math.round(duration * fps)) : Math.max(1, Math.floor(duration * fps) + 1);
    const frames = [];
    for (let f = 0; f < count; f++) {
      if (f > 0) {
        const span = 1 / fps;
        const steps = Math.max(1, Math.round(span / SIM_DT));
        for (let i = 0; i < steps; i++) this._step(mixer, span / steps, vel);
      }
      this._setCamera();
      this.vrm.scene.updateMatrixWorld(true);
      const layers = [this._captureLayer(LAYER_BODY), null, null];
      if (this.physicsLayers) {
        if (this.splits.layerHasContent[LAYER_HAIR]) layers[1] = this._captureLayer(LAYER_HAIR);
        if (this.splits.layerHasContent[LAYER_CLOTH]) layers[2] = this._captureLayer(LAYER_CLOTH);
      }
      frames.push({ layers, pivots: [this._boneY('head'), this._boneY('hips')] });
      applyLayer(this.splits, -1);
      if (onFrame) await onFrame(f, count);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(vrm.scene);
    vrm.humanoid.resetNormalizedPose();
    return frames;
  }
}
