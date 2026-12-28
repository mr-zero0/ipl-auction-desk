'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ACESFilmicToneMapping, Color, DoubleSide, Object3D, PCFShadowMap, PerspectiveCamera, Vector3,
  type InstancedMesh,
} from 'three';
import { FRANCHISES } from '@/data/franchises';
import { useManifest, type AssetManifest } from '@/lib/assets';
import { audio } from '@/lib/audio';
import {
  hasPhotoCore, preloadHall, resolveHallAssets, USED_PROPS, USED_TEXTURES, useRig, type HallAssets,
} from './hall/assets';
import Backdrop from './hall/Backdrop';
import { useWallTexture } from './hall/board';
import { publishReport, useHallControl } from './hall/control';
import { indexTablesByTeam, LECTERN, STAGE, tablesForSeed, tableToWorld, WALL, WALL_CENTRE_Y, type TableSpot } from './hall/layout';
import HallLights from './hall/Lights';
import People, { hasCast } from './hall/People';
import { PROCEDURAL_CAMERA, ProceduralScene } from './hall/ProceduralHall';
import {
  FrameGovernor, initialQuality, probeGpu, rememberedQuality, rememberQuality, tierDpr,
} from './hall/quality';
import type { RigInfo } from './hall/rig';
import HallSet from './hall/Set';
import Tables from './hall/Tables';
import type { CamName, HallBoard, HallProps, Quality } from './hall/types';

export type { HallBoard, HallProps };

const NEUTRAL = '#6f83b5';
const CONFETTI = 280;
const AUTO_SHOT_SEC = 8.5;
const FPP_EYE_Y = 1.29;

interface FppLook {
  yaw: number;
  pitch: number;
}

function fppSeatPose(userId: string, tableByTeam: Record<string, TableSpot>) {
  const table = tableByTeam[userId] ?? Object.values(tableByTeam)[0];
  const lead = table.seats.find((s) => s.lead) ?? table.seats[0];
  const [ex, ez] = tableToWorld(table, lead.lx, lead.lz - 0.08);
  const eye = new Vector3(ex, FPP_EYE_Y, ez);
  const stageTarget = new Vector3(0, 1.85, WALL.z + 1.0);
  const baseDir = new Vector3().subVectors(stageTarget, eye).normalize();
  const baseYaw = Math.atan2(baseDir.x, baseDir.z);
  const basePitch = Math.asin(Math.max(-0.99, Math.min(0.99, baseDir.y)));
  return { table, eye, baseYaw, basePitch };
}

/** Distance-aware vertical FOV so the full 12.8 m LED wall (portrait + stats + bid) fits on portrait phones without clipping. */
function computeFppFov(aspect: number, eye: Vector3): number {
  if (aspect >= 1.5) return 56;
  if (aspect >= 1) return 64;
  const wallDist = Math.hypot(eye.x, eye.z - WALL.z);
  const targetWidth = WALL.width * 1.06;
  const needed = (2 * Math.atan(targetWidth / (2 * Math.max(6, wallDist) * Math.max(0.3, aspect))) * 180) / Math.PI;
  return Math.max(70, Math.min(98, needed));
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  }, []);
  return reduced;
}

class PhotoErrorBoundary extends Component<{ children: ReactNode; onFail: (message: string) => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('Photographic hall failed; falling back to procedural hall', error);
    this.props.onFail(message);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function collectStandIns(assets: HallAssets, tier: Quality, mobile = false): string[] {
  const out: string[] = [];
  if (!assets.env?.light) out.push('env-light');
  if (!assets.env?.backdrop) out.push('env-backdrop');
  for (const id of USED_TEXTURES) {
    if (!assets.textures[id]?.color) out.push(`tex:${id}`);
  }
  for (const id of USED_PROPS) {
    if (!assets.props[id]) out.push(`prop:${id}`);
  }
  if (!hasCast(assets, tier, mobile)) out.push('people');
  return out;
}

function HallConfetti({ strikeSeq, color, secondary }: { strikeSeq: number; color: string; secondary: string }) {
  const mesh = useRef<InstancedMesh>(null);
  const last = useRef(strikeSeq);
  const life = useRef(0);
  const elapsed = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);
  const bits = useMemo(
    () => Array.from({ length: CONFETTI }, () => ({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, flutter: 0, phase: 0 })),
    [],
  );

