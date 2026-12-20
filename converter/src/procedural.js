// Built-in procedural animations, used for every slot that has no Mixamo animation assigned.
// They are written for VRM normalized bones (T-pose rest, avatar facing +Z, +X is the avatar's left).
import * as THREE from 'three';

const D = Math.PI / 180;
const S = Math.sin;
const C = Math.cos;
const TAU = Math.PI * 2;

// Pose helpers. Angles in degrees, Euler XYZ in the normalized bone's parent frame.
//  upper leg:  x < 0 swings forward      lower leg: x > 0 bends the knee
//  upper arm:  left z < 0 / right z > 0 lowers the arm, x < 0 swings it forward
//  lower arm:  left y < 0 / right y > 0 bends the elbow forward
//  spine/neck/head: x > 0 leans forward

function base() {
  return {
    leftUpperArm: [0, 0, -70], rightUpperArm: [0, 0, 70],
    leftLowerArm: [0, -12, 0], rightLowerArm: [0, 12, 0],
    hipsY: 0,
  };
}

const DEFS = {
  idle: { duration: 3.0, loop: true, pose(t) {
    const p = base(); const b = S(t * TAU);
    p.spine = [1.5 * b, 0, 0]; p.chest = [1.0 * b, 0, 0];
    p.leftUpperArm = [0, 0, -70 + 2 * b]; p.rightUpperArm = [0, 0, 70 - 2 * b];
    p.head = [2 * S(t * TAU + 1), 3 * S(t * TAU * 0.5), 0];
    p.hipsY = -0.004 * (1 - b);
    return p;
  } },
  walk: { duration: 1.0, loop: true, pose(t) {
    const p = base(); const ph = t * TAU;
    p.leftUpperLeg = [-28 * S(ph), 0, 0];
    p.rightUpperLeg = [28 * S(ph), 0, 0];
    p.leftLowerLeg = [Math.max(0, 45 * S(ph + 1.8)), 0, 0];
    p.rightLowerLeg = [Math.max(0, 45 * S(ph + 1.8 + Math.PI)), 0, 0];
    p.leftFoot = [-8 * S(ph + 0.5), 0, 0]; p.rightFoot = [8 * S(ph + 0.5), 0, 0];
    p.leftUpperArm = [22 * S(ph), 0, -72]; p.rightUpperArm = [-22 * S(ph), 0, 72];
    p.spine = [4, 4 * S(ph), 0];
    p.hipsY = -0.025 * Math.abs(C(ph));
    return p;
  } },
  run: { duration: 0.66, loop: true, pose(t) {
    const p = base(); const ph = t * TAU;
    p.leftUpperLeg = [-50 * S(ph) - 10, 0, 0];
    p.rightUpperLeg = [50 * S(ph) - 10, 0, 0];
    p.leftLowerLeg = [20 + Math.max(0, 85 * S(ph + 2.0)), 0, 0];
    p.rightLowerLeg = [20 + Math.max(0, 85 * S(ph + 2.0 + Math.PI)), 0, 0];
    p.leftUpperArm = [45 * S(ph), 0, -75]; p.rightUpperArm = [-45 * S(ph), 0, 75];
    p.leftLowerArm = [0, -75, 0]; p.rightLowerArm = [0, 75, 0];
    p.spine = [14, 6 * S(ph), 0]; p.head = [-8, 0, 0];
    p.hipsY = -0.05 + 0.04 * Math.abs(S(ph));
    return p;
  } },
  jump: { duration: 0.5, loop: false, pose(t) {
    const p = base(); const k = Math.min(1, t / 0.5);
    p.leftUpperLeg = [-35 * k, 0, 0]; p.rightUpperLeg = [-10 * k, 0, 0];
    p.leftLowerLeg = [70 * k, 0, 0]; p.rightLowerLeg = [30 * k, 0, 0];
    p.leftUpperArm = [-30 * k, 0, -70 + 60 * k]; p.rightUpperArm = [-30 * k, 0, 70 - 60 * k];
    p.spine = [-4 * k, 0, 0];
    return p;
  } },
  fall: { duration: 1.2, loop: true, pose(t) {
    const p = base(); const ph = t * TAU;
    p.leftUpperLeg = [-20 + 10 * S(ph), 0, 0]; p.rightUpperLeg = [-5 - 10 * S(ph), 0, 0];
    p.leftLowerLeg = [40, 0, 0]; p.rightLowerLeg = [25, 0, 0];
    p.leftUpperArm = [-10, 0, 20 + 12 * S(ph)]; p.rightUpperArm = [-10, 0, -20 - 12 * S(ph + 1)];
    p.leftLowerArm = [0, -20, 0]; p.rightLowerArm = [0, 20, 0];
    p.spine = [-6, 0, 0]; p.head = [-6, 0, 0];
    return p;
  } },
  land: { duration: 0.35, loop: false, pose(t) {
    const p = base(); const k = S(Math.min(1, t / 0.35) * Math.PI);
    p.leftUpperLeg = [-40 * k, 0, 0]; p.rightUpperLeg = [-40 * k, 0, 0];
    p.leftLowerLeg = [75 * k, 0, 0]; p.rightLowerLeg = [75 * k, 0, 0];
    p.leftFoot = [-30 * k, 0, 0]; p.rightFoot = [-30 * k, 0, 0];
    p.spine = [18 * k, 0, 0];
    p.hipsY = -0.18 * k;
    return p;
  } },
  fly: { duration: 2.4, loop: true, pose(t) {
    const p = base(); const ph = t * TAU;
    p.leftUpperLeg = [-12, 0, 0]; p.rightUpperLeg = [-4, 0, 0];
    p.leftLowerLeg = [30 + 8 * S(ph), 0, 0]; p.rightLowerLeg = [18 + 8 * S(ph + 1), 0, 0];
    p.leftFoot = [25, 0, 0]; p.rightFoot = [25, 0, 0];
    p.leftUpperArm = [-8, 0, -50 + 5 * S(ph)]; p.rightUpperArm = [-8, 0, 50 - 5 * S(ph)];
    p.hipsY = 0.01 * S(ph);
    return p;
  } },
  fly_move: { duration: 1.6, loop: true, pose(t) {
    const p = base(); const ph = t * TAU;
    p.leftUpperLeg = [10, 0, 0]; p.rightUpperLeg = [18, 0, 0];
    p.leftLowerLeg = [35 + 6 * S(ph), 0, 0]; p.rightLowerLeg = [20 + 6 * S(ph + 1), 0, 0];
    p.leftFoot = [30, 0, 0]; p.rightFoot = [30, 0, 0];
    p.leftUpperArm = [20, 0, -65]; p.rightUpperArm = [20, 0, 65];
    p.spine = [18, 0, 0]; p.head = [-12, 0, 0];
    return p;
  } },
  kick: { duration: 0.45, loop: false, pose(t) {
    const p = base(); const k = S(Math.min(1, t / 0.45) * Math.PI);
    p.rightUpperLeg = [-85 * k, 0, 0]; p.rightLowerLeg = [40 * (1 - k), 0, 0];
    p.leftLowerLeg = [12 * k, 0, 0];
    p.spine = [-14 * k, 0, 0];
    p.leftUpperArm = [-20 * k, 0, -60]; p.rightUpperArm = [25 * k, 0, 55];
    return p;
  } },
  throw: { duration: 0.5, loop: false, pose(t) {
    const p = base(); const u = Math.min(1, t / 0.5);
    const wind = u < 0.4 ? u / 0.4 : 1 - (u - 0.4) / 0.6;
    const fwd = u < 0.4 ? 0 : S((u - 0.4) / 0.6 * Math.PI);
    p.rightUpperArm = [60 * wind - 95 * fwd, 0, 70 - 70 * Math.max(wind, fwd)];
    p.rightLowerArm = [0, 60 * wind, 0];
    p.spine = [-8 * wind + 12 * fwd, -15 * wind + 10 * fwd, 0];
    return p;
  } },
  hurt: { duration: 0.4, loop: false, pose(t) {
    const p = base(); const k = S(Math.min(1, t / 0.4) * Math.PI);
    p.spine = [-18 * k, 0, 0]; p.chest = [-8 * k, 0, 0]; p.head = [-15 * k, 0, 0];
    p.leftUpperArm = [-25 * k, 0, -70 + 25 * k]; p.rightUpperArm = [-25 * k, 0, 70 - 25 * k];
    p.leftUpperLeg = [-10 * k, 0, 0]; p.leftLowerLeg = [20 * k, 0, 0];
    return p;
  } },
  crouch: { duration: 2.4, loop: true, pose(t) {
    const p = base(); const b = S(t * TAU);
    p.leftUpperLeg = [-75, 0, 0]; p.rightUpperLeg = [-70, 0, 0];
    p.leftLowerLeg = [120, 0, 0]; p.rightLowerLeg = [115, 0, 0];
    p.leftFoot = [-40, 0, 0]; p.rightFoot = [-40, 0, 0];
    p.spine = [28 + 1.5 * b, 0, 0]; p.head = [-18, 0, 0];
    p.leftUpperArm = [-25, 0, -70]; p.rightUpperArm = [-25, 0, 70];
    p.hipsY = -0.38;
    return p;
  } },
  crouch_walk: { duration: 1.2, loop: true, pose(t) {
    const p = base(); const ph = t * TAU;
    p.leftUpperLeg = [-70 - 18 * S(ph), 0, 0]; p.rightUpperLeg = [-70 + 18 * S(ph), 0, 0];
    p.leftLowerLeg = [110 + 15 * S(ph + 1.5), 0, 0]; p.rightLowerLeg = [110 - 15 * S(ph + 1.5), 0, 0];
    p.leftFoot = [-35, 0, 0]; p.rightFoot = [-35, 0, 0];
    p.spine = [28, 0, 0]; p.head = [-18, 0, 0];
    p.leftUpperArm = [-20 + 12 * S(ph), 0, -70]; p.rightUpperArm = [-20 - 12 * S(ph), 0, 70];
    p.hipsY = -0.36;
    return p;
  } },
  eat: { duration: 1.6, loop: true, pose(t) {
    const p = base(); const b = S(t * TAU);
    p.rightUpperArm = [-75, 0, 30]; p.rightLowerArm = [0, 110 + 5 * b, 0];
    p.head = [-18 - 6 * b, 0, 0];
    return p;
  } },
};

