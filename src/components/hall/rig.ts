import { AnimationClip, Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3, type Bone, type KeyframeTrack, type Object3D } from 'three';

/**
 * The skeleton of the avatars (Microsoft Rocketbox: a 3ds Max Biped, bones named "Bip01 ...") and
 * the small amount of procedural animation laid over the motion capture: the paddle arm, the gavel
 * arm and head turns.
 *
 * Bone frames, as measured on the rig: +X runs along the bone towards its child and the right
 * elbow flexes about local Z towards local -Y. The avatars face +Z, so their right-hand side is -X.
 */

/** rig.json as written by the people pipeline. Read defensively: every field may be missing. */
export interface RigInfo {
  bones?: Record<string, unknown>;
  upperBody?: unknown;
  upperBodyMask?: unknown;
  hand?: unknown;
  seated?: Record<string, unknown>;
  [key: string]: unknown;
}

export const BONE = {
  root: 'Bip01',
  spine: 'Bip01 Spine',
  head: 'Bip01 Head',
  rUpperArm: 'Bip01 R UpperArm',
  rForearm: 'Bip01 R Forearm',
  rHand: 'Bip01 R Hand',
  lUpperArm: 'Bip01 L UpperArm',
  lForearm: 'Bip01 L Forearm',
  lHand: 'Bip01 L Hand',
} as const;

export type BoneKey = keyof typeof BONE;

/** Bone names compare without spaces, underscores or case: loaders sanitise them differently. */
export const boneId = (name: string): string => name.replace(/[\s_.]+/g, '').toLowerCase();

const LOWER_BODY = /^bip01(pelvis|spine|footsteps|[lr](thigh|calf|foot|toe\d*))?$/;

function maskList(rig: RigInfo | null): string[] | null {
  const mask = rig?.upperBodyMask ?? rig?.upperBody;
  if (Array.isArray(mask)) return mask.filter((entry): entry is string => typeof entry === 'string').map(boneId);
  if (mask && typeof mask === 'object' && Array.isArray((mask as { bones?: unknown }).bones)) {
    return (mask as { bones: unknown[] }).bones.filter((entry): entry is string => typeof entry === 'string').map(boneId);
  }
  return null;
}

/** True for bones that an upper-body gesture (clapping, cheering) may drive on a seated person. */
export function isUpperBone(name: string, rig: RigInfo | null): boolean {
  const list = maskList(rig);
  const id = boneId(name);
  return list && list.length > 0 ? list.includes(id) : !LOWER_BODY.test(id);
}

