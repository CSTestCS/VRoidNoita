// Mixamo FBX -> VRM humanoid retargeting.
// Based on the official three-vrm example (MIT License, Copyright (c) 2019-2024 pixiv Inc.)
// https://github.com/pixiv/three-vrm/tree/dev/packages/three-vrm/examples/humanoidAnimation
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

// Mixamo bone (without the "mixamorig:" prefix) -> VRM humanoid bone
const RIG_MAP = {
  Hips: 'hips', Spine: 'spine', Spine1: 'chest', Spine2: 'upperChest', Neck: 'neck', Head: 'head',
  LeftShoulder: 'leftShoulder', LeftArm: 'leftUpperArm', LeftForeArm: 'leftLowerArm', LeftHand: 'leftHand',
  LeftHandThumb1: 'leftThumbMetacarpal', LeftHandThumb2: 'leftThumbProximal', LeftHandThumb3: 'leftThumbDistal',
  LeftHandIndex1: 'leftIndexProximal', LeftHandIndex2: 'leftIndexIntermediate', LeftHandIndex3: 'leftIndexDistal',
  LeftHandMiddle1: 'leftMiddleProximal', LeftHandMiddle2: 'leftMiddleIntermediate', LeftHandMiddle3: 'leftMiddleDistal',
  LeftHandRing1: 'leftRingProximal', LeftHandRing2: 'leftRingIntermediate', LeftHandRing3: 'leftRingDistal',
  LeftHandPinky1: 'leftLittleProximal', LeftHandPinky2: 'leftLittleIntermediate', LeftHandPinky3: 'leftLittleDistal',
  RightShoulder: 'rightShoulder', RightArm: 'rightUpperArm', RightForeArm: 'rightLowerArm', RightHand: 'rightHand',
  RightHandPinky1: 'rightLittleProximal', RightHandPinky2: 'rightLittleIntermediate', RightHandPinky3: 'rightLittleDistal',
  RightHandRing1: 'rightRingProximal', RightHandRing2: 'rightRingIntermediate', RightHandRing3: 'rightRingDistal',
  RightHandMiddle1: 'rightMiddleProximal', RightHandMiddle2: 'rightMiddleIntermediate', RightHandMiddle3: 'rightMiddleDistal',
  RightHandIndex1: 'rightIndexProximal', RightHandIndex2: 'rightIndexIntermediate', RightHandIndex3: 'rightIndexDistal',
  RightHandThumb1: 'rightThumbMetacarpal', RightHandThumb2: 'rightThumbProximal', RightHandThumb3: 'rightThumbDistal',
  LeftUpLeg: 'leftUpperLeg', LeftLeg: 'leftLowerLeg', LeftFoot: 'leftFoot', LeftToeBase: 'leftToes',
  RightUpLeg: 'rightUpperLeg', RightLeg: 'rightLowerLeg', RightFoot: 'rightFoot', RightToeBase: 'rightToes',
};

// "mixamorig:LeftArm", "mixamorig1LeftArm", "mixamorigLeftArm" -> "LeftArm"
function stripPrefix(name) {
  return name.replace(/^.*?mixamorig\d*[:_]?/i, '');
}

export function parseFBX(arrayBuffer) {
  const loader = new FBXLoader();
  return loader.parse(arrayBuffer, '');
}

/**
 * Convert a parsed Mixamo FBX into a clip for the given VRM.
 * Root motion is removed horizontally so the avatar animates in place (Noita moves the player).
 */
export function retargetMixamo(asset, vrm) {
  const clip = THREE.AnimationClip.findByName(asset.animations, 'mixamo.com') || asset.animations[0];
  if (!clip) throw new Error('This FBX file contains no animation.');

  let hipsNode = null;
  asset.traverse((o) => {
    if (!hipsNode && stripPrefix(o.name) === 'Hips') hipsNode = o;
  });
  if (!hipsNode) throw new Error('This FBX file does not use the Mixamo skeleton (no "mixamorig:Hips" bone).');

  const tracks = [];
  const restRotationInverse = new THREE.Quaternion();
  const parentRestWorldRotation = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const isVRM0 = vrm.meta?.metaVersion === '0';

  asset.updateMatrixWorld(true);
  const motionHipsHeight = hipsNode.position.y;
  const vrmHipsHeight = vrm.humanoid.normalizedRestPose.hips.position[1];
  const hipsPositionScale = vrmHipsHeight / motionHipsHeight;

  const nodesByStripped = {};
  asset.traverse((o) => { nodesByStripped[stripPrefix(o.name)] = o; });

  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    const nodeName = track.name.slice(0, dot);
    const propertyName = track.name.slice(dot + 1);
    const stripped = stripPrefix(nodeName);
    const vrmBoneName = RIG_MAP[stripped];
    const vrmNode = vrmBoneName ? vrm.humanoid.getNormalizedBoneNode(vrmBoneName) : null;
    const rigNode = nodesByStripped[stripped];
    if (!vrmNode || !rigNode) continue;

    rigNode.getWorldQuaternion(restRotationInverse).invert();
    rigNode.parent.getWorldQuaternion(parentRestWorldRotation);

    if (track instanceof THREE.QuaternionKeyframeTrack) {
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 4) {
        q.fromArray(track.values, i);
        q.premultiply(parentRestWorldRotation).multiply(restRotationInverse);
        q.toArray(values, i);
      }
      if (isVRM0) for (let i = 0; i < values.length; i += 2) values[i] = -values[i];
      tracks.push(new THREE.QuaternionKeyframeTrack(`${vrmNode.name}.${propertyName}`, track.times, values));
    } else if (track instanceof THREE.VectorKeyframeTrack && propertyName === 'position' && vrmBoneName === 'hips') {
      const values = new Float32Array(track.values.length);
      const rest = vrm.humanoid.normalizedRestPose.hips.position;
      for (let i = 0; i < track.values.length; i += 3) {
        // keep vertical motion, drop horizontal root motion
        values[i] = rest[0];
        values[i + 1] = track.values[i + 1] * hipsPositionScale;
        values[i + 2] = rest[2];
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${vrmNode.name}.${propertyName}`, track.times, values));
    }
  }

  if (tracks.length === 0) throw new Error('No Mixamo bones in this FBX matched the avatar.');
  return new THREE.AnimationClip('mixamo', clip.duration, tracks);
}