export const PROCEDURAL_SLOTS = Object.keys(DEFS);

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Build a THREE.AnimationClip for a procedural slot, targeting the VRM's normalized bones. */
export function buildProceduralClip(slotId, vrm) {
  const def = DEFS[slotId];
  if (!def) return null;
  const fps = 30;
  const n = Math.max(2, Math.round(def.duration * fps) + 1);
  const times = new Float32Array(n);
  for (let i = 0; i < n; i++) times[i] = (i / (n - 1)) * def.duration;
  const poses = Array.from(times, (t) => def.pose(def.loop ? t / def.duration : t));
  const isVRM0 = vrm.meta?.metaVersion === '0';

  const boneNames = new Set();
  for (const p of poses) for (const k of Object.keys(p)) if (k !== 'hipsY') boneNames.add(k);

  const tracks = [];
  for (const bone of boneNames) {
    const node = vrm.humanoid.getNormalizedBoneNode(bone);
    if (!node) continue;
    const values = new Float32Array(n * 4);
    poses.forEach((p, i) => {
      const a = p[bone] || [0, 0, 0];
      _e.set(a[0] * D, a[1] * D, a[2] * D, 'XYZ');
      _q.setFromEuler(_e);
      if (isVRM0) { _q.x = -_q.x; _q.z = -_q.z; }
      _q.toArray(values, i * 4);
    });
    tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, times, values));
  }

  const hips = vrm.humanoid.getNormalizedBoneNode('hips');
  const rest = vrm.humanoid.normalizedRestPose.hips.position;
  const hipsH = rest[1];
  const pos = new Float32Array(n * 3);
  poses.forEach((p, i) => {
    pos[i * 3] = rest[0];
    pos[i * 3 + 1] = rest[1] + (p.hipsY || 0) * hipsH;
    pos[i * 3 + 2] = rest[2];
  });
  tracks.push(new THREE.VectorKeyframeTrack(`${hips.name}.position`, times, pos));

  return new THREE.AnimationClip(`procedural_${slotId}`, def.duration, tracks);
}

