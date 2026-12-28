'use client';

import { Environment, Lightformer, MeshReflectorMaterial, RoundedBox } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending, CanvasTexture, Color, DoubleSide, Object3D, PerspectiveCamera, SRGBColorSpace,
  type Group, type InstancedMesh, type Mesh, type MeshStandardMaterial, type PointLight, type SpotLight,
} from 'three';
import { FRANCHISES, type FranchiseProfile } from '@/data/franchises';
import { makeRng, shuffle } from '@/lib/rng';
import { textOn } from '../ui';
import type { HallBoard, HallProps } from './types';

/**
 * The procedural hall: every surface, person and light is generated in code, so it needs no
 * downloaded asset. It is the fallback of the photographic hall (while assets load, when they are
 * missing or fail, on the low quality tier and for people who ask for reduced motion).
 */

const STAGE_Z = -2;
const ARC_RADIUS = 7.6;
const ARC_SPREAD = 2.2;
const NEUTRAL = '#6f83b5';
const FONT = "'Barlow Condensed', 'Barlow', sans-serif";
const SKIN = ['#e0b08c', '#c68e63', '#a8744c', '#8d5a3a', '#d9a377'];
const SUIT = ['#1b2436', '#232a3a', '#2c2f38', '#1d2b33', '#352b2b'];
const CONFETTI = 180;

function seatsForSeed(seed?: number) {
  const list = seed === undefined ? FRANCHISES : shuffle(FRANCHISES, makeRng(seed ^ 0x5f3759df));
  return list.map((f, i) => {
    const angle = -ARC_SPREAD / 2 + (ARC_SPREAD * i) / (list.length - 1);
    return { f, angle, x: Math.sin(angle) * ARC_RADIUS, z: STAGE_Z + Math.cos(angle) * ARC_RADIUS };
  });
}

type ProceduralSeat = ReturnType<typeof seatsForSeed>[number];

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 16;
  return { canvas, texture };
}

function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number) {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${FONT}`;
    px -= 4;
  } while (ctx.measureText(text).width > maxWidth && px > 24);
}

function drawBoard(canvas: HTMLCanvasElement, board: HallBoard, color: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = 1536;
  const h = 480;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#040814');
  base.addColorStop(1, '#0d1730');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.82, h * 0.5, 20, w * 0.82, h * 0.5, w * 0.55);
  glow.addColorStop(0, `${color}cc`);
  glow.addColorStop(1, `${color}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 26;
  for (let x = -h; x < w; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h, 0);
    ctx.stroke();
  }
  ctx.restore();

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8b84b';
  ctx.font = `700 40px ${FONT}`;
  ctx.fillText('IPL MEGA AUCTION', 60, 84);
  ctx.fillStyle = '#9fb0d6';
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(board.set.toUpperCase(), 60, 130);

  ctx.fillStyle = '#ffffff';
  fitText(ctx, board.name.toUpperCase(), 700, 150, w * 0.56);
  ctx.fillText(board.name.toUpperCase(), 56, 300);

  ctx.fillStyle = '#e8b84b';
  ctx.fillRect(60, 340, 150, 8);

  const live = board.status === 'LIVE';
  ctx.textAlign = 'right';
  ctx.font = `700 40px ${FONT}`;
  ctx.fillStyle = board.status === 'SOLD' ? '#34d399' : board.status === 'UNSOLD' ? '#f87171' : '#ffffff';
  ctx.fillText(live ? (board.holder ? 'CURRENT BID' : 'BASE PRICE') : board.status, w - 60, 130);
  ctx.fillStyle = '#ffffff';
  fitText(ctx, board.amount, 700, 170, w * 0.36);
  ctx.fillText(board.amount, w - 56, 300);

  if (board.holder) {
    ctx.font = `700 54px ${FONT}`;
    const label = board.holder;
    const boxW = ctx.measureText(label).width + 56;
    ctx.fillStyle = color;
    ctx.fillRect(w - 60 - boxW, 336, boxW, 78);
    ctx.fillStyle = textOn(color);
    ctx.fillText(label, w - 88, 394);
  }
  ctx.textAlign = 'left';

  // Subtle dark seams so the wall reads as an LED panel without blurring text.
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1);
  ctx.restore();
}