export interface Skeleton {
  bones: Record<BoneKey, Bone>;
  /** The avatar's own node: it carries the position and heading of the person. */
  avatar: Object3D;
  upperArm: number;
  forearm: number;
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();

export function findSkeleton(avatar: Object3D): Skeleton | null {
  const byId = new Map<string, Object3D>();
  avatar.traverse((node) => {
    if (node.name && !byId.has(boneId(node.name))) byId.set(boneId(node.name), node);
  });
  const bones = {} as Record<BoneKey, Bone>;
  for (const key of Object.keys(BONE) as BoneKey[]) {
    const node = byId.get(boneId(BONE[key]));
    if (!node) return null;
    bones[key] = node as Bone;
  }
  const skeleton: Skeleton = { bones, avatar, upperArm: 0.29, forearm: 0.27 };
  boneWorldPosition(bones.rUpperArm, skeleton, _a);
  boneWorldPosition(bones.rForearm, skeleton, _b);
  boneWorldPosition(bones.rHand, skeleton, _c);
  skeleton.upperArm = _a.distanceTo(_b) || 0.29;
  skeleton.forearm = _b.distanceTo(_c) || 0.27;
  return skeleton;
}

const trackBone = (track: KeyframeTrack): string => track.name.slice(0, track.name.lastIndexOf('.'));
const trackProperty = (track: KeyframeTrack): string => track.name.slice(track.name.lastIndexOf('.') + 1);

/**
 * Make a clip safe to play on any avatar of the family. Bone lengths belong to the avatar, so only
 * the hips keep their position track and no bone is scaled. Exporters leave out bones that never
 * move away from the clip file's own rest pose: `source` (the scene of that file) supplies those
 * as constant tracks, so that the avatar's bind pose never leaks into the motion.
 */
export function prepareClip(clip: AnimationClip, source: Object3D | null): AnimationClip {
  const rootId = boneId(BONE.root);
  const tracks = clip.tracks.filter((track) => {
    const property = trackProperty(track);
    if (property === 'quaternion') return true;
    return property === 'position' && boneId(trackBone(track)) === rootId;
  });
  if (source) {
    const animated = new Set(tracks.filter((t) => trackProperty(t) === 'quaternion').map((t) => trackBone(t)));
    source.traverse((node) => {
      if (!node.name || animated.has(node.name) || !boneId(node.name).startsWith(rootId)) return;
      const q = node.quaternion;
      tracks.push(new QuaternionKeyframeTrack(`${node.name}.quaternion`, [0], [q.x, q.y, q.z, q.w]));
    });
  }
  return new AnimationClip(clip.name, clip.duration, tracks);
}

/** The part of a clip that drives the upper body, or the rest of it. */
export function clipPart(clip: AnimationClip, upper: boolean, rig: RigInfo | null): AnimationClip {
  const tracks = clip.tracks.filter((track) => isUpperBone(trackBone(track), rig) === upper);
  return new AnimationClip(`${clip.name}:${upper ? 'upper' : 'lower'}`, clip.duration, tracks);
}

const _m = new Matrix4();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _parent = new Quaternion();
const _world = new Quaternion();
const _local = new Quaternion();
const _arc = new Quaternion();

/** World rotation of a bone's parent, composed from local rotations (matrices are not up to date mid-frame). */
export function parentWorldQuaternion(bone: Object3D, skeleton: Skeleton, out: Quaternion): Quaternion {
  out.identity();
  let node = bone.parent;
  // The avatar node's own rotation is the heading; nothing above it is rotated in this scene.
  while (node) {
    out.premultiply(node.quaternion);
    if (node === skeleton.avatar) break;
    node = node.parent;
  }
  return out;
}

/** World position of a bone mid-frame (walks the chain; matrices are only refreshed at render time). */
export function boneWorldPosition(bone: Object3D, skeleton: Skeleton, out: Vector3): Vector3 {
  out.set(0, 0, 0);
  let node: Object3D | null = bone;
  while (node) {
    out.multiply(node.scale).applyQuaternion(node.quaternion).add(node.position);
    if (node === skeleton.avatar) break;
    node = node.parent;
  }
  return out;
}

/** World orientation whose +X is `along` and whose -Y leans towards `bend` (the side the next bone flexes to). */
function frameAlong(along: Vector3, bend: Vector3, out: Quaternion): Quaternion {
  _x.copy(along).normalize();
  _y.copy(bend).addScaledVector(_x, -bend.dot(_x));
  if (_y.lengthSq() < 1e-8) _y.set(0, -1, 0).addScaledVector(_x, _x.y);
  _y.normalize().negate();
  _z.crossVectors(_x, _y).normalize();
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

const _bendA = new Vector3();
const _bendB = new Vector3();

/**
 * Blend the right arm towards a pose given as two world directions: where the upper arm points and
 * where the forearm points. The elbow keeps its hinge. `weight` 0 leaves the motion capture untouched.
 */
export function poseRightArm(skeleton: Skeleton, upperDir: Vector3, foreDir: Vector3, weight: number): void {
  if (weight <= 0) return;
  const upper = skeleton.bones.rUpperArm;
  const fore = skeleton.bones.rForearm;

  parentWorldQuaternion(upper, skeleton, _parent);
  frameAlong(upperDir, foreDir, _world);
  _local.copy(_parent).invert().multiply(_world);
  upper.quaternion.slerp(_local, weight);

  // The forearm shares the hinge axis of the upper arm: its +Y looks back along the upper arm.
  parentWorldQuaternion(fore, skeleton, _parent);
  _bendA.copy(foreDir).normalize();
  _bendB.copy(upperDir).normalize();
  _bendB.addScaledVector(_bendA, -_bendB.dot(_bendA)).negate();
  frameAlong(_bendA, _bendB, _world);
  _local.copy(_parent).invert().multiply(_world);
  fore.quaternion.slerp(_local, weight);
}

const _dir = new Vector3();

/**
 * Turn a bone by the shortest arc so that it points along `dir` (world). Keeps whatever twist the
 * bone had, so it needs no knowledge of the bone's hinge: used where that was not measured.
 */
export function aimBone(skeleton: Skeleton, bone: Object3D, dir: Vector3, weight: number): void {
  if (weight <= 0) return;
  parentWorldQuaternion(bone, skeleton, _parent);
  _world.copy(_parent).multiply(bone.quaternion);
  _dir.set(1, 0, 0).applyQuaternion(_world);
  _arc.setFromUnitVectors(_dir, _x.copy(dir).normalize());
  _world.premultiply(_arc);
  _local.copy(_parent).invert().multiply(_world);
  bone.quaternion.slerp(_local, weight);
}

const _shoulder = new Vector3();
const _reach = new Vector3();
const _pole = new Vector3();
const _elbow = new Vector3();
const _upperDir = new Vector3();
const _foreDir = new Vector3();

const _hand = new Vector3();

/**
 * Two-bone reach from `shoulder` towards `target` with bones of length l1 and l2, the elbow leaning
 * towards `pole`. Writes the elbow and the hand (the target, pulled in when it is out of reach).
 */
export function solveReach(shoulder: Vector3, target: Vector3, pole: Vector3, l1: number, l2: number, elbow: Vector3, hand: Vector3): void {
  _reach.subVectors(target, shoulder);
  const d = Math.min(Math.max(_reach.length(), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.004);
  _reach.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const height = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _pole.copy(pole).addScaledVector(_reach, -pole.dot(_reach));
  if (_pole.lengthSq() < 1e-8) _pole.set(0, -1, 0);
  _pole.normalize();
  elbow.copy(shoulder).addScaledVector(_reach, along).addScaledVector(_pole, height);
  hand.copy(shoulder).addScaledVector(_reach, d);
}

/** Put the right hand at `target` (world), the elbow leaning towards `pole`. */
export function reachRightArm(skeleton: Skeleton, target: Vector3, pole: Vector3, weight: number): void {
  if (weight <= 0) return;
  boneWorldPosition(skeleton.bones.rUpperArm, skeleton, _shoulder);
  solveReach(_shoulder, target, pole, skeleton.upperArm, skeleton.forearm, _elbow, _hand);
  _upperDir.subVectors(_elbow, _shoulder).normalize();
  _foreDir.subVectors(_hand, _elbow).normalize();
  poseRightArm(skeleton, _upperDir, _foreDir, weight);
}

const _yaw = new Quaternion();
const UP = new Vector3(0, 1, 0);

/** Turn a bone about the vertical axis by `angle` radians (a head turn laid over the motion capture). */
export function turnAboutVertical(bone: Object3D, skeleton: Skeleton, angle: number): void {
  if (Math.abs(angle) < 1e-4) return;
  parentWorldQuaternion(bone, skeleton, _parent);
  _world.copy(_parent).multiply(bone.quaternion);
  _world.premultiply(_yaw.setFromAxisAngle(UP, angle));
  bone.quaternion.copy(_parent.invert().multiply(_world));
}