/**
 * Pose the back (left) arm stretched straight forward with a closed hand, used to bake the wand arm.
 * Only the normalized arm/finger bones are touched; vrm.update() applies them.
 */
export function armHoldPose(vrm) {
  const isVRM0 = vrm.meta?.metaVersion === '0';
  const set = (bone, deg) => {
    const node = vrm.humanoid.getNormalizedBoneNode(bone);
    if (!node) return;
    _e.set(deg[0] * D, deg[1] * D, deg[2] * D, 'XYZ');
    _q.setFromEuler(_e);
    if (isVRM0) { _q.x = -_q.x; _q.z = -_q.z; }
    node.quaternion.copy(_q);
  };
  // T-pose left arm points +X; rotating -90 deg around Y points it forward (+Z), palm facing down
  set('leftUpperArm', [0, -90, 0]);
  set('leftLowerArm', [0, 0, 0]);
  // closed fist, palm down, thumb folded over the fingers
  set('leftHand', [0, 0, -10]);
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    set(`left${f}Proximal`, [0, 0, -80]);
    set(`left${f}Intermediate`, [0, 0, -90]);
    set(`left${f}Distal`, [0, 0, -60]);
  }
  set('leftThumbMetacarpal', [0, 20, -10]);
  set('leftThumbProximal', [0, 35, -25]);
  set('leftThumbDistal', [0, 30, -20]);
  vrm.update(0);
}
