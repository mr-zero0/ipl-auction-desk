// Motion-capture clip library.
//
// Rocketbox takes are baked on the same 3ds Max Biped skeleton as the avatars (same hierarchy, bone
// axes and, to within a centimetre, the same proportions), so a take is retargeted by copying local
// rotations one to one. This module cuts loops out of takes, layers standing takes onto a seated
// lower body, strips redundant keys and writes all clips of one gender into a single compressed GLB.
//
// A "dense clip" is { fps, frames, rot: Float32Array[bodyBone] (frames x 4), root: Float32Array (frames x 3) }
// on the body bones of a skeleton from `buildSkeleton` (everything except the face bones below
// Bip01_Head, which the app is free to drive itself: blink, jaw, eyes).

import path from 'node:path';
import { Document, PropertyType } from '@gltf-transform/core';
import { dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { ensureDir, fileBytes } from '../lib.mjs';
import { gltfIO } from './avatar.mjs';
import { forwardKinematics, localPos, localRot, qangle, qconj, qFromAxisAngle, qmul, qnormalize, qrotate, qslerp } from './motion.mjs';

const DEG = Math.PI / 180;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------------------------------------------------------------------------------- skeleton

/**
 * Skeleton of one gender from an avatar's rest pose (see buildAvatar().rest; names are sanitised).
 * Parents precede children. `body` lists the indices of the bones that clips animate.
 */
export function buildSkeleton(rest) {
  const kids = new Map();
  for (const [name, bone] of Object.entries(rest)) {
    if (!kids.has(bone.parent)) kids.set(bone.parent, []);
    kids.get(bone.parent).push(name);
  }
  const names = [];
  const parent = [];
  const restT = [];
  const restR = [];
  (function walk(name, p) {
    const i = names.length;
    names.push(name);
    parent.push(p);
    restT.push(rest[name].t.slice());
    restR.push(rest[name].r.slice());
    for (const child of kids.get(name) ?? []) walk(child, i);
  })('Bip01', -1);
  const index = new Map(names.map((n, i) => [n, i]));
  const head = index.get('Bip01_Head');
  const face = names.map((_, i) => {
    for (let p = parent[i]; p >= 0; p = parent[p]) if (p === head) return true;
    return false;
  });
  const body = names.map((_, i) => i).filter((i) => !face[i]);
  const bodyNames = body.map((b) => names[b]);
  const bodyIndex = new Map(bodyNames.map((n, i) => [n, i]));
  return {
    names, parent, restT, restR, index,
    faceNames: names.filter((_, i) => face[i]),
    body, bodyNames, bodyIndex,
    bodyParent: body.map((b) => (parent[b] < 0 ? -1 : bodyIndex.get(names[parent[b]]))),
    bodyRestT: body.map((b) => restT[b]),
    bodyRestR: body.map((b) => restR[b]),
  };
}

// ---------------------------------------------------------------------------------- dense clips

/** Whole take as a dense clip on the avatar skeleton. */
export function denseFromMotion(m, skel) {
  if (m.names[0] !== 'Bip01') throw new Error('motion root is not Bip01');
  const { frames } = m;
  const q = [0, 0, 0, 1];
  const rot = skel.bodyNames.map((name) => {
    const b = m.index.get(name);
    if (b === undefined) throw new Error(`motion has no bone ${name}`);
    const out = new Float32Array(frames * 4);
    for (let f = 0; f < frames; f += 1) out.set(localRot(m, b, f, q), f * 4);
    return out;
  });
  const root = new Float32Array(frames * 3);
  const p = [0, 0, 0];
  for (let f = 0; f < frames; f += 1) root.set(localPos(m, 0, f, p), f * 3);
  return { fps: m.fps, frames, rot, root };
}

const quatAt = (track, f) => [track[f * 4], track[f * 4 + 1], track[f * 4 + 2], track[f * 4 + 3]];
const rootAt = (clip, f) => [clip.root[f * 3], clip.root[f * 3 + 1], clip.root[f * 3 + 2]];

/** World rotations and joint positions of the body bones at frame `f`. */
export function fkFrame(skel, clip, f) {
  return forwardKinematics(
    skel.bodyParent,
    (i) => quatAt(clip.rot[i], f),
    (i) => (i === 0 ? rootAt(clip, f) : skel.bodyRestT[i]),
  );
}

/** Frames a..b (inclusive) of a clip. */
export function cut(clip, a, b) {
  const n = b - a + 1;
  return {
    fps: clip.fps,
    frames: n,
    rot: clip.rot.map((t) => t.slice(a * 4, (b + 1) * 4)),
    root: clip.root.slice(a * 3, (b + 1) * 3),
  };
}

const FEATURE_BONES = [
  'Bip01_Pelvis', 'Bip01_Spine2', 'Bip01_Head',
  'Bip01_L_Forearm', 'Bip01_R_Forearm', 'Bip01_L_Hand', 'Bip01_R_Hand', 'Bip01_L_Finger2', 'Bip01_R_Finger2',
  'Bip01_L_Calf', 'Bip01_R_Calf', 'Bip01_L_Foot', 'Bip01_R_Foot', 'Bip01_L_Toe0', 'Bip01_R_Toe0',
];

/** Pose descriptor per frame: world positions of key joints plus two points that pin the head's orientation. */
function poseFeatures(skel, clip) {
  const ids = FEATURE_BONES.map((n) => skel.bodyIndex.get(n));
  const head = skel.bodyIndex.get('Bip01_Head');
  const points = ids.length + 2;
  const out = new Float32Array(clip.frames * points * 3);
  for (let f = 0; f < clip.frames; f += 1) {
    const { wr, wp } = fkFrame(skel, clip, f);
    let k = f * points * 3;
    for (const i of ids) {
      out[k] = wp[i][0]; out[k + 1] = wp[i][1]; out[k + 2] = wp[i][2];
      k += 3;
    }
    for (const axis of [[0.2, 0, 0], [0, 0.2, 0]]) {
      const o = qrotate(wr[head], axis);
      out[k] = wp[head][0] + o[0]; out[k + 1] = wp[head][1] + o[1]; out[k + 2] = wp[head][2] + o[2];
      k += 3;
    }
  }
  return { data: out, stride: points * 3, points };
}

/**
 * Best window to loop: frames [a, b] whose run-up poses match, so that the last `blend` seconds can
 * be cross-faded into the frames that precede `a`. Longer windows are preferred when the seam is as good.
 * @returns {{ a: number, b: number, cost: number }} cost = RMS joint distance over the seam, metres
 */
export function findLoop(clip, skel, { minSec = 6, maxSec = 14, blendSec = 0.6, from = 0, to = Infinity, lengthBias = 0.6 } = {}) {
  const { fps, frames } = clip;
  const lo = Math.max(0, Math.round(from * fps));
  const hi = Math.min(frames - 1, Math.round(to * fps));
  const k = Math.max(1, Math.round(blendSec * fps));
  const maxF = Math.min(Math.round(maxSec * fps), hi - lo);
  const minF = Math.min(Math.round(minSec * fps), maxF);
  const { data, stride, points } = poseFeatures(skel, clip);
  const dist = (i, j) => {
    let sum = 0;
    const a = i * stride;
    const b = j * stride;
    for (let c = 0; c < stride; c += 1) {
      const d = data[a + c] - data[b + c];
      sum += d * d;
    }
    return sum / points;
  };
  let best = null;
  for (let len = minF; len <= maxF; len += 1) {
    const bias = 1 + lengthBias * (maxF > minF ? (maxF - len) / (maxF - minF) : 0);
    for (let a = lo; a + len <= hi; a += 1) {
      let sum = 0;
      for (let i = 0; i <= k; i += 1) sum += dist(Math.max(lo, a - k + i), a + len - k + i);
      const cost = Math.sqrt(sum / (k + 1));
      if (!best || cost * bias < best.score) best = { a, b: a + len, cost, score: cost * bias };
    }
  }
  if (!best) throw new Error('clip too short to loop');
  return best;
}

/**
 * Frames a..b as a seamless loop: the last `k` frames are cross-faded into the frames that run up to
 * `a`, so the final frame equals the first one.
 */
export function cutLoop(clip, a, b, k) {
  const n = b - a + 1;
  const blend = Math.min(k, n - 2);
  const out = { fps: clip.fps, frames: n, rot: clip.rot.map(() => new Float32Array(n * 4)), root: new Float32Array(n * 3) };
  const q = [0, 0, 0, 1];
  for (let i = 0; i < n; i += 1) {
    const f = a + i;
    const w = i >= n - 1 - blend ? smooth((i - (n - 1 - blend)) / blend) : 0;
    const g = Math.max(0, a - (n - 1 - i));
    for (let bone = 0; bone < clip.rot.length; bone += 1) {
      const t = clip.rot[bone];
      if (w === 0) out.rot[bone].set(t.subarray(f * 4, f * 4 + 4), i * 4);
      else out.rot[bone].set(qslerp(quatAt(t, f), quatAt(t, g), w, q), i * 4);
    }
    for (let c = 0; c < 3; c += 1) out.root[i * 3 + c] = clip.root[f * 3 + c] * (1 - w) + clip.root[g * 3 + c] * w;
  }
  return out;
}

/** Heading of the hips at one pose: rotation about +Y of the hip line's forward normal (0 = facing +Z). */
function hipYaw(skel, wp) {
  const l = wp[skel.bodyIndex.get('Bip01_L_Thigh')];
  const r = wp[skel.bodyIndex.get('Bip01_R_Thigh')];
  return Math.atan2(-(l[2] - r[2]), l[0] - r[0]);
}

/**
 * Put a clip in the avatar's frame: the root's ground position is taken relative to `centre` and the
 * whole motion is turned about the vertical axis so that the hips' heading is zero at `yaw`.
 * 'mean' = average over the clip (loops), 'first' = first frame (one-shots), null = leave as recorded.
 */
export function normaliseRoot(clip, skel, { yaw = 'mean', centre = 'mean' } = {}) {
  const n = clip.frames;
  let heading = 0;
  if (yaw === 'mean') {
    for (let f = 0; f < n; f += 1) heading += hipYaw(skel, fkFrame(skel, clip, f).wp);
    heading /= n;
  } else if (yaw === 'first') {
    heading = hipYaw(skel, fkFrame(skel, clip, 0).wp);
  } else if (typeof yaw === 'number') {
    heading = yaw;
  }
  let cx = 0;
  let cz = 0;
  if (centre === 'mean') {
    for (let f = 0; f < n; f += 1) {
      cx += clip.root[f * 3];
      cz += clip.root[f * 3 + 2];
    }
    cx /= n;
    cz /= n;
  } else if (centre === 'first') {
    cx = clip.root[0];
    cz = clip.root[2];
  } else if (Array.isArray(centre)) {
    [cx, cz] = centre;
  }
  const turn = qFromAxisAngle([0, 1, 0], -heading);
  const out = { fps: clip.fps, frames: n, rot: clip.rot.map((t, i) => (i === 0 ? new Float32Array(n * 4) : t.slice())), root: new Float32Array(n * 3) };
  for (let f = 0; f < n; f += 1) {
    out.rot[0].set(qnormalize(qmul(turn, quatAt(clip.rot[0], f))), f * 4);
    const p = qrotate(turn, [clip.root[f * 3] - cx, 0, clip.root[f * 3 + 2] - cz]);
    out.root.set([p[0], clip.root[f * 3 + 1], p[2]], f * 3);
  }
  // keep the root track on one hemisphere
  for (let f = 1; f < n; f += 1) {
    const t = out.rot[0];
    const a = (f - 1) * 4;
    const b = f * 4;
    if (t[a] * t[b] + t[a + 1] * t[b + 1] + t[a + 2] * t[b + 2] + t[a + 3] * t[b + 3] < 0) {
      t[b] = -t[b]; t[b + 1] = -t[b + 1]; t[b + 2] = -t[b + 2]; t[b + 3] = -t[b + 3];
    }
  }
  return { clip: out, heading, centre: [cx, cz] };
}

// ---------------------------------------------------------------------------------- seated layering

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Smallest rotation that turns unit vector `from` onto unit vector `to`. */
function shortestArc(from, to) {
  const d = dot(from, to);
  if (d < -0.999999) {
    const axis = unit(Math.abs(from[0]) < 0.9 ? cross(from, [1, 0, 0]) : cross(from, [0, 1, 0]));
    return [axis[0], axis[1], axis[2], 0];
  }
  const c = cross(from, to);
  return qnormalize([c[0], c[1], c[2], 1 + d]);
}

/**
 * Two-bone reach: world rotations of upper arm and forearm that put the wrist on `target`, bending
 * towards `hint`, starting from the orientations the bones have now (keeps their twist).
 */
function reach({ shoulder, target, hint, upperLen, foreLen, upperAxis, foreAxis, upperNow, foreLocal }) {
  let to = sub(target, shoulder);
  let d = len(to);
  const most = (upperLen + foreLen) * 0.999;
  if (d > most) {
    to = to.map((v) => (v * most) / d);
    d = most;
  }
  const u = unit(to);
  const along = (upperLen * upperLen - foreLen * foreLen + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, upperLen * upperLen - along * along));
  const h = sub(hint, shoulder);
  const hd = dot(h, u);
  let side = sub(h, [u[0] * hd, u[1] * hd, u[2] * hd]);
  if (len(side) < 1e-5) side = cross(u, [1, 0, 0]);
  side = unit(side);
  const elbow = [0, 1, 2].map((c) => shoulder[c] + u[c] * along + side[c] * off);
  const wrist = [0, 1, 2].map((c) => shoulder[c] + to[c]);
  const upper = qnormalize(qmul(shortestArc(unit(qrotate(upperNow, upperAxis)), unit(sub(elbow, shoulder))), upperNow));
  const foreNow = qmul(upper, foreLocal);
  const fore = qnormalize(qmul(shortestArc(unit(qrotate(foreNow, foreAxis)), unit(sub(wrist, elbow))), foreNow));
  return { upper, fore };
}