  useFrame((_, delta) => {
    const inst = mesh.current;
    if (!inst) return;
    const dt = Math.min(delta, 0.08);
    if (last.current !== strikeSeq) {
      last.current = strikeSeq;
      life.current = 4.2;
      elapsed.current = 0;
      const tint = [new Color(color), new Color(secondary), new Color('#e8b84b'), new Color('#ffffff')];
      bits.forEach((b, i) => {
        const cannon = i % 2 === 0 ? -1 : 1;
        b.x = i < CONFETTI * 0.55 ? cannon * (4.6 + Math.random() * 1.4) : (Math.random() - 0.5) * 11.5;
        b.y = i < CONFETTI * 0.55 ? 2.1 + Math.random() * 0.6 : 6.4 + Math.random() * 2.2;
        b.z = -3.4 + (Math.random() - 0.5) * 3.8;
        b.vx = i < CONFETTI * 0.55 ? -cannon * (1.6 + Math.random() * 3.2) : (Math.random() - 0.5) * 1.5;
        b.vy = i < CONFETTI * 0.55 ? 4.8 + Math.random() * 3.2 : -1.0 - Math.random() * 1.7;
        b.vz = (Math.random() - 0.5) * 2.4;
        b.spin = Math.random() * 6;
        b.flutter = 2.5 + Math.random() * 4.5;
        b.phase = Math.random() * Math.PI * 2;
        inst.setColorAt(i, tint[i % tint.length]);
      });
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
    if (life.current <= 0) return;
    life.current -= dt;
    elapsed.current += dt;
    const hidden = life.current <= 0;
    const drag = Math.exp(-dt * 1.15);
    bits.forEach((b, i) => {
      b.vx *= drag;
      b.vz *= drag;
      b.vy = Math.max(-2.1, b.vy - 4.4 * dt);
      const sway = Math.sin(elapsed.current * b.flutter + b.phase) * 0.9;
      b.x += (b.vx + sway) * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.spin += dt * 5.2;
      const scale = hidden ? 0 : Math.min(1, life.current * 1.2);
      dummy.position.set(b.x, hidden ? -10 : b.y, b.z);
      dummy.rotation.set(b.spin, b.spin * 0.72, b.spin * 1.15);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, CONFETTI]} frustumCulled={false}>
      <planeGeometry args={[0.07, 0.145]} />
      <meshBasicMaterial side={DoubleSide} toneMapped={false} />
    </instancedMesh>
  );
}

interface Shot {
  pos: Vector3;
  look: Vector3;
  fov: number;
}

function shotPose(
  name: Exclude<CamName, 'auto'>,
  t: number,
  aspect: number,
  holderId: string | null,
  userId: string,
  urgent: boolean,
  tableByTeam: Record<string, TableSpot>,
): Shot {
  const narrow = aspect < 1 ? 18 : aspect < 1.5 ? 8 : 0;
  const push = urgent ? 1.1 : 0;
  switch (name) {
    case 'auctioneer':
      return {
        pos: new Vector3(LECTERN.x + 2.4 + Math.sin(t * 0.25) * 0.25, STAGE.height + 1.55, LECTERN.z + 3.5),
        look: new Vector3(LECTERN.x, STAGE.height + 1.38, LECTERN.z - 0.52),
        fov: 38 + narrow * 0.6,
      };
    case 'wall':
      return {
        pos: new Vector3(Math.sin(t * 0.2) * 0.4, WALL_CENTRE_Y + 0.05, 3.6 - push * 0.5),
        look: new Vector3(0, WALL_CENTRE_Y - 0.1, WALL.z),
        fov: 40 + narrow * 0.9,
      };
    case 'table': {
      const table = tableByTeam[holderId ?? userId] ?? tableByTeam[userId] ?? Object.values(tableByTeam)[0];
      const [cx, cz] = tableToWorld(table, 0.85, -2.9);
      const [lx, lz] = tableToWorld(table, 0, 0.3);
      return {
        pos: new Vector3(cx + Math.sin(t * 0.3) * 0.25, 1.85, cz),
        look: new Vector3(lx, 1.0, lz),
        fov: 42 + narrow * 0.6,
      };
    }
    case 'user': {
      const { eye } = fppSeatPose(userId, tableByTeam);
      return {
        pos: eye,
        look: new Vector3(0, 2.1, WALL.z + 1.0),
        fov: aspect < 1 ? 74 : aspect < 1.5 ? 64 : 56,
      };
    }
    case 'sweep': {
      const a = Math.sin(t * 0.18) * 0.52;
      return {
        pos: new Vector3(Math.sin(a) * 14.5, 3.4 + Math.cos(t * 0.22) * 0.35, -1 + Math.cos(a) * 13.8),
        look: new Vector3(0, 1.75, -3.5),
        fov: 44 + narrow * 0.9,
      };
    }
    case 'wide':
    default:
      return {
        pos: new Vector3(Math.sin(t * 0.1) * 1.0, 3.45 - push * 0.2, 14.3 - push),
        look: new Vector3(0, 1.55, -3.6),
        fov: 42 + narrow,
      };
  }
}

function BroadcastDirector({
  cam, holderId, userId, strikeSeq, urgent, status, still, tableByTeam,
}: {
  cam: CamName; holderId: string | null; userId: string; strikeSeq: number; urgent: boolean; status: HallBoard['status']; still: boolean; tableByTeam: Record<string, TableSpot>;
}) {
  const { camera, size } = useThree();
  const state = useRef({
    active: 'wide' as Exclude<CamName, 'auto'>,
    holder: holderId,
    strikeSeq,
    status,
    cutAt: 0,
    nextCutAt: AUTO_SHOT_SEC,
    shake: 0,
    initialized: false,
    slot: 0,
  });

  useFrame(({ clock }, delta) => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const t = clock.elapsedTime;
    const dt = Math.min(delta, 0.1);
    const s = state.current;
    const aspect = size.width / Math.max(1, size.height);

    let cut = false;
    if (still) {
      s.active = cam === 'auto' ? 'wide' : cam;
      const pose = shotPose(s.active, 0, aspect, holderId, userId, false, tableByTeam);
      camera.position.copy(pose.pos);
      camera.lookAt(pose.look);
      if (Math.abs(camera.fov - pose.fov) > 0.05) {
        camera.fov = pose.fov;
        camera.updateProjectionMatrix();
      }
      publishReport({ cam: s.active });
      return;
    }

    if (cam !== 'auto') {
      if (s.active !== cam) {
        s.active = cam;
        cut = true;
      }
    } else {
      if (s.strikeSeq !== strikeSeq) {
        s.strikeSeq = strikeSeq;
        s.shake = 1;
        s.active = 'wide';
        s.cutAt = t;
        s.nextCutAt = t + 4.2;
        cut = true;
      } else if (s.status !== status) {
        s.status = status;
        if (status === 'UP NEXT') {
          s.active = 'wall';
          s.nextCutAt = t + 3.2;
          cut = true;
        } else if (status === 'SOLD' || status === 'UNSOLD') {
          s.active = 'auctioneer';
          s.nextCutAt = t + 2.8;
          cut = true;
        }
      } else if (s.holder !== holderId) {
        s.holder = holderId;
        if (holderId && t - s.cutAt > 1.6) {
          s.active = 'table';
          s.cutAt = t;
          s.nextCutAt = t + 3.8;
          cut = true;
        }
      } else if (t >= s.nextCutAt) {
        const cycle: Array<Exclude<CamName, 'auto'>> = ['wide', 'sweep', 'auctioneer', 'wall', 'user'];
        s.slot = (s.slot + 1) % cycle.length;
        s.active = urgent ? 'wide' : cycle[s.slot];
        s.cutAt = t;
        s.nextCutAt = t + AUTO_SHOT_SEC;
        cut = true;
      }
    }

    s.shake = Math.max(0, s.shake - dt * 2.6);
    const pose = shotPose(s.active, t, aspect, holderId, userId, urgent, tableByTeam);
    if (!s.initialized || cut) {
      s.initialized = true;
      camera.position.copy(pose.pos);
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    } else {
      const k = 1 - Math.exp(-dt * 4);
      camera.position.lerp(pose.pos, k);
      const fovNext = camera.fov + (pose.fov - camera.fov) * k;
      if (Math.abs(fovNext - camera.fov) > 0.05) {
        camera.fov = fovNext;
        camera.updateProjectionMatrix();
      }
    }
    if (s.shake > 0.005) {
      camera.position.y += s.shake * 0.06 * Math.sin(t * 72);
    }
    camera.lookAt(pose.look);
    publishReport({ cam: s.active });
  });

  return null;
}

function ReadySignal({ tier, standIns }: { tier: Quality; standIns: string[] }) {
  const fired = useRef(false);
  useFrame(() => {
    if (fired.current) return;
    fired.current = true;
    publishReport({ mode: 'photo', ready: true, quality: tier, standIns, note: '' });
  });
  return null;
}

function FppDirector({
  userId, still, lookRef, tableByTeam,
}: {
  userId: string; still: boolean; lookRef: RefObject<FppLook>; tableByTeam: Record<string, TableSpot>;
}) {
  const { camera, size } = useThree();
  const seat = useMemo(() => fppSeatPose(userId, tableByTeam), [userId, tableByTeam]);
  const state = useRef({
    yaw: seat.baseYaw,
    pitch: seat.basePitch,
    fov: 56,
  });

  useEffect(() => {
    lookRef.current.yaw = 0;
    lookRef.current.pitch = 0;
    state.current.yaw = seat.baseYaw;
    state.current.pitch = seat.basePitch;
  }, [seat, lookRef]);

  useFrame((_, delta) => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const dt = Math.min(delta, 0.1);
    const s = state.current;
    const aspect = size.width / Math.max(1, size.height);
    // Distance-aware portrait FOV keeps the entire LED wall visible on narrow phones without edge clipping.
    const baseFov = computeFppFov(aspect, seat.eye);
    if (Math.abs(camera.fov - baseFov) > 0.05) {
      s.fov = baseFov;
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }

    // Tilt camera slightly down on portrait phones so the LED wall sits centered above the bottom dock.
    const portraitPitchLift = aspect < 0.72 ? -0.1 : 0;
    // Strictly manual free 360° user-controlled camera: never auto-pans, zooms, shakes, or glances.
    const userLook = lookRef.current;
    const targetYaw = seat.baseYaw + userLook.yaw;
    const targetPitch = Math.max(-1.25, Math.min(1.25, seat.basePitch + portraitPitchLift + userLook.pitch));
    const k = still ? 1 : 1 - Math.exp(-dt * 14);
    s.yaw += (targetYaw - s.yaw) * k;
    s.pitch += (targetPitch - s.pitch) * k;

    camera.position.set(seat.eye.x, seat.eye.y, seat.eye.z);
    const lookX = seat.eye.x + Math.sin(s.yaw) * Math.cos(s.pitch) * 10;
    const lookY = seat.eye.y + Math.sin(s.pitch) * 10;
    const lookZ = seat.eye.z + Math.cos(s.yaw) * Math.cos(s.pitch) * 10;
    camera.lookAt(lookX, lookY, lookZ);
    audio.setListener(seat.eye.x, seat.eye.z, s.yaw);
    publishReport({ cam: 'fpp' });
  });