function useBoardTexture(board: HallBoard, color: string, lite = false) {
  const { canvas, texture } = useMemo(() => makeCanvas(lite ? 1536 : 2048, lite ? 480 : 640), [lite]);
  const { set, name, amount, holder, status } = board;
  useEffect(() => {
    const paint = () => {
      drawBoard(canvas, { set, name, amount, holder, status }, color);
      texture.needsUpdate = true;
    };
    paint();
    // The first paint can land before the web font is ready; repaint once it is.
    void document.fonts.ready.then(paint);
  }, [canvas, texture, set, name, amount, holder, status, color]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function useTableLabels(lite = false) {
  const labels = useMemo(() => {
    const w = lite ? 256 : 512;
    const h = lite ? 64 : 128;
    const out: Record<string, CanvasTexture> = {};
    for (const f of FRANCHISES) {
      const { canvas, texture } = makeCanvas(w, h);
      out[f.id] = texture;
      const paint = () => {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const s = w / 512;
        ctx.save();
        ctx.setTransform(s, 0, 0, s, 0, 0);
        const g = ctx.createLinearGradient(0, 0, 512, 128);
        g.addColorStop(0, f.primaryColor);
        g.addColorStop(1, f.secondaryColor);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 512, 128);
        ctx.fillStyle = textOn(f.primaryColor);
        ctx.font = `700 96px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.code, 256, 70);
        ctx.restore();
        texture.needsUpdate = true;
      };
      paint();
      void document.fonts.ready.then(paint);
    }
    return out;
  }, [lite]);
  useEffect(() => () => Object.values(labels).forEach((t) => t.dispose()), [labels]);
  return labels;
}

function Person({ x, seed }: { x: number; seed: number }) {
  const skin = SKIN[seed % SKIN.length];
  const suit = SUIT[(seed * 3) % SUIT.length];
  return (
    <group position={[x, 0, 0.66]}>
      <mesh position={[0, 0.86, 0]} castShadow>
        <capsuleGeometry args={[0.2, 0.42, 6, 14]} />
        <meshStandardMaterial color={suit} roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.21, 0]}>
        <cylinderGeometry args={[0.06, 0.07, 0.1, 12]} />
        <meshStandardMaterial color={skin} roughness={0.6} />
      </mesh>
      <mesh position={[0, 1.37, 0]} castShadow>
        <sphereGeometry args={[0.125, 24, 18]} />
        <meshStandardMaterial color={skin} roughness={0.55} />
      </mesh>
      <mesh position={[0, 1.395, 0.02]}>
        <sphereGeometry args={[0.132, 20, 14, 0, Math.PI * 2, 0, Math.PI / 1.9]} />
        <meshStandardMaterial color={seed % 4 === 0 ? '#6b6f78' : '#15120f'} roughness={0.9} />
      </mesh>
    </group>
  );
}

function Delegation({ f, angle, x, z, raised, isUser, label, index }: {
  f: FranchiseProfile; angle: number; x: number; z: number; raised: boolean; isUser: boolean; label: CanvasTexture; index: number;
}) {
  const arm = useRef<Group>(null);
  const paddle = useRef<MeshStandardMaterial>(null);
  const trim = useRef<MeshStandardMaterial>(null);

  useFrame((_, delta) => {
    const k = Math.min(1, delta * 8);
    if (arm.current) arm.current.rotation.x += ((raised ? -0.12 : -1.42) - arm.current.rotation.x) * k;
    if (paddle.current) paddle.current.emissiveIntensity += ((raised ? 2.6 : 0.25) - paddle.current.emissiveIntensity) * k;
    if (trim.current) trim.current.emissiveIntensity += ((raised ? 3.2 : isUser ? 1.6 : 0.5) - trim.current.emissiveIntensity) * k;
  });

  return (
    <group position={[x, 0, z]} rotation={[0, angle, 0]}>
      {/* Round banquet table skirt & glossy top */}
      <mesh position={[0, 0.36, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.92, 0.98, 0.72, 36]} />
        <meshStandardMaterial color={f.primaryColor} roughness={0.82} />
      </mesh>
      <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.95, 0.95, 0.05, 36]} />
        <meshStandardMaterial color="#171d2b" roughness={0.28} metalness={0.4} />
      </mesh>
      {/* Curved front franchise banner facing the main stage & LED wall */}
      <mesh position={[0, 0.4, 0]}>
        <cylinderGeometry args={[0.985, 1.005, 0.34, 28, 1, true, Math.PI - 0.85, 1.7]} />
        <meshBasicMaterial map={label} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[1.01, 1.01, 0.03, 36, 1, true]} />
        <meshStandardMaterial ref={trim} color={isUser ? '#e8b84b' : f.primaryColor} emissive={isUser ? '#e8b84b' : f.primaryColor} emissiveIntensity={0.5} toneMapped={false} side={DoubleSide} />
      </mesh>
      {[-0.45, 0.45].map((a) => (
        <group key={a} position={[Math.sin(a) * 0.62, 0.78, Math.cos(a) * 0.62]} rotation={[0, a * 0.3, 0]}>
          <mesh>
            <boxGeometry args={[0.3, 0.015, 0.2]} />
            <meshStandardMaterial color="#2a3142" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.1, -0.1]} rotation={[-0.25, 0, 0]}>
            <planeGeometry args={[0.3, 0.19]} />
            <meshBasicMaterial color="#9fc4ff" toneMapped={false} side={DoubleSide} />
          </mesh>
        </group>
      ))}
      {[-0.75, 0, 0.75].map((a, i) => (
        <group key={a} position={[Math.sin(a) * 1.16, 0, Math.cos(a) * 1.16]} rotation={[0, a * 0.25, 0]}>
          <Person x={0} seed={index * 7 + i * 3} />
        </group>
      ))}
      <group ref={arm} position={[0.24, 1.08, 0.96]} rotation={[-1.42, 0, 0]}>
        <mesh position={[0, 0.24, 0]}>
          <capsuleGeometry args={[0.05, 0.42, 4, 10]} />
          <meshStandardMaterial color={SUIT[(index * 3 + 1) % SUIT.length]} roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.56, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.18]} />
          <meshStandardMaterial color="#e6e9f0" />
        </mesh>
        <mesh position={[0, 0.78, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.17, 0.17, 0.02, 32]} />
          <meshStandardMaterial ref={paddle} color={f.primaryColor} emissive={f.primaryColor} emissiveIntensity={0.25} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function Beam({ x, color, phase, still }: { x: number; color: string; phase: number; still: boolean }) {
  const ref = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = (still ? 0 : Math.sin(clock.elapsedTime * 0.35 + phase) * 0.16) - x * 0.03;
  });
  return (
    <group position={[x, 8, STAGE_Z - 1]}>
      <mesh ref={ref} position={[0, -4, 0]}>
        <coneGeometry args={[1.5, 8, 28, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.055} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Confetti({ strikeSeq, color }: { strikeSeq: number; color: string }) {
  const mesh = useRef<InstancedMesh>(null);
  const last = useRef(strikeSeq);
  const life = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);
  const bits = useMemo(
    () => Array.from({ length: CONFETTI }, () => ({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 })),
    [],
  );

  useFrame((_, delta) => {
    const inst = mesh.current;
    if (!inst) return;
    if (last.current !== strikeSeq) {
      last.current = strikeSeq;
      life.current = 3.2;
      const tint = [new Color(color), new Color('#e8b84b'), new Color('#ffffff')];
      bits.forEach((b, i) => {
        b.x = (Math.random() - 0.5) * 9;
        b.y = 6 + Math.random() * 2.5;
        b.z = STAGE_Z + (Math.random() - 0.5) * 5;
        b.vx = (Math.random() - 0.5) * 1.6;
        b.vy = -1 - Math.random() * 2;
        b.vz = (Math.random() - 0.5) * 1.2;
        b.spin = Math.random() * 6;
        inst.setColorAt(i, tint[i % tint.length]);
      });
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
    if (life.current <= 0) return;
    life.current -= delta;
    const hidden = life.current <= 0;
    bits.forEach((b, i) => {
      b.x += b.vx * delta;
      b.y += b.vy * delta;
      b.z += b.vz * delta;
      b.spin += delta * 5;
      dummy.position.set(b.x, hidden ? -10 : b.y, b.z);
      dummy.rotation.set(b.spin, b.spin * 0.7, b.spin * 1.3);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, CONFETTI]} frustumCulled={false}>
      <planeGeometry args={[0.07, 0.12]} />
      <meshBasicMaterial side={DoubleSide} toneMapped={false} />
    </instancedMesh>
  );
}

function Auctioneer({ strikeSeq, still }: { strikeSeq: number; still: boolean }) {
  const gavel = useRef<Group>(null);
  const flash = useRef<PointLight>(null);
  const last = useRef(strikeSeq);
  const swing = useRef(0);

  useFrame((_, delta) => {
    if (last.current !== strikeSeq) {
      last.current = strikeSeq;
      swing.current = 1;
    }
    swing.current = Math.max(0, swing.current - delta * 2.4);
    if (gavel.current) gavel.current.rotation.x = -1.1 * Math.sin(swing.current * Math.PI);
    // The strike flash is a strobe: people who ask for reduced motion do not get it.
    if (flash.current) flash.current.intensity = still ? 0 : swing.current * 60;
  });

  return (
    <group position={[0, 0.3, STAGE_Z]}>
      <RoundedBox args={[1.5, 1.15, 0.7]} radius={0.04} position={[0, 0.58, 0.5]} castShadow>
        <meshStandardMaterial color="#4a2d17" roughness={0.35} metalness={0.1} />
      </RoundedBox>
      <mesh position={[0, 0.72, 0.86]}>
        <planeGeometry args={[1.1, 0.36]} />
        <meshStandardMaterial color="#e8b84b" emissive="#e8b84b" emissiveIntensity={1.4} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.18, 0.5]}>
        <boxGeometry args={[1.6, 0.05, 0.8]} />
        <meshStandardMaterial color="#2d1a0c" roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.2, -0.25]} castShadow>
        <capsuleGeometry args={[0.24, 0.75, 8, 18]} />
        <meshStandardMaterial color="#111827" roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.42, -0.04]}>
        <boxGeometry args={[0.08, 0.34, 0.02]} />
        <meshStandardMaterial color="#8a1f2b" roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.93, -0.25]} castShadow>
        <sphereGeometry args={[0.16, 28, 22]} />
        <meshStandardMaterial color="#d6a47c" roughness={0.55} />
      </mesh>
      <mesh position={[0, 1.96, -0.28]}>
        <sphereGeometry args={[0.168, 22, 16, 0, Math.PI * 2, 0, Math.PI / 1.9]} />
        <meshStandardMaterial color="#b9bcc4" roughness={0.9} />
      </mesh>
      <group ref={gavel} position={[0.42, 1.5, 0.1]}>
        <mesh position={[0, 0, 0.18]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.018, 0.018, 0.4, 10]} />
          <meshStandardMaterial color="#7a4a1e" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0, 0.4]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.055, 0.055, 0.2, 18]} />
          <meshStandardMaterial color="#9a5f28" roughness={0.35} />
        </mesh>
      </group>
      <pointLight ref={flash} position={[0, 2.2, 1]} intensity={0} color="#ffe2a0" distance={14} />
    </group>
  );
}

function Rig({
  urgent, strikeSeq, still, fpp, userId, lookRef, seats,
}: {
  urgent: boolean;
  strikeSeq: number;
  still: boolean;
  fpp?: boolean;
  userId?: string;
  lookRef?: { current: { yaw: number; pitch: number } };
  seats: ProceduralSeat[];
}) {
  const { camera, size } = useThree();
  const shake = useRef(0);
  const last = useRef(strikeSeq);
  const lookState = useRef<{ yaw: number; pitch: number } | null>(null);
  const aspect = size.width / size.height;
  const seat = fpp ? seats.find((s) => s.f.id === userId) ?? seats[0] : null;
  const eyeX = seat ? seat.x - Math.sin(seat.angle) * 0.25 : 0;
  const eyeZ = seat ? seat.z - Math.cos(seat.angle) * 0.25 : 0;
  const eyeY = 1.32;
  const baseYaw = useMemo(() => Math.atan2(-eyeX, STAGE_Z - 4 - eyeZ), [eyeX, eyeZ]);
  const basePitch = useMemo(() => {
    const horiz = Math.hypot(-eyeX, STAGE_Z - 4 - eyeZ);
    return Math.atan2(2.3 - eyeY, Math.max(0.01, horiz));
  }, [eyeX, eyeZ]);

  useEffect(() => {
    if (seat) lookState.current = { yaw: baseYaw, pitch: basePitch };
  }, [seat, baseYaw, basePitch]);

  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    // Narrow portrait screens fit the full 13 m LED wall cleanly without clipping player photo or bid.
    const wallDist = seat ? Math.hypot(eyeX, eyeZ - (STAGE_Z - 4.83)) : 19.4;
    const portraitFov = Math.max(70, Math.min(98, (2 * Math.atan(13.6 / (2 * Math.max(6, wallDist) * Math.max(0.3, aspect))) * 180) / Math.PI));
    camera.fov = fpp
      ? (aspect < 1 ? portraitFov : aspect < 1.5 ? 64 : 56)
      : (aspect < 1 ? Math.max(66, Math.min(92, portraitFov)) : aspect < 1.5 ? 52 : 42);
    camera.near = 0.1;
    camera.far = 80;
    camera.updateProjectionMatrix();
  }, [camera, aspect, fpp, seat, eyeX, eyeZ]);

  useFrame(({ clock }, delta) => {
    if (seat) {
      const dt = Math.min(delta, 0.1);
      if (!lookState.current) lookState.current = { yaw: baseYaw, pitch: basePitch };
      const portraitPitchLift = aspect < 0.72 ? -0.1 : 0;
      const targetYaw = baseYaw + (lookRef?.current.yaw ?? 0);
      const targetPitch = Math.max(-1.25, Math.min(1.25, basePitch + portraitPitchLift + (lookRef?.current.pitch ?? 0)));
      const k = still ? 1 : 1 - Math.exp(-dt * 14);
      lookState.current.yaw += (targetYaw - lookState.current.yaw) * k;
      lookState.current.pitch += (targetPitch - lookState.current.pitch) * k;
      const { yaw, pitch } = lookState.current;
      // Strictly manual free 360° look in FPP fallback hall as well.
      camera.position.set(eyeX, eyeY, eyeZ);
      camera.lookAt(
        eyeX + Math.sin(yaw) * Math.cos(pitch) * 10,
        eyeY + Math.sin(pitch) * 10,
        eyeZ + Math.cos(yaw) * Math.cos(pitch) * 10,
      );
      return;
    }
    if (still) {
      // Reduced motion: one steady camera, no drift, no push-in and no shake.
      camera.position.set(0, 4.3, 12.6);
      camera.lookAt(0, 1.7, STAGE_Z);
      return;
    }
    if (last.current !== strikeSeq) {
      last.current = strikeSeq;
      shake.current = 1;
    }
    shake.current = Math.max(0, shake.current - delta * 2.5);
    const t = clock.elapsedTime;
    const push = urgent ? 1.2 : 0;
    camera.position.x += (Math.sin(t * 0.12) * 1.3 - camera.position.x) * 0.03;
    camera.position.y += (4.3 - push * 0.3 + shake.current * 0.07 * Math.sin(t * 70) - camera.position.y) * 0.06;
    camera.position.z += (12.6 - push - camera.position.z) * 0.03;
    camera.lookAt(0, 1.7, STAGE_Z);
  });
  return null;
}

function HolderSpot({ holderId, color, seats, castShadows = true }: { holderId: string | null; color: string; seats: ProceduralSeat[]; castShadows?: boolean }) {
  const light = useRef<SpotLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const seat = seats.find((s) => s.f.id === holderId);

  useEffect(() => {
    if (light.current) light.current.target = target;
  }, [target]);

  useFrame((_, delta) => {
    const k = Math.min(1, delta * 5);
    if (seat) {
      target.position.x += (seat.x - target.position.x) * k;
      target.position.z += (seat.z - target.position.z) * k;
    }
    if (light.current) light.current.intensity += ((seat ? 260 : 0) - light.current.intensity) * k;
  });

  return (
    <>
      <primitive object={target} position={[0, 0.8, 4]} />
      <spotLight ref={light} position={[0, 9, 3]} angle={0.2} penumbra={0.6} intensity={0} color={color} distance={22} castShadow={castShadows} shadow-mapSize={[512, 512]} />
    </>
  );
}

function Room({ board, color, urgent, still, lite = false }: { board: HallBoard; color: string; urgent: boolean; still: boolean; lite?: boolean }) {
  const texture = useBoardTexture(board, color, lite);
  const key = useRef<SpotLight>(null);
  useFrame(({ clock }) => {
    // The key light pulses when the clock runs down; held steady for reduced motion.
    if (key.current) key.current.intensity = 320 + (urgent && !still ? Math.sin(clock.elapsedTime * 11) * 110 : 0);
  });

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow={!lite}>
        <planeGeometry args={[60, 60]} />
        {lite ? (
          /* Single-pass dark glossy floor for mobile/fallback: avoids MeshReflectorMaterial rendering the entire scene twice. */
          <meshStandardMaterial color="#0b101d" roughness={0.38} metalness={0.55} />
        ) : (
          <MeshReflectorMaterial
            resolution={512} mirror={0.6} mixBlur={8} mixStrength={14} blur={[320, 90]}
            roughness={0.85} metalness={0.5} depthScale={1} minDepthThreshold={0.4} maxDepthThreshold={1.3} color="#0a0e18"
          />
        )}
      </mesh>

      <mesh position={[0, 0.15, STAGE_Z]} castShadow receiveShadow>
        <cylinderGeometry args={[3.6, 3.8, 0.3, 64]} />
        <meshStandardMaterial color="#141b2c" roughness={0.3} metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.31, STAGE_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.45, 3.6, 96]} />
        <meshBasicMaterial color="#e8b84b" toneMapped={false} />
      </mesh>

      <mesh position={[0, 5, -7.6]}>
        <planeGeometry args={[40, 12]} />
        <meshStandardMaterial color="#080d1a" roughness={0.95} />
      </mesh>
      <mesh position={[0, 4, -7]}>
        <boxGeometry args={[13.5, 4.5, 0.3]} />
        <meshStandardMaterial color="#05070d" roughness={0.4} metalness={0.7} />
      </mesh>
      <mesh position={[0, 4, -6.83]}>
        <planeGeometry args={[13, 4.06]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      {[-9.4, -8.2, 8.2, 9.4].map((x) => (
        <mesh key={x} position={[x, 4, -7.3]}>
          <boxGeometry args={[0.14, 7.5, 0.1]} />
          <meshStandardMaterial color={Math.abs(x) > 9 ? color : '#e8b84b'} emissive={Math.abs(x) > 9 ? color : '#e8b84b'} emissiveIntensity={2.2} toneMapped={false} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 14, 5, 0]} rotation={[0, -side * 1.15, 0]}>
          <planeGeometry args={[22, 12]} />
          <meshStandardMaterial color="#0a1020" roughness={0.9} />
        </mesh>
      ))}

      <mesh position={[0, 8.2, STAGE_Z - 1]}>
        <boxGeometry args={[18, 0.25, 0.25]} />
        <meshStandardMaterial color="#1c2232" metalness={0.8} roughness={0.4} />
      </mesh>
      {[-6, -3, 0, 3, 6].map((x) => (
        <mesh key={x} position={[x, 8, STAGE_Z - 1]}>
          <sphereGeometry args={[0.16, 16, 12]} />
          <meshBasicMaterial color="#fff2d0" toneMapped={false} />
        </mesh>
      ))}
      <Beam x={-6} color={color} phase={0} still={still} />
      <Beam x={-3} color="#fff2d0" phase={1.3} still={still} />
      <Beam x={3} color="#fff2d0" phase={2.6} still={still} />
      <Beam x={6} color={color} phase={3.9} still={still} />

      <hemisphereLight args={['#8fa6d8', '#0a0d14', 0.5]} />
      <spotLight ref={key} position={[0, 9, 3.5]} angle={0.34} penumbra={0.75} intensity={320} color="#fff0d2" distance={24} castShadow={!lite} shadow-mapSize={[lite ? 512 : 1024, lite ? 512 : 1024]} shadow-bias={-0.0004} />
      <directionalLight position={[0, 9, 16]} intensity={0.9} color="#b9c8ee" />
      <pointLight position={[-9, 4, -4]} intensity={120} color={color} distance={18} />
      <pointLight position={[9, 4, -4]} intensity={120} color={color} distance={18} />
    </>
  );
}

export interface ProceduralSceneProps extends HallProps {
  /** Reduced motion: one steady camera, no strobing light, no flash and no confetti. */
  still?: boolean;
  /** Leave out the screen-space passes (weak devices). */
  lite?: boolean;
  /** Shared manual FPP look angles (radians) so free 360° look works even on the low/fallback hall. */
  lookRef?: { current: { yaw: number; pitch: number } };
}

/** Scene content only: mount it inside a Canvas (it is the Suspense fallback of the photographic hall). */
export function ProceduralScene({ holderId, userId, strikeSeq, urgent, board, still = false, lite = false, fpp = false, lookRef, layoutSeed }: ProceduralSceneProps) {
  const labels = useTableLabels(lite);
  const seats = useMemo(() => seatsForSeed(layoutSeed), [layoutSeed]);
  const color = FRANCHISES.find((f) => f.id === holderId)?.primaryColor ?? NEUTRAL;
  return (
    <>
      <color attach="background" args={['#04070e']} />
      <fog attach="fog" args={['#04070e', 14, 34]} />
      <Environment resolution={lite ? 64 : 128} frames={1}>
        <Lightformer form="rect" intensity={2.2} color="#fff0d8" position={[0, 9, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[14, 5, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#7d9be0" position={[-10, 4, 6]} rotation={[0, Math.PI / 2, 0]} scale={[10, 4, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#7d9be0" position={[10, 4, 6]} rotation={[0, -Math.PI / 2, 0]} scale={[10, 4, 1]} />
      </Environment>
      <Rig urgent={urgent} strikeSeq={strikeSeq} still={still} fpp={fpp} userId={userId} lookRef={lookRef} seats={seats} />
      <Room board={board} color={color} urgent={urgent} still={still} lite={lite} />
      <Auctioneer strikeSeq={strikeSeq} still={still} />
      <HolderSpot holderId={holderId} color={color} seats={seats} castShadows={!lite} />
      {seats.map((s, i) => (
        <Delegation key={s.f.id} f={s.f} angle={s.angle} x={s.x} z={s.z} index={i} label={labels[s.f.id]} raised={s.f.id === holderId} isUser={s.f.id === userId} />
      ))}
      {!still && <Confetti strikeSeq={strikeSeq} color={color} />}
      {!lite && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.32} luminanceThreshold={1.15} luminanceSmoothing={0.14} />
          <Vignette offset={0.22} darkness={0.78} />
        </EffectComposer>
      )}
    </>
  );
}

export const PROCEDURAL_CAMERA = { position: [0, 4.3, 12.6] as [number, number, number], fov: 42, near: 0.1, far: 80 };

/** The procedural hall on its own canvas. */
export default function ProceduralHall(props: ProceduralSceneProps) {
  const lite = props.lite ?? false;
  return (
    <Canvas shadows="percentage" dpr={[1, lite ? 1 : 1.75]} camera={PROCEDURAL_CAMERA} gl={{ antialias: true, powerPreference: 'high-performance' }}>
      <ProceduralScene {...props} />
    </Canvas>
  );
}