/** Body indices of a bone and everything below it. */
function subtree(skel, name) {
  const top = skel.bodyIndex.get(name);
  const out = [];
  skel.bodyParent.forEach((_, i) => {
    for (let p = i; p >= 0; p = skel.bodyParent[p]) {
      if (p === top) {
        out.push(i);
        break;
      }
    }
  });
  return out;
}

/**
 * Seated version of a standing clip. The lower body, pelvis and lowest spine bone (the thighs hang
 * off it) come from a looping seated clip; chest and head take the standing clip's motion as a
 * world-space offset from a neutral standing pose, so a turn of the standing actor's hips becomes a
 * twist of the seated spine. Each arm is either the standing clip's arm (while it gestures, claps,
 * points ...) or the seated arm with the hand held where it rests on the table.
 *
 * @param base      dense seated loop (first frame = last frame)
 * @param upper     dense standing clip, already in the avatar's frame
 * @param neutral   { wr } world rotations of a neutral standing pose (same frame as `upper`)
 * @param options   arms: 'auto' | 'upper' | 'base' or { left, right }; lean: degrees towards +X (the avatar's left);
 *                  turn: extra degrees about +Y (left); gestureFrom/gestureFull: hand height above the neutral
 *                  hanging hand (m) where the standing arm starts / fully takes over
 */
