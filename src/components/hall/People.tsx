'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  AnimationMixer, BoxGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, Euler, Frustum, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion,
  SkinnedMesh, Sphere, SphereGeometry, SRGBColorSpace, Vector3,
  type AnimationAction, type AnimationClip, type BufferGeometry, type Camera, type Group, type Material, type Object3D,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AssetManifest } from '@/lib/assets';
import { badgeUrl, drawBadgeContain, loadImage } from './board';
import { isCheerClip, isClapClip, isSeatedClip, isStandClip, pickAvatars, pickClips, useGLBs, type ClipRef, type HallAssets } from './assets';
import { AUCTIONEER, GAVEL_BLOCK, hash01, indexTablesByTeam, SEAT_HEIGHT, STAGE, TABLE, TABLES, tableToWorld, type TableSpot } from './layout';
import {
  aimBone, boneWorldPosition, clipPart, findSkeleton, poseRightArm, prepareClip, reachRightArm, solveReach, turnAboutVertical,
  type BoneKey, type RigInfo, type Skeleton,
} from './rig';
import type { Quality } from './types';

/**
 * The people of the hall: three or four delegates at every table, and the auctioneer at the
 * lectern. With avatars and motion capture they are skinned characters; without, mannequins.
 */

interface PeopleProps {
  assets: HallAssets;
  manifest?: AssetManifest | null;
  rig: RigInfo | null;
  tier: Quality;
  holderId: string | null;
  strikeSeq: number;
  /** When set (FPP mode), hides only that franchise's lead seated avatar so the camera sits cleanly at eye height. */
  hideUserLead?: string | null;
  tables?: TableSpot[];
  mobile?: boolean;
}

interface Seat {
  x: number;
  z: number;
  /** Heading of the person: they face the stage. */
  yaw: number;
  team: string;
  table: number;
  lead: boolean;
  seed: number;
}

function seatsFor(tables: TableSpot[]): Seat[] {
  return tables.flatMap((t) =>
    // Seat every chair on both high and medium tiers so no rival chair sits vacant.
    t.seats.map((s, i) => ({ x: s.x, z: s.z, yaw: s.heading + Math.PI, team: t.team.id, table: t.index, lead: s.lead, seed: t.index * 16 + i })),
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
const approach = (value: number, goal: number, step: number) => (value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const UP = new Vector3(0, 1, 0);

/** What happened since the last frame, stamped so that the frame loop can pick it up with the clock time. */
function useEvents(holderId: string | null, strikeSeq: number) {
  const ref = useRef({ holder: holderId, holderStamp: 0, strikeSeq, strikeStamp: 0 });
  useEffect(() => {
    ref.current.holder = holderId;
    ref.current.holderStamp += 1;
  }, [holderId]);
  useEffect(() => {
    if (ref.current.strikeSeq === strikeSeq) return;
    ref.current.strikeSeq = strikeSeq;
    ref.current.strikeStamp += 1;
  }, [strikeSeq]);
  return ref;
}

// ---------------------------------------------------------------------------------------------
// Paddles and the gavel: the same for skinned people and for mannequins.
// ---------------------------------------------------------------------------------------------

const PADDLE_REST = TABLES.map((t) => {
  const lead = t.seats.find((s) => s.lead) ?? t.seats[0];
  const a = lead.arcAngle + 0.24;
  const rad = TABLE.radius - 0.34;
  const [x, z] = tableToWorld(t, Math.sin(a) * rad, Math.cos(a) * rad);
  return {
    pos: new Vector3(x, TABLE.height + 0.016, z),
    quat: new Quaternion().setFromEuler(new Euler(-Math.PI / 2, lead.heading + 0.45, 0, 'YXZ')),
  };
});

function usePaddleTextures(manifest: AssetManifest | null | undefined, tables: TableSpot[], mobile = false): Record<string, CanvasTexture> {
  const byTeam = useMemo(() => indexTablesByTeam(tables), [tables]);
  const size = mobile ? 128 : 256;
  const entries = useMemo(() => {
    const out: Record<string, { canvas: HTMLCanvasElement; texture: CanvasTexture }> = {};
    for (const t of tables) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      out[t.team.id] = { canvas, texture };
    }
    return out;
  }, [tables, size]);

  useEffect(() => {
    let alive = true;
    const paint = (teamId: string, img: HTMLImageElement | null) => {
      const item = entries[teamId];
      const table = byTeam[teamId];
      if (!item || !table) return;
      const ctx = item.canvas.getContext('2d');
      if (!ctx) return;
      const s = item.canvas.width / 256;
      ctx.save();
      ctx.setTransform(s, 0, 0, s, 0, 0);
      ctx.fillStyle = table.team.primaryColor;
      ctx.fillRect(0, 0, 256, 256);
      ctx.beginPath();
      ctx.arc(128, 128, 118, 0, Math.PI * 2);
      ctx.strokeStyle = table.team.secondaryColor;
      ctx.lineWidth = 10;
      ctx.stroke();
      if (img) drawBadgeContain(ctx, img, 30, 30, 196, 196, teamId === 'rr' ? 'circle' : undefined);
      ctx.restore();
      item.texture.needsUpdate = true;
    };
    for (const t of tables) paint(t.team.id, null);
    void Promise.all(
      tables.map(async (t) => {
        const img = await loadImage(badgeUrl(manifest ?? null, t.team));
        if (alive && img) paint(t.team.id, img);
      }),
    );
    return () => {
      alive = false;
    };
  }, [entries, manifest, tables, byTeam]);

  useEffect(() => () => Object.values(entries).forEach((e) => e.texture.dispose()), [entries]);
  return useMemo(() => Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, e.texture])), [entries]);
}

