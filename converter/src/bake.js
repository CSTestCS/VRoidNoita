// Renders every animation slot of the avatar into frames (one image per layer per frame).
import * as THREE from 'three';
import { applyLayer, LAYER_BODY, LAYER_HAIR, LAYER_CLOTH, LAYER_ARM } from './avatar.js';
import { scaleImage } from './pack.js';
import { armHoldPose } from './procedural.js';

// Physics shape variants: the hair/cloth layers are baked again with a steady force on the spring bones,
// so in game the mod can blend toward "blown back", "blown forward", "lifted" and "pulled down" shapes.
// Directions are in bake space: the avatar faces +X (screen right), +Y is up.
export const VARIANTS = [
  { id: 'back', dir: [-1, 0.15, 0] },
  { id: 'front', dir: [1, 0.15, 0] },
  { id: 'up', dir: [0, 1, 0] },
  { id: 'down', dir: [0, -1, 0] },
];
export const VARIANT_SCALE = 0.7; // variants are stored a bit smaller to save atlas space
const FORCE_BASE = 0.18;
const FORCE_STIFF = 0.25;

const SUPERSAMPLE = 2;
const SIM_DT = 1 / 60;

export class Baker {
  /**
   * @param {object} opts
   *  vrm, splits, heightM: avatar height in meters
   *  heightPx: avatar height in output pixels
   *  yawDeg: how much the avatar is turned toward the viewer (0 = pure side view)
   */
  constructor({ vrm, splits, heightM, heightPx, yawDeg, physicsLayers, variants = true, arm = false }) {
    this.variants = variants;
    this.arm = arm && splits.layerHasContent[LAYER_ARM];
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
    if (layer === LAYER_HAIR || layer === LAYER_CLOTH) {
      // depth pre-pass with the avatar (without the separately drawn arm) so hidden parts of this layer are not drawn
      applyLayer(this.splits, this.arm ? [LAYER_BODY, LAYER_HAIR, LAYER_CLOTH] : -1);
      for (const m of this.materials) m.colorWrite = false;
      r.render(this.scene, this.camera);
      for (const m of this.materials) m.colorWrite = true;
    }
    if (layer === LAYER_BODY && !this.arm && !this.physicsLayers) applyLayer(this.splits, -1);
    else applyLayer(this.splits, layer);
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

  _boneXY(name) {
    const node = this.vrm.humanoid.getRawBoneNode(name);
    if (!node) return null;
    const v = new THREE.Vector3();
    node.getWorldPosition(v);
    return [Math.round((v.x - this.holder.position.x) * this.ppm), Math.round(-(v.y - this.holder.position.y) * this.ppm)];
  }

  // add a steady force to every hair/cloth spring joint (null = restore)
  _setSpringForce(dir) {
    const mgr = this.vrm.springBoneManager;
    if (!mgr) return;
    if (!this._springOrig) {
      this._springOrig = new Map();
      for (const j of mgr.joints) this._springOrig.set(j, { dir: j.settings.gravityDir.clone(), power: j.settings.gravityPower });
    }
    const f = new THREE.Vector3();
    for (const [j, o] of this._springOrig) {
      if (!dir) {
        j.settings.gravityDir.copy(o.dir);
        j.settings.gravityPower = o.power;
        continue;
      }
      // strength relative to the joint stiffness so stiff and floppy parts both bend visibly
      const strength = FORCE_BASE + j.settings.stiffness * FORCE_STIFF;
      f.set(dir[0], dir[1], dir[2]).normalize().multiplyScalar(strength).addScaledVector(o.dir, o.power);
      j.settings.gravityPower = f.length();
      j.settings.gravityDir.copy(f.normalize());
    }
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
   * Simulate a clip from its start and call capture(frameIndex) at every output frame.
   */
  async _runClip(clip, { fps, loop, vel, onFrame }, capture) {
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
    for (let f = 0; f < count; f++) {
      if (f > 0) {
        const span = 1 / fps;
        const steps = Math.max(1, Math.round(span / SIM_DT));
        for (let i = 0; i < steps; i++) this._step(mixer, span / steps, vel);
      }
      this._setCamera();
      this.vrm.scene.updateMatrixWorld(true);
      capture(f);
      applyLayer(this.splits, -1);
      if (onFrame) await onFrame(f, count);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(vrm.scene);
    vrm.humanoid.resetNormalizedPose();
    return count;
  }

  /**
   * Bake one clip. Returns frames:
   * [{ layers:[body, hair, cloth], pivots:[hairPivotY, clothPivotY], shoulder:[x,y]|null,
   *    variants:{ hair:[back,front,up,down], cloth:[...] } }]
   */
  async bakeClip(clip, { fps, loop, vel = [0, 0], onFrame }) {
    const frames = [];
    const hasHair = this.physicsLayers && this.splits.layerHasContent[LAYER_HAIR];
    const hasCloth = this.physicsLayers && this.splits.layerHasContent[LAYER_CLOTH];
    const doVariants = this.variants && (hasHair || hasCloth) && this.vrm.springBoneManager;
    const passes = 1 + (doVariants ? VARIANTS.length : 0);
    let pass = 0;
    const progress = onFrame ? async (f, n) => onFrame(pass * n + f, n * passes) : null;

    await this._runClip(clip, { fps, loop, vel, onFrame: progress }, (f) => {
      const layers = [this._captureLayer(LAYER_BODY), null, null];
      if (hasHair) layers[1] = this._captureLayer(LAYER_HAIR);
      if (hasCloth) layers[2] = this._captureLayer(LAYER_CLOTH);
      frames.push({
        layers,
        pivots: [this._boneY('head'), this._boneY('hips')],
        shoulder: this.arm ? this._boneXY('leftUpperArm') : null,
        variants: { hair: [], cloth: [] },
      });
    });

    if (doVariants) {
      for (let vi = 0; vi < VARIANTS.length; vi++) {
        pass = vi + 1;
        this._setSpringForce(VARIANTS[vi].dir);
        try {
          await this._runClip(clip, { fps, loop, vel, onFrame: progress }, (f) => {
            const fr = frames[f];
            if (!fr) return;
            const shrink = (im) => (im ? scaleImage(im, VARIANT_SCALE) : null);
            fr.variants.hair[vi] = hasHair ? shrink(this._captureLayer(LAYER_HAIR)) : null;
            fr.variants.cloth[vi] = hasCloth ? shrink(this._captureLayer(LAYER_CLOTH)) : null;
          });
        } finally {
          this._setSpringForce(null);
        }
      }
    }
    return frames;
  }

  /**
   * Bake the back arm once, stretched forward with a closed hand.
   * Returns { img (offsets relative to the shoulder), hand:[x,y] relative to the shoulder } or null.
   */
  bakeArm() {
    if (!this.arm) return null;
    const vrm = this.vrm;
    vrm.humanoid.resetNormalizedPose();
    this.holder.position.set(0, 0, 0);
    this.holder.updateMatrixWorld(true);
    armHoldPose(vrm);
    vrm.springBoneManager?.reset();
    for (let i = 0; i < 90; i++) vrm.update(SIM_DT); // let sleeve physics settle
    this._setCamera();
    vrm.scene.updateMatrixWorld(true);
    const shoulder = this._boneXY('leftUpperArm');
    const handA = this._boneXY('leftHand');
    const handB = this._boneXY('leftMiddleProximal') || handA;
    const img = this._captureLayer(LAYER_ARM);
    applyLayer(this.splits, -1);
    vrm.humanoid.resetNormalizedPose();
    vrm.update(0);
    if (!img || !shoulder || !handA) return null;
    // grip point: between the wrist and the knuckles
    const grip = [(handA[0] + handB[0]) / 2 - shoulder[0], (handA[1] + handB[1]) / 2 - shoulder[1]];
    // _captureLayer offsets are relative to the feet anchor; make them relative to the shoulder
    img.ox -= shoulder[0];
    img.oy -= shoulder[1];
    return { img, hand: grip };
  }
}
