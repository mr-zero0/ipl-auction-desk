// Motion-capture clips as plain arrays: read an FBX2glTF animation GLB, evaluate poses, measure them.
//
// A Rocketbox animation file holds one "Take 001" baked at a fixed rate on a 3ds Max Biped skeleton
// ("Bip01 ..."). FBX2glTF writes a channel only where a node differs from its value in that file's
// own rest pose, so a bone with no channel is NOT at the avatar's rest rotation: its constant comes
// from the animation file's node. `readMotion` therefore returns a dense rotation track per bone.

import { gltfIO, sanitise } from './avatar.mjs';

export { sanitise };

// ---------------------------------------------------------------------------------- quaternions
// Quaternions are [x, y, z, w]; vectors [x, y, z].

export function qmul(a, b, out = [0, 0, 0, 1]) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];

export function qnormalize(q) {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function qrotate(q, v, out = [0, 0, 0]) {
  const x = v[0], y = v[1], z = v[2];
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;
  out[0] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

export function qslerp(a, b, t, out = [0, 0, 0, 1]) {
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let s0;
  let s1;
  if (cos > 0.9995) {
    s0 = 1 - t;
    s1 = t;
  } else {
    const theta = Math.acos(cos);
    const sin = Math.sin(theta);
    s0 = Math.sin((1 - t) * theta) / sin;
    s1 = Math.sin(t * theta) / sin;
  }
  out[0] = s0 * a[0] + s1 * bx;
  out[1] = s0 * a[1] + s1 * by;
  out[2] = s0 * a[2] + s1 * bz;
  out[3] = s0 * a[3] + s1 * bw;
  const len = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
  out[0] /= len; out[1] /= len; out[2] /= len; out[3] /= len;
  return out;
}

/** Angle in radians between two orientations. */
export function qangle(a, b) {
  const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return 2 * Math.acos(d);
}

export function qFromAxisAngle(axis, angle) {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

/** Rotation about +Y that best matches q (its twist around the vertical axis). */
export function yawOf(q) {
  const f = qrotate(q, [0, 0, 1]);
  return Math.atan2(f[0], f[2]);
}

// ---------------------------------------------------------------------------------- reading

/**
 * @returns {{
 *   fps: number, frames: number, duration: number,
 *   names: string[], parent: number[], index: Map<string, number>,
 *   restT: number[][], restR: number[][],
 *   rot: (Float32Array|null)[],   per bone: frames*4, or null when constant (restR applies)
 *   pos: (Float32Array|null)[],   per bone: frames*3, or null when constant (restT applies)
 * }}
 * Names are sanitised the way three.js does it (spaces -> underscores).
 */
export async function readMotion(glb) {
  const io = await gltfIO();
  const doc = await io.read(glb);
  const root = doc.getRoot();
  const anims = root.listAnimations();
  if (anims.length !== 1) throw new Error(`${glb}: expected one animation, found ${anims.length}`);
  const sceneRoot = root.listNodes().find((n) => n.getName() === 'Bip01');
  if (!sceneRoot) throw new Error(`${glb}: no Bip01 node`);

  const nodes = [];
  const parent = [];
  (function walk(node, parentIndex) {
    const name = node.getName();
    // Biped end markers and the footstep helper carry no skin weights and no useful motion.
    if (/Nub$/.test(name) || name === 'Bip01 Footsteps') return;
    const i = nodes.length;
    nodes.push(node);
    parent.push(parentIndex);
    for (const child of node.listChildren()) walk(child, i);
  })(sceneRoot, -1);

  const names = nodes.map((n) => sanitise(n.getName()));
  const index = new Map(names.map((n, i) => [n, i]));
  const restT = nodes.map((n) => Array.from(n.getTranslation()));
  const restR = nodes.map((n) => Array.from(n.getRotation()));
  const rot = nodes.map(() => null);
  const pos = nodes.map(() => null);

  let times = null;
  for (const channel of anims[0].listChannels()) {
    const target = channel.getTargetNode();
    const i = nodes.indexOf(target);
    if (i < 0) continue;
    const sampler = channel.getSampler();
    const input = sampler.getInput().getArray();
    if (!times) times = input;
    else if (input.length !== times.length) throw new Error(`${glb}: channels are not baked on one time base`);
    const output = sampler.getOutput().getArray();
    const path = channel.getTargetPath();
    if (path === 'rotation') {
      const data = new Float32Array(output);
      // keep neighbouring keys on the same hemisphere, so plain interpolation is safe
      for (let f = 1; f < times.length; f += 1) {
        const a = (f - 1) * 4;
        const b = f * 4;
        if (data[a] * data[b] + data[a + 1] * data[b + 1] + data[a + 2] * data[b + 2] + data[a + 3] * data[b + 3] < 0) {
          data[b] = -data[b]; data[b + 1] = -data[b + 1]; data[b + 2] = -data[b + 2]; data[b + 3] = -data[b + 3];
        }
      }
      rot[i] = data;
    } else if (path === 'translation') {
      pos[i] = new Float32Array(output);
    }
  }
  if (!times) throw new Error(`${glb}: no animation channels`);
  const frames = times.length;
  const duration = times[frames - 1] - times[0];
  const fps = (frames - 1) / duration;
  for (let f = 1; f < frames; f += 1) {
    if (Math.abs(times[f] - times[0] - f / fps) > 1e-3) throw new Error(`${glb}: keys are not evenly spaced`);
  }
  return { fps, frames, duration, names, parent, index, restT, restR, rot, pos };
}

/** Local rotation of bone `b` at integer frame `f` (clamped). */
export function localRot(m, b, f, out = [0, 0, 0, 1]) {
  const track = m.rot[b];
  if (!track) {
    const r = m.restR[b];
    out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; out[3] = r[3];
    return out;
  }
  const k = Math.max(0, Math.min(m.frames - 1, f)) * 4;
  out[0] = track[k]; out[1] = track[k + 1]; out[2] = track[k + 2]; out[3] = track[k + 3];
  return out;
}

export function localPos(m, b, f, out = [0, 0, 0]) {
  const track = m.pos[b];
  if (!track) {
    const t = m.restT[b];
    out[0] = t[0]; out[1] = t[1]; out[2] = t[2];
    return out;
  }
  const k = Math.max(0, Math.min(m.frames - 1, f)) * 3;
  out[0] = track[k]; out[1] = track[k + 1]; out[2] = track[k + 2];
  return out;
}

/**
 * Forward kinematics of one pose.
 * `pose.rot(b)` gives the local rotation, `pose.pos(b)` the local translation, `skeleton.parent` the
 * hierarchy (parents precede children). Returns world rotations and positions per bone.
 */
export function forwardKinematics(parent, getRot, getPos) {
  const n = parent.length;
  const wr = new Array(n);
  const wp = new Array(n);
  for (let b = 0; b < n; b += 1) {
    const r = getRot(b);
    const t = getPos(b);
    if (parent[b] < 0) {
      wr[b] = [r[0], r[1], r[2], r[3]];
      wp[b] = [t[0], t[1], t[2]];
    } else {
      const pr = wr[parent[b]];
      const pp = wp[parent[b]];
      wr[b] = qmul(pr, r);
      const o = qrotate(pr, t);
      wp[b] = [pp[0] + o[0], pp[1] + o[1], pp[2] + o[2]];
    }
  }
  return { wr, wp };
}

/** World pose of the motion's own skeleton at frame `f`. */
export function poseAt(m, f, { rootOnly = true } = {}) {
  const tmpR = [0, 0, 0, 1];
  const tmpT = [0, 0, 0];
  return forwardKinematics(
    m.parent,
    (b) => localRot(m, b, f, tmpR).slice(),
    // like the shipped clips: translation from the clip only on the root chain, rest offsets elsewhere
    (b) => (rootOnly && b > 1 ? m.restT[b] : localPos(m, b, f, tmpT).slice()),
  );
}