function Paddles({ store, manifest, tables, mobile = false }: { store: RefObject<Array<Group | null>>; manifest?: AssetManifest | null; tables: TableSpot[]; mobile?: boolean }) {
  const decals = usePaddleTextures(manifest, tables, mobile);
  return (
    <>
      {tables.map((t, i) => (
        <group
          key={t.team.id}
          ref={(g) => {
            store.current[i] = g;
          }}
          position={PADDLE_REST[i].pos}
          quaternion={PADDLE_REST[i].quat}
        >
          <mesh position={[0, 0.06, 0]} castShadow>
            <cylinderGeometry args={[0.011, 0.012, 0.16, 10]} />
            <meshStandardMaterial color="#c8a26b" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.235, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.1, 0.1, 0.012, 32]} />
            <meshStandardMaterial color={t.team.primaryColor} roughness={0.45} />
          </mesh>
          {[1, -1].map((side) => (
            <mesh key={side} position={[0, 0.235, side * 0.0068]} rotation={[0, side === 1 ? 0 : Math.PI, 0]}>
              <circleGeometry args={[0.088, 32]} />
              <meshStandardMaterial map={decals[t.team.id]} roughness={0.5} metalness={0.05} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

const _py = new Vector3();
const _pz = new Vector3();
const _px = new Vector3();
const _pm = new Matrix4();
const _pq = new Quaternion();
const _pp = new Vector3();
const _right = new Vector3();

/** Move a paddle from where it lies on the table into the raised hand as `raise` goes from 0 to 1. */
function placePaddle(group: Group, table: number, hand: Vector3, foreDir: Vector3, facing: Vector3, raise: number): void {
  const rest = PADDLE_REST[table];
  const k = smooth(raise / 0.45);
  _py.copy(foreDir).normalize();
  _pz.copy(facing).addScaledVector(_py, -facing.dot(_py)).normalize();
  _px.crossVectors(_py, _pz);
  _pq.setFromRotationMatrix(_pm.makeBasis(_px, _py, _pz));
  _pp.copy(hand).addScaledVector(_py, 0.05);
  group.position.lerpVectors(rest.pos, _pp, k);
  group.quaternion.slerpQuaternions(rest.quat, _pq, k);
}

const HANDLE = 0.24;
const REST_PITCH = -0.12;
const UP_PITCH = 0.95;
const HIT_PITCH = -0.3;

/** The swing of the gavel `s` seconds after the hammer is called: how far the hand lifts and the pitch of the handle. */
function gavelSwing(s: number): { lift: number; pitch: number } {
  if (s < 0 || s > 0.95) return { lift: 0, pitch: REST_PITCH };
  if (s < 0.26) {
    const k = smooth(s / 0.26);
    return { lift: k, pitch: REST_PITCH + (UP_PITCH - REST_PITCH) * k };
  }
  if (s < 0.36) {
    const k = ((s - 0.26) / 0.1) ** 2;
    return { lift: 1 - 1.18 * k, pitch: UP_PITCH + (HIT_PITCH - UP_PITCH) * k };
  }
  if (s < 0.5) return { lift: -0.18, pitch: HIT_PITCH };
  const k = smooth((s - 0.5) / 0.45);
  return { lift: -0.18 * (1 - k), pitch: HIT_PITCH + (REST_PITCH - HIT_PITCH) * k };
}

const AUCTIONEER_FACING = new Vector3(Math.sin(AUCTIONEER.yaw), 0, Math.cos(AUCTIONEER.yaw));
// Where the hand holds the gavel at rest: the head hovers a few centimetres over the sound block.
const GAVEL_HOLD = new Vector3(GAVEL_BLOCK.x, GAVEL_BLOCK.y + 0.144, GAVEL_BLOCK.z).addScaledVector(AUCTIONEER_FACING, -0.229);
const _gd = new Vector3();
const _gx = new Vector3();
const _gy = new Vector3();
const _gm = new Matrix4();

/** Where the gavel hand should be, `s` seconds after the hammer is called. Returns the pitch of the handle. */
function gavelHand(s: number, out: Vector3): number {
  const { lift, pitch } = gavelSwing(s);
  out.copy(GAVEL_HOLD);
  out.y += lift * 0.17;
  out.addScaledVector(AUCTIONEER_FACING, -0.04 * Math.max(0, lift));
  return pitch;
}

function placeGavel(group: Group, hand: Vector3, pitch: number): void {
  _gd.copy(AUCTIONEER_FACING).multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch));
  _gx.crossVectors(UP, _gd).normalize();
  _gy.crossVectors(_gd, _gx);
  group.quaternion.setFromRotationMatrix(_gm.makeBasis(_gx, _gy, _gd));
  group.position.copy(hand);
}

function Gavel({ store }: { store: RefObject<Group | null> }) {
  return (
    <group ref={store} position={GAVEL_HOLD}>
      <mesh position={[0, 0, HANDLE / 2 - 0.03]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.009, 0.011, HANDLE + 0.06, 10]} />
        <meshStandardMaterial color="#5a3317" roughness={0.42} />
      </mesh>
      <mesh position={[0, 0, HANDLE]} castShadow>
        <cylinderGeometry args={[0.026, 0.026, 0.085, 18]} />
        <meshStandardMaterial color="#4a2912" roughness={0.38} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Skinned people.
// ---------------------------------------------------------------------------------------------

interface Prepared {
  ref: ClipRef;
  full: AnimationClip;
  lower: AnimationClip;
  upper: AnimationClip;
}

const TOUCHED: BoneKey[] = ['head', 'spine', 'rUpperArm', 'rForearm', 'lUpperArm', 'lForearm'];

interface Actor {
  root: Object3D;
  mixer: AnimationMixer;
  skeleton: Skeleton | null;
  /** The motion capture's own value of every bone the procedural layers touch (see restore/keep below). */
  kept: Quaternion[];
  seat: Seat | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  facing: Vector3;
  raisedUpper: Vector3;
  raisedFore: Vector3;
  hasBase: boolean;
  upper: AnimationAction | null;
  clap: AnimationAction | null;
  cheer: AnimationAction | null;
  overlay: AnimationAction | null;
  overlayW: number;
  overlayFrom: number;
  overlayUntil: number;
  raise: number;
  raiseUntil: number;
  look: number;
  lookTarget: number;
  lookFrom: number;
  lookUntil: number;
  phase: number;
  acc: number;
}

function seatLift(rig: RigInfo | null): number {
  const h = rig?.seated?.seatHeight;
  return typeof h === 'number' && h > 0.2 && h < 0.8 ? SEAT_HEIGHT - h : 0;
}

function prepare(refs: ClipRef[], urls: string[], gltfs: GLTF[], rig: RigInfo | null): Prepared[] {
  return refs.flatMap((ref) => {
    const gltf = gltfs[urls.indexOf(ref.url)];
    const clip = gltf?.animations.find((a) => a.name === ref.name) ?? (gltf?.animations.length === 1 ? gltf.animations[0] : undefined);
    if (!gltf || !clip) return [];
    const full = prepareClip(clip, gltf.scene);
    return [{ ref, full, lower: clipPart(full, false, rig), upper: clipPart(full, true, rig) }];
  });
}

const SEATED_WEIGHT: Record<string, number> = { 'sit-idle': 4, 'sit-look': 2, 'sit-think': 1, 'sit-talk': 1, 'sit-fidget': 1 };

function seatedChoice(clips: Prepared[], seat: Seat): Prepared {
  const idle = clips.filter((c) => c.ref.tags.includes('sit-idle'));
  // Whoever holds the paddle sits still; the others get the whole range.
  const pool = seat.lead && idle.length > 0 ? idle : clips;
  const weights = pool.map((c) => Math.max(1, ...c.ref.tags.map((t) => SEATED_WEIGHT[t] ?? 0), 2 * Number(c.ref.tags.length === 0)));
  let pick = hash01(seat.seed * 13 + 5) * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i += 1) {
    pick -= weights[i];
    if (pick <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

const SUIT_VARIANTS = ['#d8dde6', '#c5d0e4', '#dbd2cc', '#c9d4d0', '#d6cad6', '#e4dfd9', '#b8c4d8', '#cfd2d8'];

function makeActor(gltf: GLTF, x: number, y: number, z: number, yaw: number, seat: Seat | null, seed: number, variant = 0, castShadows = true): Actor {
  const root = cloneSkinned(gltf.scene);
  root.position.set(x, y, z);
  root.rotation.set(0, yaw, 0);
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    node.castShadow = castShadows;
    node.receiveShadow = true;
    // Clone body/suit material only for secondary repeats so every delegate reads distinctly without tinting faces.
    if (variant > 0 && /body|cloth|suit|outfit/i.test(node.name)) {
      const tint = new Color(SUIT_VARIANTS[variant % SUIT_VARIANTS.length]);
      if (Array.isArray(node.material)) {
        node.material = node.material.map((m) => {
          const clone = m.clone();
          if ('color' in clone && clone.color instanceof Color) clone.color.multiply(tint);
          return clone;
        });
      } else if (node.material) {
        const clone = node.material.clone();
        if ('color' in clone && clone.color instanceof Color) clone.color.multiply(tint);
        node.material = clone;
      }
    }
    // The bind-pose bounds know nothing of the seated pose: cull against a sphere around the person instead.
    node.boundingSphere = new Sphere(node.worldToLocal(new Vector3(x, y + 0.9, z)), 1.35);
  });
  const skeleton = findSkeleton(root);
  const facing = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new Vector3(-facing.z, 0, facing.x);
  return {
    root,
    mixer: new AnimationMixer(root),
    skeleton,
    kept: skeleton ? TOUCHED.map((key) => skeleton.bones[key].quaternion.clone()) : [],
    seat,
    x,
    y,
    z,
    yaw,
    facing,
    raisedUpper: new Vector3().addScaledVector(facing, 0.5).addScaledVector(right, 0.38).addScaledVector(UP, 0.78).normalize(),
    raisedFore: new Vector3().addScaledVector(facing, 0.1).addScaledVector(right, -0.12).addScaledVector(UP, 1).normalize(),
    hasBase: false,
    upper: null,
    clap: null,
    cheer: null,
    overlay: null,
    overlayW: 0,
    overlayFrom: 0,
    overlayUntil: 0,
    raise: 0,
    raiseUntil: 0,
    look: 0,
    lookTarget: 0,
    lookFrom: 0,
    lookUntil: 0,
    phase: Math.floor(hash01(seed * 3 + 1) * 24),
    acc: 0,
  };
}

function startLoop(actor: Actor, clip: AnimationClip, seed: number, rate: number): AnimationAction {
  const action = actor.mixer.clipAction(clip);
  action.time = hash01(seed) * clip.duration;
  action.timeScale = rate;
  action.play();
  return action;
}

interface Cast {
  seated: Actor[];
  auctioneer: Actor | null;
  all: Actor[];
}

function buildCast(avatars: GLTF[], clips: Prepared[], seats: Seat[], rig: RigInfo | null, castShadows = true): Cast {
  const seatedClips = clips.filter((c) => isSeatedClip(c.ref));
  const standClips = clips.filter((c) => isStandClip(c.ref));
  const clapClips = clips.filter((c) => isClapClip(c.ref));
  const cheerClips = clips.filter((c) => isCheerClip(c.ref));
  // A fixed shuffle of the avatars, dealt round the room, so that neighbours are different people.
  const order = avatars.map((_, i) => i).sort((a, b) => hash01(a * 7 + 3) - hash01(b * 7 + 3));
  const lift = seatLift(rig);

  const seated = seats.map((seat, i) => {
    const avatarIdx = order[i % order.length];
    const variant = Math.floor(i / order.length);
    const actor = makeActor(avatars[avatarIdx], seat.x, lift, seat.z, seat.yaw, seat, seat.seed, variant, castShadows);
    const chosen = seatedChoice(seatedClips, seat);
    const rate = 0.9 + hash01(seat.seed * 5 + 2) * 0.2;
    startLoop(actor, chosen.lower, seat.seed * 11 + 7, rate);
    actor.upper = startLoop(actor, chosen.upper, seat.seed * 11 + 7, rate);
    actor.hasBase = true;
    if (clapClips.length > 0) actor.clap = actor.mixer.clipAction(clapClips[i % clapClips.length].upper);
    if (cheerClips.length > 0) actor.cheer = actor.mixer.clipAction(cheerClips[i % cheerClips.length].upper);
    return actor;
  });

  const host = makeActor(avatars[order[seats.length % order.length]], AUCTIONEER.x, STAGE.height, AUCTIONEER.z, AUCTIONEER.yaw, null, 991, 0, castShadows);
  if (standClips.length > 0) {
    startLoop(host, standClips[0].full, 17, 1);
    host.hasBase = true;
  }
  return { seated, auctioneer: host, all: [...seated, host] };
}

const _frustum = new Frustum();
const _proj = new Matrix4();
const _sphere = new Sphere(new Vector3(), 1.2);
const _hand = new Vector3();
const _target = new Vector3();
const _v = new Vector3();
const DOWN_OUT = new Vector3();
const ELBOW_POLE = new Vector3();

function angleTo(actor: Actor, x: number, z: number): number {
  return wrap(Math.atan2(x - actor.x, z - actor.z) - actor.yaw);
}

/** A new bid: the lead delegate of that table raises the paddle, the table and part of the room look round. */
function onHolder(cast: Cast, holder: string | null, now: number, stamp: number, tableByTeam: Record<string, TableSpot>): void {
  const table = holder ? tableByTeam[holder] : undefined;
  if (!table) return;
  const lead = table.seats.find((s) => s.lead) ?? table.seats[0];
  for (const actor of cast.seated) {
    const seat = actor.seat;
    if (!seat) continue;
    const r = hash01(seat.seed * 17 + stamp * 31);
    if (seat.team === holder) {
      if (seat.lead) {
        actor.raiseUntil = now + 1.9;
      } else {
        actor.lookTarget = clamp(angleTo(actor, lead.x, lead.z), -0.8, 0.8);
        actor.lookFrom = now + 0.1 + r * 0.3;
        actor.lookUntil = actor.lookFrom + 1.4 + r;
      }
    } else if (r < 0.55) {
      actor.lookTarget = clamp(angleTo(actor, table.x, table.z), -0.75, 0.75);
      actor.lookFrom = now + 0.2 + r;
      actor.lookUntil = actor.lookFrom + 1.2 + r * 2.4;
    }
  }
  const host = cast.auctioneer;
  if (host) {
    host.lookTarget = clamp(angleTo(host, table.x, table.z), -0.7, 0.7);
    host.lookFrom = now;
    host.lookUntil = now + 2.4;
  }
}

/** The hammer falls: the room applauds, the winning table cheers. */
function onStrike(cast: Cast, holder: string | null, now: number, stamp: number): void {
  for (const actor of cast.seated) {
    const seat = actor.seat;
    if (!seat) continue;
    const r = hash01(seat.seed * 23 + stamp * 41);
    const winner = seat.team === holder;
    if (!winner && seat.lead) actor.raiseUntil = Math.min(actor.raiseUntil, now);
    const action = winner ? actor.cheer ?? actor.clap : r < 0.8 ? actor.clap : null;
    if (!action) continue;
    if (actor.overlay && actor.overlay !== action) actor.overlay.stop();
    actor.overlay = action;
    actor.overlayFrom = now + 0.35 + r * 0.7;
    actor.overlayUntil = actor.overlayFrom + (winner ? 4.2 : 2.6) + r * 1.6;
  }
}

function updateActor(actor: Actor, now: number, dt: number, camera: Camera, frame: number, far: number): boolean {
  actor.acc += dt;
  const applauding = !!actor.overlay && now >= actor.overlayFrom && now < actor.overlayUntil;
  const busy = !actor.seat || actor.raise > 0.001 || now < actor.raiseUntil || applauding || actor.overlayW > 0.001;
  if (!busy) {
    // Motion nobody can see, or see well, is updated less often.
    _sphere.center.set(actor.x, actor.y + 0.9, actor.z);
    const d2 = camera.position.distanceToSquared(_sphere.center);
    const every = !_frustum.intersectsSphere(_sphere) ? 8 : d2 > far * far ? 3 : d2 > far * far * 0.3 ? 2 : 1;
    if ((frame + actor.phase) % every !== 0) return false;
  }
  const step = actor.acc;
  actor.acc = 0;

  const overlay = actor.overlay;
  if (overlay) {
    if (applauding && !overlay.isRunning()) {
      overlay.reset();
      overlay.time = hash01(actor.phase + 3) * overlay.getClip().duration;
      overlay.play();
    }
    actor.overlayW = approach(actor.overlayW, applauding ? 1 : 0, step * 4.5);
    // The mixer averages what it is given: the seated upper body has to make room for the applause.
    overlay.setEffectiveWeight(actor.overlayW);
    actor.upper?.setEffectiveWeight(1 - actor.overlayW);
    if (!applauding && actor.overlayW <= 0 && overlay.isRunning()) overlay.stop();
  }

  const skeleton = actor.skeleton;
  // The mixer only writes values that changed, so last frame's procedural pose would otherwise
  // pile up on a bone the motion capture holds still: hand the bones back first, keep them after.
  if (skeleton) TOUCHED.forEach((key, i) => skeleton.bones[key].quaternion.copy(actor.kept[i]));
  actor.mixer.update(step);
  if (!skeleton) return true;
  TOUCHED.forEach((key, i) => actor.kept[i].copy(skeleton.bones[key].quaternion));

  const looking = now >= actor.lookFrom && now < actor.lookUntil;
  actor.look += ((looking ? actor.lookTarget : 0) - actor.look) * Math.min(1, step * 3.2);
  if (Math.abs(actor.look) > 0.004) {
    turnAboutVertical(skeleton.bones.head, skeleton, actor.look);
    // The auctioneer naturally turns shoulders slightly toward whichever table is bidding.
    if (!actor.seat) turnAboutVertical(skeleton.bones.spine, skeleton, actor.look * 0.28);
  }

  if (actor.seat) {
    const raising = now < actor.raiseUntil;
    actor.raise = approach(actor.raise, raising ? 1 : 0, step * (raising ? 4.2 : 2.6));
    if (actor.raise > 0.001) poseRightArm(skeleton, actor.raisedUpper, actor.raisedFore, smooth(actor.raise));
  }
  return true;
}

function AvatarPeople({ assets, manifest, rig, tier, holderId, strikeSeq, hideUserLead, tables = TABLES, mobile = false }: PeopleProps) {
  const avatarList = useMemo(() => pickAvatars(assets, tier, mobile).map((a) => a.url), [assets, tier, mobile]);
  const clipRefs = useMemo(() => pickClips(assets, tier, mobile), [assets, tier, mobile]);
  const clipList = useMemo(() => [...new Set(clipRefs.map((c) => c.url))], [clipRefs]);
  const avatars = useGLBs(avatarList);
  const clipFiles = useGLBs(clipList);
  const seats = useMemo(() => seatsFor(tables), [tables]);
  const tableByTeam = useMemo(() => indexTablesByTeam(tables), [tables]);
  const cast = useMemo(() => buildCast(avatars, prepare(clipRefs, clipList, clipFiles, rig), seats, rig, !mobile), [avatars, clipRefs, clipList, clipFiles, rig, seats, mobile]);
  const events = useEvents(holderId, strikeSeq);
  const seen = useRef({ holder: 0, strike: 0, strikeAt: -10, frame: 0 });
  const paddles = useRef<Array<Group | null>>([]);
  const gavel = useRef<Group | null>(null);

  useEffect(() => {
    for (const actor of cast.seated) {
      const hidden = !!hideUserLead && actor.seat?.team === hideUserLead && !!actor.seat.lead;
      actor.root.visible = !hidden;
    }
  }, [cast, hideUserLead]);

  useEffect(
    () => () => {
      for (const actor of cast.all) {
        actor.mixer.stopAllAction();
        actor.mixer.uncacheRoot(actor.root);
      }
    },
    [cast],
  );

  useFrame(({ camera, clock }, delta) => {
    const now = clock.elapsedTime;
    const dt = Math.min(delta, 0.1);
    const s = seen.current;
    const ev = events.current;
    s.frame += 1;
    if (ev.holderStamp !== s.holder) {
      s.holder = ev.holderStamp;
      onHolder(cast, ev.holder, now, ev.holderStamp, tableByTeam);
    }
    if (ev.strikeStamp !== s.strike) {
      s.strike = ev.strikeStamp;
      s.strikeAt = now;
      onStrike(cast, ev.holder, now, ev.strikeStamp);
    }
    _frustum.setFromProjectionMatrix(_proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const far = mobile ? 9 : tier === 'high' ? 16 : 12;

    for (const actor of cast.seated) {
      const seat = actor.seat;
      const moved = updateActor(actor, now, dt, camera, s.frame, far);
      if (!seat?.lead) continue;
      const paddle = paddles.current[seat.table];
      if (!paddle) continue;
      if (actor.raise <= 0.001) {
        if (moved) placePaddle(paddle, seat.table, PADDLE_REST[seat.table].pos, UP, actor.facing, 0);
        continue;
      }
      if (hideUserLead && seat.team === hideUserLead) {
        // In FPP mode, raise the user's own paddle straight into the upper-right foreground so the disc and crest are unclipped.
        _right.set(-actor.facing.z, 0, actor.facing.x);
        _hand.set(seat.x, 0.85 + actor.raise * 0.30, seat.z)
          .addScaledVector(actor.facing, 0.68)
          .addScaledVector(_right, 0.26);
        placePaddle(paddle, seat.table, _hand, actor.raisedFore, actor.facing, actor.raise);
        continue;
      }
      if (!actor.skeleton) continue;
      boneWorldPosition(actor.skeleton.bones.rHand, actor.skeleton, _hand);
      placePaddle(paddle, seat.table, _hand, actor.raisedFore, actor.facing, actor.raise);
    }

    const host = cast.auctioneer;
    if (host) {
      updateActor(host, now, dt, camera, s.frame, far);
      const skeleton = host.skeleton;
      if (skeleton) {
        const since = now - s.strikeAt;
        const pitch = gavelHand(since, _target);
        if (!host.hasBase) {
          // No standing clip: stand at ease, the left hand on the lectern, and look round the room.
          DOWN_OUT.set(0.1, -1, 0.12).applyAxisAngle(UP, host.yaw).normalize();
          aimBone(skeleton, skeleton.bones.lUpperArm, DOWN_OUT, 1);
          _v.set(-0.05, -0.55, 0.8).applyAxisAngle(UP, host.yaw).normalize();
          aimBone(skeleton, skeleton.bones.lForearm, _v, 1);
          turnAboutVertical(skeleton.bones.head, skeleton, 0.28 * Math.sin(now * 0.33) + 0.06 * Math.sin(now * 1.1));
          turnAboutVertical(skeleton.bones.spine, skeleton, 0.05 * Math.sin(now * 0.47));
        } else {
          // Talking clips wander; the auctioneer stays behind the lectern.
          skeleton.bones.root.position.x = 0;
          skeleton.bones.root.position.z = 0;
        }
        ELBOW_POLE.set(-0.55, -1, -0.35).applyAxisAngle(UP, host.yaw);
        reachRightArm(skeleton, _target, ELBOW_POLE, since < 0.95 || !host.hasBase ? 1 : 0.9);
        if (gavel.current) placeGavel(gavel.current, boneWorldPosition(skeleton.bones.rHand, skeleton, _hand), pitch);
      }
    }
  });

  return (
    <group>
      {cast.all.map((actor) => (
        <primitive key={actor.root.uuid} object={actor.root} />
      ))}
      <Paddles store={paddles} manifest={manifest} tables={tables} mobile={mobile} />
      <Gavel store={gavel} />
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Mannequins: what sits in the hall when no avatars (or no seated motion) have been delivered.
// ---------------------------------------------------------------------------------------------

const SUITS = ['#161b29', '#1d2433', '#23262c', '#101319', '#2a2f3b', '#3a3f4a', '#1b2a3a', '#2b2422'];
const SKINS = ['#b98d6b', '#a57450', '#8c5f3f', '#c59a78', '#7a5237', '#b4835d'];
const HAIRS = ['#0d0c0b', '#17120e', '#231a13', '#2c2c2e', '#57534e'];

/** A capsule of radius `r` from `a` to `b`. */
function limb(a: [number, number, number], b: [number, number, number], r: number): BufferGeometry {
  const from = new Vector3(...a);
  const to = new Vector3(...b);
  const dir = new Vector3().subVectors(to, from);
  const geometry = new CapsuleGeometry(r, dir.length(), 4, 10);
  const q = new Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
  geometry.applyMatrix4(new Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
  return geometry;
}

const merged = (parts: BufferGeometry[]): BufferGeometry => {
  const out = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  parts.forEach((p) => p.dispose());
  if (!out) throw new Error('mannequin geometry could not be merged');
  return out;
};

// Seat frame: the origin is on the floor under the hips, the person faces -Z (the stage), +X is their right.
const R_SHOULDER = new Vector3(0.2, 1.1, 0);
const R_REST_HAND = new Vector3(0.17, 0.81, -0.34);
const R_RAISED_HAND = new Vector3(0.31, 1.55, -0.2);
const R_REST_POLE = new Vector3(0.3, -1, 0.5);
const R_RAISED_POLE = new Vector3(0.6, -0.2, -0.3);
const ARM = { upper: 0.28, fore: 0.26 };

function seatedBody(): { suit: BufferGeometry; skin: BufferGeometry; hair: BufferGeometry } {
  const torso = new CapsuleGeometry(0.15, 0.34, 6, 14).scale(1.2, 1, 0.78).rotateX(-0.07).translate(0, 0.84, -0.01);
  const suit = merged([
    torso,
    limb([-0.2, 1.1, 0], [0.2, 1.1, 0], 0.075),
    limb([-0.1, 0.54, 0.02], [-0.1, 0.54, -0.4], 0.078),
    limb([0.1, 0.54, 0.02], [0.1, 0.54, -0.4], 0.078),
    limb([-0.1, 0.5, -0.42], [-0.1, 0.09, -0.44], 0.055),
    limb([0.1, 0.5, -0.42], [0.1, 0.09, -0.44], 0.055),
    new BoxGeometry(0.09, 0.07, 0.25).translate(-0.1, 0.035, -0.5),
    new BoxGeometry(0.09, 0.07, 0.25).translate(0.1, 0.035, -0.5),
    limb([-0.21, 1.09, 0], [-0.24, 0.84, -0.1], 0.052),
    limb([-0.24, 0.84, -0.1], [-0.16, 0.81, -0.33], 0.046),
  ]);
  const skin = merged([
    new SphereGeometry(0.1, 18, 14).scale(0.9, 1.12, 1).translate(0, 1.335, -0.02),
    new CylinderGeometry(0.046, 0.052, 0.1, 12).translate(0, 1.21, -0.005),
    new SphereGeometry(0.046, 10, 8).scale(1, 0.7, 1.2).translate(-0.15, 0.805, -0.37),
  ]);
  const hair = new SphereGeometry(0.105, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.92, 1.12, 1.03).rotateX(0.32).translate(0, 1.345, -0.006);
  return { suit, skin, hair };
}

const _shoulder = new Vector3();
const _elbow = new Vector3();
const _wrist = new Vector3();
const _goal = new Vector3();
const _pole = new Vector3();
const _segment = new Matrix4();
const _sq = new Quaternion();
const _mid = new Vector3();
const _one = new Vector3(1, 1, 1);

function segmentMatrix(a: Vector3, b: Vector3, out: Matrix4): Matrix4 {
  _v.subVectors(b, a).normalize();
  return out.compose(_mid.addVectors(a, b).multiplyScalar(0.5), _sq.setFromUnitVectors(UP, _v), _one);
}

function StandInPeople({ holderId, strikeSeq, hideUserLead, manifest, tables = TABLES, mobile = false }: PeopleProps) {
  const seats = useMemo(() => seatsFor(tables), [tables]);
  const events = useEvents(holderId, strikeSeq);
  const paddles = useRef<Array<Group | null>>([]);
  const gavel = useRef<Group | null>(null);
  const hostArm = useRef<{ upper: Group | null; fore: Group | null; hand: Group | null }>({ upper: null, fore: null, hand: null });
  const state = useRef({ holder: 0, strike: 0, strikeAt: -10, raise: seats.map(() => 0), until: seats.map(() => 0), dirty: true });

  const rig = useMemo(() => {
    const frames = seats.map((seat) => {
      const hidden = !!hideUserLead && seat.team === hideUserLead && seat.lead;
      const k = hidden ? 0.0001 : 0.96 + hash01(seat.seed * 3 + 9) * 0.08;
      return new Matrix4().makeRotationY(seat.yaw + Math.PI).setPosition(seat.x, hidden ? -10 : 0, seat.z).multiply(new Matrix4().makeScale(k, k, k));
    });
    const { suit, skin, hair } = seatedBody();
    const cloth = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.82, metalness: 0 });
    const flesh = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, metalness: 0 });
    const locks = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, metalness: 0 });
    const make = (geometry: BufferGeometry, material: Material, palette: string[], salt: number) => {
      const mesh = new InstancedMesh(geometry, material, seats.length);
      const color = new Color();
      seats.forEach((seat, i) => {
        mesh.setMatrixAt(i, frames[i]);
        mesh.setColorAt(i, color.set(palette[Math.floor(hash01(seat.seed * 7 + salt) * palette.length)]));
      });
      mesh.castShadow = !mobile;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    };
    const body = make(suit, cloth, SUITS, 1);
    const head = make(skin, flesh, SKINS, 2);
    const top = make(hair, locks, HAIRS, 3);
    const upperArm = make(new CapsuleGeometry(0.052, ARM.upper - 0.06, 4, 10), cloth, SUITS, 1);
    const foreArm = make(new CapsuleGeometry(0.046, ARM.fore - 0.05, 4, 10), cloth, SUITS, 1);
    const hand = make(new SphereGeometry(0.046, 10, 8), flesh, SKINS, 2);
    return { frames, meshes: [body, head, top, upperArm, foreArm, hand], upperArm, foreArm, hand, materials: [cloth, flesh, locks] };
  }, [seats, hideUserLead, mobile]);

  useEffect(
    () => () => {
      rig.meshes.forEach((mesh) => {
        mesh.geometry.dispose();
        mesh.dispose();
      });
      rig.materials.forEach((m) => m.dispose());
    },
    [rig],
  );

  useFrame(({ clock }, delta) => {
    const now = clock.elapsedTime;
    const dt = Math.min(delta, 0.1);
    const s = state.current;
    const ev = events.current;
    if (ev.holderStamp !== s.holder) {
      s.holder = ev.holderStamp;
      seats.forEach((seat, i) => {
        if (seat.lead && seat.team === ev.holder) s.until[i] = now + 1.9;
      });
    }
    if (ev.strikeStamp !== s.strike) {
      s.strike = ev.strikeStamp;
      s.strikeAt = now;
    }

    let changed = false;
    seats.forEach((seat, i) => {
      const raising = now < s.until[i];
      const next = approach(s.raise[i], raising ? 1 : 0, dt * (raising ? 4.2 : 2.6));
      if (next === s.raise[i] && !s.dirty) return;
      s.raise[i] = next;
      changed = true;
      const k = smooth(next);
      const frame = rig.frames[i];
      _goal.lerpVectors(R_REST_HAND, R_RAISED_HAND, k);
      _pole.lerpVectors(R_REST_POLE, R_RAISED_POLE, k);
      solveReach(R_SHOULDER, _goal, _pole, ARM.upper, ARM.fore, _elbow, _wrist);
      rig.upperArm.setMatrixAt(i, segmentMatrix(R_SHOULDER, _elbow, _segment).premultiply(frame));
      rig.foreArm.setMatrixAt(i, segmentMatrix(_elbow, _wrist, _segment).premultiply(frame));
      _segment.makeTranslation(_wrist.x, _wrist.y, _wrist.z).premultiply(frame);
      rig.hand.setMatrixAt(i, _segment);
      if (!seat.lead) return;
      const paddle = paddles.current[seat.table];
      if (!paddle) return;
      _hand.copy(_wrist).applyMatrix4(frame);
      _v.subVectors(_wrist, _elbow).transformDirection(frame);
      _target.set(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
      placePaddle(paddle, seat.table, _hand, _v, _target, next);
    });
    if (changed) {
      s.dirty = false;
      rig.upperArm.instanceMatrix.needsUpdate = true;
      rig.foreArm.instanceMatrix.needsUpdate = true;
      rig.hand.instanceMatrix.needsUpdate = true;
    }

    // The auctioneer's gavel arm.
    const arm = hostArm.current;
    const pitch = gavelHand(now - s.strikeAt, _target);
    _shoulder.set(-0.21, 1.4, 0).applyAxisAngle(UP, AUCTIONEER.yaw).add(_v.set(AUCTIONEER.x, STAGE.height, AUCTIONEER.z));
    _pole.set(-0.55, -1, -0.35).applyAxisAngle(UP, AUCTIONEER.yaw);
    solveReach(_shoulder, _target, _pole, 0.29, 0.27, _elbow, _wrist);
    if (arm.upper && arm.fore && arm.hand) {
      segmentMatrix(_shoulder, _elbow, _segment).decompose(arm.upper.position, arm.upper.quaternion, arm.upper.scale);
      segmentMatrix(_elbow, _wrist, _segment).decompose(arm.fore.position, arm.fore.quaternion, arm.fore.scale);
      arm.hand.position.copy(_wrist);
    }
    if (gavel.current) placeGavel(gavel.current, _wrist, pitch);
  });

  return (
    <group>
      {rig.meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
      <StandInAuctioneer arm={hostArm} />
      <Paddles store={paddles} manifest={manifest} tables={tables} mobile={mobile} />
      <Gavel store={gavel} />
    </group>
  );
}

function StandInAuctioneer({ arm }: { arm: RefObject<{ upper: Group | null; fore: Group | null; hand: Group | null }> }) {
  const parts = useMemo(() => {
    const suit = merged([
      new CapsuleGeometry(0.16, 0.36, 6, 14).scale(1.2, 1, 0.78).translate(0, 1.13, 0),
      limb([-0.21, 1.4, 0], [0.21, 1.4, 0], 0.078),
      limb([-0.095, 0.86, 0], [-0.1, 0.1, 0], 0.075),
      limb([0.095, 0.86, 0], [0.1, 0.1, 0], 0.075),
      new BoxGeometry(0.1, 0.07, 0.27).translate(-0.1, 0.035, 0.05),
      new BoxGeometry(0.1, 0.07, 0.27).translate(0.1, 0.035, 0.05),
      limb([0.22, 1.39, 0], [0.26, 1.13, 0.03], 0.053),
      limb([0.26, 1.13, 0.03], [0.2, 0.98, 0.22], 0.047),
    ]);
    const skin = merged([
      new SphereGeometry(0.1, 18, 14).scale(0.9, 1.12, 1).translate(0, 1.64, 0.02),
      new CylinderGeometry(0.046, 0.052, 0.1, 12).translate(0, 1.515, 0.005),
      new SphereGeometry(0.046, 10, 8).translate(0.19, 0.965, 0.25),
    ]);
    const hair = new SphereGeometry(0.105, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.92, 1.12, 1.03).rotateX(-0.32).translate(0, 1.65, 0.006);
    return { suit, skin, hair };
  }, []);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  return (
    <>
      <group position={[AUCTIONEER.x, STAGE.height, AUCTIONEER.z]} rotation={[0, AUCTIONEER.yaw, 0]}>
        <mesh geometry={parts.suit} castShadow receiveShadow>
          <meshStandardMaterial color="#141926" roughness={0.8} />
        </mesh>
        <mesh geometry={parts.skin} castShadow>
          <meshStandardMaterial color="#b98d6b" roughness={0.6} />
        </mesh>
        <mesh geometry={parts.hair} castShadow>
          <meshStandardMaterial color="#8d8a86" roughness={0.75} />
        </mesh>
      </group>
      <group
        ref={(g) => {
          arm.current.upper = g;
        }}
      >
        <mesh castShadow>
          <capsuleGeometry args={[0.053, 0.23, 4, 10]} />
          <meshStandardMaterial color="#141926" roughness={0.8} />
        </mesh>
      </group>
      <group
        ref={(g) => {
          arm.current.fore = g;
        }}
      >
        <mesh castShadow>
          <capsuleGeometry args={[0.047, 0.22, 4, 10]} />
          <meshStandardMaterial color="#141926" roughness={0.8} />
        </mesh>
      </group>
      <group
        ref={(g) => {
          arm.current.hand = g;
        }}
      >
        <mesh castShadow>
          <sphereGeometry args={[0.046, 10, 8]} />
          <meshStandardMaterial color="#b98d6b" roughness={0.6} />
        </mesh>
      </group>
    </>
  );
}

/** True when the delivered people can be seated: avatars, and at least one seated clip to play on them. */
export function hasCast(assets: HallAssets, tier: Quality, mobile = false): boolean {
  return pickAvatars(assets, tier, mobile).length > 0 && pickClips(assets, tier, mobile).some(isSeatedClip);
}

export default function People(props: PeopleProps) {
  return hasCast(props.assets, props.tier, !!props.mobile) ? <AvatarPeople {...props} /> : <StandInPeople {...props} />;
}