export function seatedComposite(skel, base, upper, neutral, options = {}) {
  const o = { arms: 'auto', lean: 0, turn: 0, gestureFrom: 0.1, gestureFull: 0.32, headShare: 1, chestShare: 1, baseOffset: 0, ...options };
  const ix = (n) => skel.bodyIndex.get(n);
  const spine = ix('Bip01_Spine');
  const spine1 = ix('Bip01_Spine1');
  const spine2 = ix('Bip01_Spine2');
  const neck = ix('Bip01_Neck');
  const head = ix('Bip01_Head');
  const sides = ['L', 'R'].map((s) => {
    const clav = ix(`Bip01_${s}_Clavicle`);
    const up = ix(`Bip01_${s}_UpperArm`);
    const fore = ix(`Bip01_${s}_Forearm`);
    const hand = ix(`Bip01_${s}_Hand`);
    return {
      s, clav, up, fore, hand,
      chain: subtree(skel, `Bip01_${s}_Clavicle`),
      upperLen: len(skel.bodyRestT[fore]), foreLen: len(skel.bodyRestT[hand]),
      upperAxis: unit(skel.bodyRestT[fore]), foreAxis: unit(skel.bodyRestT[hand]),
      mode: typeof o.arms === 'string' ? o.arms : o.arms[s === 'L' ? 'left' : 'right'],
    };
  });
  const n = upper.frames;
  const period = base.frames - 1;
  const neutralHand = sides.map((side) => neutral.wp[side.hand][1]);

  // how much each arm is "in use" by the standing clip, smoothed in time
  const use = sides.map((side, si) => {
    const raw = new Float32Array(n);
    for (let f = 0; f < n; f += 1) {
      if (side.mode === 'upper') raw[f] = 1;
      else if (side.mode === 'base') raw[f] = 0;
      else raw[f] = smooth((fkFrame(skel, upper, f).wp[side.hand][1] - neutralHand[si] - o.gestureFrom) / (o.gestureFull - o.gestureFrom));
    }
    const out = new Float32Array(n);
    const r = Math.round(upper.fps * 0.2);
    for (let f = 0; f < n; f += 1) {
      let sum = 0;
      let count = 0;
      for (let d = -r; d <= r; d += 1) {
        const g = f + d;
        if (g < 0 || g >= n) continue;
        sum += raw[g];
        count += 1;
      }
      out[f] = sum / count;
    }
    return out;
  });

  const extra = qmul(qFromAxisAngle([0, 1, 0], o.turn * DEG), qFromAxisAngle([0, 0, 1], -o.lean * DEG));
  const half = (q, share) => qslerp([0, 0, 0, 1], q, share);
  const out = { fps: upper.fps, frames: n, rot: base.rot.map(() => new Float32Array(n * 4)), root: new Float32Array(n * 3) };

  for (let f = 0; f < n; f += 1) {
    const fb = (((f + o.baseOffset) % period) + period) % period;
    const local = base.rot.map((t) => quatAt(t, fb));
    const rootPos = rootAt(base, fb);
    const fk = (rot) => forwardKinematics(skel.bodyParent, (i) => rot[i], (i) => (i === 0 ? rootPos : skel.bodyRestT[i]));
    const wb = fk(local);
    const wu = fkFrame(skel, upper, f);

    // chest and head: seated orientation, moved by what the standing actor does relative to neutral
    const dChest = qmul(extra, half(qmul(wu.wr[spine2], qconj(neutral.wr[spine2])), o.chestShare));
    const dHead = qmul(half(extra, 0.5), half(qmul(wu.wr[head], qconj(neutral.wr[head])), o.headShare));
    const t1 = qmul(half(dChest, 0.5), wb.wr[spine1]);
    const t2 = qmul(dChest, wb.wr[spine2]);
    const tn = qmul(qslerp(dChest, dHead, 0.5), wb.wr[neck]);
    const th = qmul(dHead, wb.wr[head]);
    local[spine1] = qnormalize(qmul(qconj(wb.wr[spine]), t1));
    local[spine2] = qnormalize(qmul(qconj(t1), t2));
    local[neck] = qnormalize(qmul(qconj(t2), tn));
    local[head] = qnormalize(qmul(qconj(tn), th));

    const w1 = fk(local);
    sides.forEach((side, si) => {
      const g = use[si][f];
      // seated arm, hand held where the seated clip has it
      const held = reach({
        shoulder: w1.wp[side.up], target: wb.wp[side.hand], hint: wb.wp[side.fore],
        upperLen: side.upperLen, foreLen: side.foreLen, upperAxis: side.upperAxis, foreAxis: side.foreAxis,
        upperNow: w1.wr[side.up], foreLocal: local[side.fore],
      });
      const planted = new Map();
      planted.set(side.up, qnormalize(qmul(qconj(w1.wr[side.clav]), held.upper)));
      planted.set(side.fore, qnormalize(qmul(qconj(held.upper), held.fore)));
      planted.set(side.hand, qnormalize(qmul(qconj(held.fore), wb.wr[side.hand])));
      for (const b of side.chain) {
        const seated = planted.get(b) ?? local[b];
        local[b] = g <= 0 ? seated : qslerp(seated, quatAt(upper.rot[b], f), g);
      }
    });

    for (let b = 0; b < local.length; b += 1) out.rot[b].set(local[b], f * 4);
    out.root.set(rootPos, f * 3);
  }
  for (const t of out.rot) {
    for (let f = 1; f < n; f += 1) {
      const a = (f - 1) * 4;
      const b = f * 4;
      if (t[a] * t[b] + t[a + 1] * t[b + 1] + t[a + 2] * t[b + 2] + t[a + 3] * t[b + 3] < 0) {
        t[b] = -t[b]; t[b + 1] = -t[b + 1]; t[b + 2] = -t[b + 2]; t[b + 3] = -t[b + 3];
      }
    }
  }
  return out;
}

