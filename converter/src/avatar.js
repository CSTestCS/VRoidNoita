// Loading a VRM and splitting its meshes into render layers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

export const LAYER_BODY = 0;
export const LAYER_HAIR = 1;   // physics parts attached to the head (hair, ears, head accessories)
export const LAYER_CLOTH = 2;  // physics parts attached elsewhere (skirt, coat tails, ribbons, tail)
export const LAYER_NAMES = ['body', 'hair', 'cloth'];

export async function loadVRM(arrayBuffer) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser, { autoUpdateHumanBones: true }));
  const gltf = await loader.parseAsync(arrayBuffer, '');
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('This file is not a VRM avatar (no VRM extension found).');
  if (!vrm.humanoid) throw new Error('This VRM has no humanoid bone mapping.');

  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  if (VRMUtils.combineSkeletons) VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((o) => { o.frustumCulled = false; });

  const title = vrm.meta?.name || vrm.meta?.title || 'avatar';
  const author = Array.isArray(vrm.meta?.authors) ? vrm.meta.authors.join(', ') : (vrm.meta?.author || '');
  return { vrm, gltf, title, author };
}

/** Avatar height (feet to the top of the hair) in meters, measured in the rest pose. */
export function measureAvatar(vrm) {
  vrm.humanoid.resetNormalizedPose();
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Vector3();
  vrm.scene.traverse((o) => {
    if (!o.isSkinnedMesh && !o.isMesh) return;
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) {
      tmp.fromBufferAttribute(pos, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, tmp);
      tmp.applyMatrix4(o.matrixWorld);
      box.expandByPoint(tmp);
    }
  });
  const height = Math.max(0.3, box.max.y - Math.min(0, box.min.y));
  return { height, box };
}

function humanoidBoneSet(vrm, names) {
  const set = new Set();
  for (const n of names) {
    const node = vrm.humanoid.getRawBoneNode(n);
    if (node) set.add(node);
  }
  return set;
}

/**
 * Decide which layer each spring-bone joint belongs to.
 * Chains hanging from the head become the hair layer, everything else that is not a bust
 * becomes the cloth layer. Returns Map<bone Object3D, layer>.
 */
export function classifySpringBones(vrm, { enabled = true } = {}) {
  const map = new Map();
  if (!enabled || !vrm.springBoneManager) return map;
  const headBones = humanoidBoneSet(vrm, ['head', 'neck', 'leftEye', 'rightEye', 'jaw']);
  const humanoidBones = new Set();
  for (const name of Object.keys(vrm.humanoid.humanBones)) {
    const node = vrm.humanoid.getRawBoneNode(name);
    if (node) humanoidBones.add(node);
  }

  for (const joint of vrm.springBoneManager.joints) {
    const bone = joint.bone;
    if (!bone || humanoidBones.has(bone)) continue;
    // find the nearest humanoid ancestor
    let p = bone.parent;
    while (p && !humanoidBones.has(p)) p = p.parent;
    const name = bone.name.toLowerCase();
    const isBust = /bust|breast|oppai|chest|胸/.test(name);
    if (isBust) continue;
    if (p && headBones.has(p)) map.set(bone, LAYER_HAIR);
    else map.set(bone, LAYER_CLOTH);
    // children that are not joints themselves (tips) follow their parent
    bone.traverse((c) => { if (c !== bone && !map.has(c) && !humanoidBones.has(c)) map.set(c, map.get(bone)); });
  }
  return map;
}

/**
 * Build per-layer index buffers for every mesh so a layer can be rendered on its own.
 * Returns { meshes: [{mesh, original:{index, groups}, layers:[{index, groups}|null x3]}], layerHasContent:[bool x3] }
 */
export function buildLayerSplits(vrm, boneLayer) {
  const meshes = [];
  const layerHasContent = [false, false, false];
  vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry;
    let index = geo.index;
    const pos = geo.attributes.position;
    if (!index) {
      const arr = new Uint32Array(pos.count);
      for (let i = 0; i < pos.count; i++) arr[i] = i;
      index = new THREE.BufferAttribute(arr, 1);
      geo.setIndex(index);
    }

    // vertex layer
    const vertLayer = new Uint8Array(pos.count);
    if (o.isSkinnedMesh && boneLayer.size > 0) {
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      const bones = o.skeleton.bones;
      for (let v = 0; v < pos.count; v++) {
        const w = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const weight = sw.getComponent(v, k);
          if (weight <= 0) continue;
          const bone = bones[si.getComponent(v, k)];
          const layer = boneLayer.get(bone) ?? LAYER_BODY;
          w[layer] += weight;
        }
        vertLayer[v] = w[1] >= 0.5 ? LAYER_HAIR : w[2] >= 0.5 ? LAYER_CLOTH : (w[1] > w[0] && w[1] >= w[2]) ? LAYER_HAIR : (w[2] > w[0]) ? LAYER_CLOTH : LAYER_BODY;
      }
    }

    const src = index.array;
    const groups = geo.groups.length ? geo.groups : [{ start: 0, count: src.length, materialIndex: 0 }];
    const perLayerArrays = [[], [], []];
    const perLayerGroups = [[], [], []];
    for (const g of groups) {
      const starts = [perLayerArrays[0].length, perLayerArrays[1].length, perLayerArrays[2].length];
      for (let i = g.start; i < g.start + g.count; i += 3) {
        const a = vertLayer[src[i]], b = vertLayer[src[i + 1]], c = vertLayer[src[i + 2]];
        const layer = (a === b || a === c) ? a : (b === c ? b : Math.max(a, b, c));
        perLayerArrays[layer].push(src[i], src[i + 1], src[i + 2]);
      }
      for (let l = 0; l < 3; l++) {
        const count = perLayerArrays[l].length - starts[l];
        if (count > 0) perLayerGroups[l].push({ start: starts[l], count, materialIndex: g.materialIndex });
      }
    }
    const big = pos.count > 65535;
    const layers = perLayerArrays.map((arr, l) => {
      if (arr.length === 0) return null;
      layerHasContent[l] = true;
      const typed = big ? new Uint32Array(arr) : new Uint16Array(arr);
      return { index: new THREE.BufferAttribute(typed, 1), groups: perLayerGroups[l] };
    });
    meshes.push({ mesh: o, original: { index, groups: geo.groups.map((g) => ({ ...g })) }, layers, hadGroups: geo.groups.length > 0 });
  });
  return { meshes, layerHasContent };
}

/** Show only the given layer (or all layers when layer === -1). */
export function applyLayer(splits, layer) {
  for (const m of splits.meshes) {
    const geo = m.mesh.geometry;
    if (layer < 0) {
      geo.setIndex(m.original.index);
      geo.groups = m.original.groups.map((g) => ({ ...g }));
      m.mesh.visible = true;
      continue;
    }
    const L = m.layers[layer];
    if (!L) { m.mesh.visible = false; continue; }
    m.mesh.visible = true;
    geo.setIndex(L.index);
    geo.groups = (m.hadGroups || Array.isArray(m.mesh.material)) ? L.groups.map((g) => ({ ...g })) : [];
  }
}