  return null;
}

function PhotoHallScene({
  assets, manifest, rig, tier, mobile, cam, holderId, userId, strikeSeq, urgent, board, still, fpp, lookRef, tables, tableByTeam,
}: HallProps & {
  assets: HallAssets;
  manifest: AssetManifest | null;
  rig: RigInfo | null;
  tier: Quality;
  mobile: boolean;
  cam: CamName;
  still: boolean;
  fpp: boolean;
  lookRef: RefObject<FppLook>;
  tables: TableSpot[];
  tableByTeam: Record<string, TableSpot>;
}) {
  const gl = useThree((s) => s.gl);
  const holderTeam = FRANCHISES.find((f) => f.id === holderId);
  const color = holderTeam?.primaryColor ?? NEUTRAL;
  const secondary = holderTeam?.secondaryColor ?? '#e8b84b';
  const maxAniso = gl.capabilities.getMaxAnisotropy();
  const wallAnisotropy = Math.min(mobile ? 8 : tier === 'high' ? 16 : 8, maxAniso);
  const wallTexture = useWallTexture(manifest, board, holderId, urgent, wallAnisotropy, mobile);
  const anisotropy = mobile ? Math.min(4, maxAniso) : wallAnisotropy;
  const backdropUrl = mobile || tier !== 'high' ? assets.env?.backdropLow ?? assets.env?.backdrop ?? null : assets.env?.backdrop ?? assets.env?.backdropLow ?? null;
  const beams = tier === 'high' && !still && !mobile;
  const house = urgent ? 0.24 : 0.34;
  const standIns = useMemo(() => collectStandIns(assets, tier, mobile), [assets, tier, mobile]);

  return (
    <>
      <color attach="background" args={['#07080d']} />
      <fog attach="fog" args={['#07080d', 16, 42]} />
      <Backdrop env={assets.env} backdropUrl={backdropUrl} house={house} anisotropy={anisotropy} mobile={mobile} />
      <HallLights tier={tier} lightDirection={assets.env?.lightDirection ?? null} holderId={holderId} color={color} beams={beams} strikeSeq={strikeSeq} tableByTeam={tableByTeam} mobile={mobile} />
      <HallSet
        assets={assets}
        anisotropy={anisotropy}
        wallTexture={wallTexture}
        wallGain={urgent ? 1.04 : 0.98}
        fadeFloor={!!backdropUrl}
        beams={beams}
        holderColor={color}
        strikeSeq={strikeSeq}
        dustCount={still || mobile ? 0 : tier === 'high' ? 160 : 72}
        still={still}
        mobile={mobile}
      />
      <Tables assets={assets} manifest={manifest} userId={userId} holderId={holderId} tables={tables} mobile={mobile} />
      <People assets={assets} manifest={manifest} rig={rig} tier={tier} holderId={holderId} strikeSeq={strikeSeq} hideUserLead={fpp ? userId : null} tables={tables} mobile={mobile} />
      {!still && !mobile && <HallConfetti strikeSeq={strikeSeq} color={color} secondary={secondary} />}
      {fpp ? (
        <FppDirector userId={userId} still={still} lookRef={lookRef} tableByTeam={tableByTeam} />
      ) : (
        <BroadcastDirector cam={cam} holderId={holderId} userId={userId} strikeSeq={strikeSeq} urgent={urgent} status={board.status} still={still} tableByTeam={tableByTeam} />
      )}
      <ReadySignal tier={tier} standIns={standIns} />
      {/* Skip multi-pass EffectComposer/Bloom on mobile so WebGLRenderer's native ACES tone mapping runs directly in one pass. */}
      {!mobile && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={1.18} intensity={tier === 'high' ? 0.26 : 0.2} luminanceSmoothing={0.14} />
          <Vignette offset={0.28} darkness={0.56} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  );
}

export default function Hall3D(props: HallProps) {
  const manifest = useManifest();
  const control = useHallControl();
  const reduced = useReducedMotion();
  const gpu = useMemo(() => probeGpu(), []);
  const assets = useMemo(() => resolveHallAssets(manifest), [manifest]);
  const rig = useRig(assets.rigUrl);
  const [autoTier, setAutoTier] = useState<Quality>(() => rememberedQuality(gpu.mobile) ?? initialQuality(gpu));
  const [photoFailed, setPhotoFailed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const fpp = !!props.fpp;
  const tables = useMemo(() => tablesForSeed(props.layoutSeed), [props.layoutSeed]);
  const tableByTeam = useMemo(() => indexTablesByTeam(tables), [tables]);
  const lookRef = useRef<FppLook>({ yaw: 0, pitch: 0 });
  const dragRef = useRef<{ active: boolean; pointerId: number; x: number; y: number; yaw: number; pitch: number; moved: boolean }>({
    active: false, pointerId: -1, x: 0, y: 0, yaw: 0, pitch: 0, moved: false,
  });
  const lastTapRef = useRef(0);
  const mobile = gpu.mobile;

  const rawTier: Quality = control.quality !== 'auto' ? control.quality : autoTier;
  const tier: Quality = mobile && control.quality === 'auto' && rawTier === 'high' ? 'medium' : rawTier;
  const photoAvailable = hasPhotoCore(assets) && !photoFailed && gpu.webgl;
  const usePhoto = photoAvailable && tier !== 'low';

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!fpp) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragRef.current.active) return;
    const now = performance.now();
    if (e.pointerType === 'touch' && now - lastTapRef.current < 280) {
      lookRef.current.yaw = 0;
      lookRef.current.pitch = 0;
      lastTapRef.current = 0;
      return;
    }
    dragRef.current = { active: true, pointerId: e.pointerId, x: e.clientX, y: e.clientY, yaw: lookRef.current.yaw, pitch: lookRef.current.pitch, moved: false };
  };
  const onDoubleClick = () => {
    if (!fpp) return;
    lookRef.current.yaw = 0;
    lookRef.current.pitch = 0;
  };

  // Track drag globally on window so fast mouse/touch swipes never drop out of bounds or jump on multi-touch.
  useEffect(() => {
    if (!fpp) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active || e.pointerId !== d.pointerId) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 10) d.moved = true;
      const sens = e.pointerType === 'touch' ? 0.0062 : 0.0048;
      // Panorama-style drag: pull right to look left, pull left to look right — full 360° free look.
      lookRef.current.yaw = d.yaw + dx * sens;
      lookRef.current.pitch = Math.max(-1.15, Math.min(1.15, d.pitch + dy * (sens * 0.85)));
    };
    const end = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active || e.pointerId !== d.pointerId) return;
      // Only treat short stationary touches as tap candidates so consecutive swipes never snap the camera back.
      if (e.pointerType === 'touch' && !d.moved) lastTapRef.current = performance.now();
      else if (e.pointerType === 'touch') lastTapRef.current = 0;
      d.active = false;
      d.pointerId = -1;
    };
    const blur = () => {
      dragRef.current.active = false;
      dragRef.current.pointerId = -1;
    };
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.key === 'ArrowLeft') lookRef.current.yaw += 0.18;
      else if (e.key === 'ArrowRight') lookRef.current.yaw -= 0.18;
      else if (e.key === 'ArrowUp') lookRef.current.pitch = Math.min(1.15, lookRef.current.pitch + 0.14);
      else if (e.key === 'ArrowDown') lookRef.current.pitch = Math.max(-1.15, lookRef.current.pitch - 0.14);
      else if (e.key.toLowerCase() === 'r') {
        lookRef.current.yaw = 0;
        lookRef.current.pitch = 0;
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', blur);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', blur);
      window.removeEventListener('keydown', key);
    };
  }, [fpp]);

  useEffect(() => {
    if (!usePhoto) return;
    const backdrop = mobile || tier !== 'high' ? assets.env?.backdropLow ?? assets.env?.backdrop ?? null : assets.env?.backdrop ?? assets.env?.backdropLow ?? null;
    preloadHall(assets, backdrop, tier, mobile);
  }, [usePhoto, assets, tier, mobile]);

  useEffect(() => {
    if (!gpu.webgl) {
      publishReport({ mode: 'static', ready: true, quality: 'low', standIns: [], note: 'WebGL unavailable' });
      return;
    }
    if (!usePhoto) {
      const note = photoFailed ? 'Photographic hall failed to load' : tier === 'low' ? 'Low quality tier' : manifest ? 'Waiting for photographic assets' : 'Loading asset manifest';
      publishReport({ mode: 'procedural', ready: true, quality: tier, standIns: [], note });
    }
  }, [gpu.webgl, usePhoto, photoFailed, tier, manifest]);

  const handleTooSlow = useCallback(() => {
    setAutoTier((prev) => {
      const next: Quality = prev === 'high' ? 'medium' : 'low';
      if (next !== prev) rememberQuality(next);
      return next;
    });
  }, []);

  if (!gpu.webgl) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(80%_60%_at_50%_30%,#16213a,#060a13)] px-8 text-center text-sm text-muted">
        3D graphics are unavailable in this browser. The auction continues normally.
      </div>
    );
  }

  const rigReady = !assets.rigUrl || rig !== undefined;
  const renderPhoto = usePhoto && rigReady;
  const fallbackScene = <ProceduralScene {...props} still={reduced} lite={mobile || tier === 'low'} lookRef={lookRef} />;
  const fppInit = fpp ? fppSeatPose(props.userId, tableByTeam) : null;
  const initAspect = typeof window === 'undefined' ? 16 / 9 : window.innerWidth / Math.max(1, window.innerHeight);
  const initFov = fppInit ? computeFppFov(initAspect, fppInit.eye) : 42;

  return (
    <div
      className={`relative h-full w-full ${fpp ? 'cursor-grab active:cursor-grabbing touch-none overscroll-none select-none' : ''}`}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    >
      <Canvas
        shadows={{ type: PCFShadowMap }}
        dpr={tierDpr(tier, mobile)}
        camera={renderPhoto
          ? fppInit
            ? { position: [fppInit.eye.x, fppInit.eye.y, fppInit.eye.z], fov: initFov, near: 0.1, far: 120 }
            : { position: [0, 3.45, 14.3], fov: 42, near: 0.15, far: 120 }
          : PROCEDURAL_CAMERA}
        gl={{
          antialias: tier !== 'low',
          powerPreference: mobile ? 'default' : 'high-performance',
          toneMapping: ACESFilmicToneMapping,
          toneMappingExposure: 1,
        }}
        onCreated={({ gl }) => {
          const canvas = gl.domElement;
          const onLost = (e: Event) => {
            e.preventDefault();
            setContextLost(true);
            setPhotoFailed(true);
          };
          const onRestored = () => {
            setContextLost(false);
          };
          canvas.addEventListener('webglcontextlost', onLost, false);
          canvas.addEventListener('webglcontextrestored', onRestored, false);
        }}
      >
        <FrameGovernor tier={tier} mobile={mobile} locked={control.quality !== 'auto'} onTooSlow={handleTooSlow} />
        {renderPhoto ? (
          <PhotoErrorBoundary onFail={() => setPhotoFailed(true)}>
            <Suspense fallback={fallbackScene}>
              <PhotoHallScene
                {...props}
                assets={assets}
                manifest={manifest}
                rig={rig ?? null}
                tier={tier}
                mobile={mobile}
                cam={control.cam}
                still={reduced}
                fpp={fpp}
                lookRef={lookRef}
                tables={tables}
                tableByTeam={tableByTeam}
              />
            </Suspense>
          </PhotoErrorBoundary>
        ) : (
          fallbackScene
        )}
      </Canvas>
      {contextLost && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[radial-gradient(80%_60%_at_50%_30%,#16213a,#060a13)] px-6 text-center text-xs text-muted">
          Graphics context paused on this device — switching to lightweight hall…
        </div>
      )}
    </div>
  );
}