/** Repeat a loop (first frame = last frame) until it is at least `frames` long. */
export function repeatLoop(clip, frames) {
  const period = clip.frames - 1;
  const times = Math.ceil((frames - 1) / period);
  if (times <= 1) return clip;
  const n = period * times + 1;
  const pick = (src, size) => {
    const out = new Float32Array(n * size);
    for (let f = 0; f < n; f += 1) out.set(src.subarray((f % period) * size, (f % period) * size + size), f * size);
    return out;
  };
  return { fps: clip.fps, frames: n, rot: clip.rot.map((t) => pick(t, 4)), root: pick(clip.root, 3) };
}

// ---------------------------------------------------------------------------------- key reduction

/** Ramer-Douglas-Peucker over frames: keep the keys without which the track strays more than `tolerance`. */
function keepKeys(n, error, tolerance) {
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    if (j - i < 2) continue;
    let worst = 0;
    let at = -1;
    for (let f = i + 1; f < j; f += 1) {
      const e = error(i, j, f);
      if (e > worst) {
        worst = e;
        at = f;
      }
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([i, at], [at, j]);
    }
  }
  const out = [];
  for (let f = 0; f < n; f += 1) if (keep[f]) out.push(f);
  return out;
}

/** Allowed drift in degrees. Errors add up along a chain, so the trunk and arms are kept tight. */
function rotationTolerance(name) {
  if (/Finger|Toe/.test(name)) return 0.6;
  if (/Hand|Foot/.test(name)) return 0.25;
  if (/UpperArm|Forearm/.test(name)) return 0.12;
  return 0.08;
}

const ROOT_TOLERANCE = 0.0004; // metres

// ---------------------------------------------------------------------------------- writing

/**
 * Write clips ({ name, tag, loop, clip: dense }) as animations of one GLB that also carries the
 * skeleton (rest pose of the avatars of that gender), quantised and meshopt-compressed.
 * @returns per-clip facts: { name, tag, duration, loop, keys }
 */
export async function writeClipLibrary(file, skel, clips) {
  const io = await gltfIO();
  const doc = new Document();
  doc.getRoot().getAsset().generator = 'asset-fetch people';
  const buffer = doc.createBuffer();
  const nodes = skel.names.map((name, i) => doc.createNode(name).setTranslation(skel.restT[i]).setRotation(skel.restR[i]));
  skel.parent.forEach((p, i) => {
    if (p >= 0) nodes[p].addChild(nodes[i]);
  });
  doc.getRoot().setDefaultScene(doc.createScene('Skeleton').addChild(nodes[0]));

  const facts = [];
  const q = [0, 0, 0, 1];
  for (const { name, tag, loop, clip, ...more } of clips) {
    const anim = doc.createAnimation(name).setExtras({ tag, loop });
    const n = clip.frames;
    let keys = 0;
    const track = (node, targetPath, frames, values, type) => {
      const input = doc.createAccessor().setType('SCALAR').setArray(Float32Array.from(frames, (f) => f / clip.fps)).setBuffer(buffer);
      const output = doc.createAccessor().setType(type).setArray(values).setBuffer(buffer);
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
      anim.addSampler(sampler);
      anim.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(targetPath).setSampler(sampler));
      keys += frames.length;
    };
    skel.bodyNames.forEach((boneName, b) => {
      const t = clip.rot[b];
      const frames = keepKeys(
        n,
        (i, j, f) => qangle(qslerp(quatAt(t, i), quatAt(t, j), (f - i) / (j - i), q), quatAt(t, f)),
        rotationTolerance(boneName) * DEG,
      );
      const values = new Float32Array(frames.length * 4);
      frames.forEach((f, k) => values.set(t.subarray(f * 4, f * 4 + 4), k * 4));
      track(nodes[skel.body[b]], 'rotation', frames, values, 'VEC4');
    });
    const frames = keepKeys(n, (i, j, f) => {
      const s = (f - i) / (j - i);
      let sum = 0;
      for (let c = 0; c < 3; c += 1) {
        const d = clip.root[i * 3 + c] * (1 - s) + clip.root[j * 3 + c] * s - clip.root[f * 3 + c];
        sum += d * d;
      }
      return Math.sqrt(sum);
    }, ROOT_TOLERANCE);
    const values = new Float32Array(frames.length * 3);
    frames.forEach((f, k) => values.set(clip.root.subarray(f * 3, f * 3 + 3), k * 3));
    track(nodes[0], 'translation', frames, values, 'VEC3');
    facts.push({ name, tag, duration: +((n - 1) / clip.fps).toFixed(3), loop, ...more, keys });
  }

  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR] }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await ensureDir(path.dirname(file));
  await io.write(file, doc);
  return { file, bytes: await fileBytes(file), clips: facts };
}
