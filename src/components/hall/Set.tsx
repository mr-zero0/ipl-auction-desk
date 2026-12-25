'use client';

import { RoundedBox } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import {
  CylinderGeometry, DoubleSide, InstancedMesh, MeshStandardMaterial, Vector3, Vector4, type CanvasTexture, type Matrix4,
} from 'three';
import { tileMaps, type HallAssets } from './assets';
import { useLecternSign } from './board';
import { FLOOR_RADIUS, LECTERN, STAGE, STAGE_CENTRE_Z, TRUSS, WALL, WALL_CENTRE_Y } from './layout';
import { PropModel } from './props';
import { addEdgeFade, addWallReflection, buildDrapeGeometry, createBeamMaterial, trussStruts, usePbr } from './surfaces';

/** The built set: carpet, stage, LED wall, drapes, lighting truss with fixtures, lectern. */

function Carpet({ assets, anisotropy, fade }: { assets: HallAssets; anisotropy: number; fade: boolean }) {
  const set = assets.textures.carpet;
  const maps = usePbr(set);
  const material = useMemo(() => {
    const tiled = tileMaps(maps, set?.tileMeters ?? 2, FLOOR_RADIUS * 2, FLOOR_RADIUS * 2, anisotropy);
    const m = new MeshStandardMaterial({
      color: tiled.map ? '#3d2834' : '#2a1a22',
      map: tiled.map,
      normalMap: tiled.normalMap,
      roughnessMap: tiled.roughnessMap,
      roughness: tiled.roughnessMap ? 1 : 0.96,
      metalness: 0,
      envMapIntensity: 0.45,
    });
    if (fade) addEdgeFade(m, FLOOR_RADIUS * 0.62, FLOOR_RADIUS * 0.98);
    return m;
  }, [maps, set, anisotropy, fade]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={material}>
      <circleGeometry args={[FLOOR_RADIUS, 72]} />
    </mesh>
  );
}

function StageRiser({ assets, anisotropy, wallTexture }: { assets: HallAssets; anisotropy: number; wallTexture: CanvasTexture }) {
  const set = assets.textures['stage-floor'];
  const maps = usePbr(set);
  const curtain = usePbr(assets.textures.curtain);
  const deck = useMemo(() => {
    const tiled = tileMaps(maps, set?.tileMeters ?? 2, STAGE.width, STAGE.depth, anisotropy);
    const m = new MeshStandardMaterial({
      color: tiled.map ? '#5d5f66' : '#0b0c10',
      map: tiled.map,
      normalMap: tiled.normalMap,
      roughnessMap: tiled.roughnessMap,
      roughness: tiled.roughnessMap ? 0.55 : 0.24,
      metalness: 0,
      envMapIntensity: 0.9,
    });
    m.normalScale.set(0.35, 0.35);
    addWallReflection(m, {
      map: wallTexture,
      rect: new Vector4(-WALL.width / 2, WALL.bottom, WALL.width, WALL.height),
      z: WALL.z,
      gain: 1.5,
    });
    return m;
  }, [maps, set, anisotropy, wallTexture]);
  const skirt = useMemo(() => {
    const tiled = tileMaps(curtain, assets.textures.curtain?.tileMeters ?? 1, 1, 1, 4);
    return new MeshStandardMaterial({ color: '#08090c', normalMap: tiled.normalMap, roughness: 0.93, metalness: 0, side: DoubleSide, envMapIntensity: 0.5 });
  }, [curtain, assets.textures.curtain]);
  const frontDrape = useMemo(() => buildDrapeGeometry(STAGE.width + 0.1, STAGE.height, 1), []);
  const sideDrape = useMemo(() => buildDrapeGeometry(STAGE.depth, STAGE.height, 1), []);
  useEffect(
    () => () => {
      deck.dispose();
      skirt.dispose();
      frontDrape.dispose();
      sideDrape.dispose();
    },
    [deck, skirt, frontDrape, sideDrape],
  );

  return (
    <group>
      <mesh position={[0, STAGE.height, STAGE_CENTRE_Z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={deck}>
        <planeGeometry args={[STAGE.width, STAGE.depth]} />
      </mesh>
      {/* Aluminium nosing along the deck edge, then the black pleated skirt down to the carpet. */}
      <mesh position={[0, STAGE.height - 0.03, STAGE.frontZ + 0.012]} castShadow>
        <boxGeometry args={[STAGE.width + 0.04, 0.06, 0.03]} />
        <meshStandardMaterial color="#8d9299" metalness={1} roughness={0.38} />
      </mesh>
      <mesh position={[0, STAGE.height / 2, STAGE.frontZ + 0.05]} geometry={frontDrape} material={skirt} castShadow receiveShadow />
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (STAGE.width / 2 + 0.05), STAGE.height / 2, STAGE_CENTRE_Z]} rotation={[0, (side * Math.PI) / 2, 0]} geometry={sideDrape} material={skirt} castShadow />
      ))}
      {/* Steps at stage left, where the auctioneer walks on. */}
      {[0, 1].map((i) => (
        <mesh key={i} position={[-STAGE.width / 2 + 1.4, (STAGE.height / 3) * (i + 0.5), STAGE.frontZ + 0.3 * (2 - i) - 0.15]} castShadow receiveShadow>
          <boxGeometry args={[1.5, STAGE.height / 3, 0.3]} />
          <meshStandardMaterial color="#101114" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function LedWall({ texture, gain }: { texture: CanvasTexture; gain: number }) {
  return (
    <group position={[0, WALL_CENTRE_Y, WALL.z]}>
      <mesh position={[0, 0, -0.09]} castShadow>
        <boxGeometry args={[WALL.width + 0.16, WALL.height + 0.16, 0.16]} />
        <meshStandardMaterial color="#050506" roughness={0.55} metalness={0.4} />
      </mesh>
      {/* Keep toneMapped={false} and color <= Bloom threshold so LED text, stats, and portraits stay razor sharp. */}
      <mesh>
        <planeGeometry args={[WALL.width, WALL.height]} />
        <meshBasicMaterial map={texture} color={[gain, gain, gain]} fog={false} toneMapped={false} />
      </mesh>
      {/* Ground support: the wall stands on a low black base. */}
      <mesh position={[0, -WALL.height / 2 - (WALL.bottom - STAGE.height) / 2, -0.12]} castShadow>
        <boxGeometry args={[WALL.width + 0.16, WALL.bottom - STAGE.height, 0.3]} />
        <meshStandardMaterial color="#060607" roughness={0.7} />
      </mesh>
    </group>
  );
}

function Drapes({ assets }: { assets: HallAssets }) {
  const set = assets.textures.curtain;
  const maps = usePbr(set);
  const material = useMemo(() => {
    const tiled = tileMaps(maps, set?.tileMeters ?? 1, 1, 1, 4);
    // Stage blacks are never photographically black: wool serge under house light sits around 4% reflectance.
    return new MeshStandardMaterial({
      color: tiled.map ? '#3a3f55' : '#0c0e16',
      map: tiled.map,
      normalMap: tiled.normalMap,
      roughnessMap: tiled.roughnessMap,
      roughness: 0.92,
      metalness: 0,
      side: DoubleSide,
      envMapIntensity: 0.6,
    });
  }, [maps, set]);
  const back = useMemo(() => buildDrapeGeometry(38, 10.5, set?.tileMeters ?? 1), [set]);
  const wing = useMemo(() => buildDrapeGeometry(7.5, 10.5, set?.tileMeters ?? 1), [set]);
  useEffect(
    () => () => {
      material.dispose();
      back.dispose();
      wing.dispose();
    },
    [material, back, wing],
  );
  return (
    <group>
      <mesh position={[0, 5.2, STAGE.backZ + 0.15]} geometry={back} material={material} receiveShadow />
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (STAGE.width / 2 + 2.4), 5.2, STAGE.backZ + 2.4]} rotation={[0, -side * 0.9, 0]} geometry={wing} material={material} receiveShadow />
      ))}
    </group>
  );
}

/** Lamp positions on the front truss and where each one points. */
export const FIXTURES: Array<{ x: number; aim: [number, number, number]; color: string; beam: number }> = [
  { x: -7.4, aim: [-6.2, 1.4, -4.2], color: '#fff1dc', beam: 1 },
  { x: -5.2, aim: [-2.5, 0.5, -5], color: '#fff1dc', beam: 0.55 },
  { x: -3, aim: [-4.5, 0, 4], color: '#cfe0ff', beam: 0.8 },
  { x: -1, aim: [0, 0.5, -4.6], color: '#fff1dc', beam: 0.55 },
  { x: 1, aim: [1, 0, 6.5], color: '#cfe0ff', beam: 0.8 },
  { x: 3, aim: [3.2, 0.5, -5], color: '#fff1dc', beam: 0.55 },
  { x: 5.2, aim: [5, 0, 4.5], color: '#cfe0ff', beam: 0.8 },
  { x: 7.4, aim: [6, 0.5, -4.4], color: '#fff1dc', beam: 0.55 },
];

function Truss({ beams }: { beams: boolean }) {
  const struts = useMemo(() => {
    const out: Matrix4[] = [];
    const y = TRUSS.y;
    out.push(...trussStruts(new Vector3(-TRUSS.width / 2, y, TRUSS.z), new Vector3(TRUSS.width / 2, y, TRUSS.z)));
    for (const side of [-1, 1]) out.push(...trussStruts(new Vector3(side * TRUSS.towerX, 0, TRUSS.z), new Vector3(side * TRUSS.towerX, y - 0.15, TRUSS.z)));
    out.push(...trussStruts(new Vector3(-WALL.width / 2 - 0.6, WALL.bottom + WALL.height + 0.45, WALL.z + 0.25), new Vector3(WALL.width / 2 + 0.6, WALL.bottom + WALL.height + 0.45, WALL.z + 0.25)));
    return out;
  }, []);
  const mesh = useMemo(() => {
    const geometry = new CylinderGeometry(1, 1, 1, 6, 1, false);
    const material = new MeshStandardMaterial({ color: '#b9bec6', metalness: 1, roughness: 0.42, envMapIntensity: 1.1 });
    const inst = new InstancedMesh(geometry, material, struts.length);
    struts.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.computeBoundingSphere();
    return inst;
  }, [struts]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  return (
    <group>
      <primitive object={mesh} />
      {FIXTURES.map((f) => (
        <Fixture key={f.x} x={f.x} aim={f.aim} color={f.color} beam={beams ? f.beam : 0} />
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * TRUSS.towerX, 0.03, TRUSS.z]} receiveShadow castShadow>
          <boxGeometry args={[0.7, 0.06, 0.7]} />
          <meshStandardMaterial color="#2a2c30" metalness={0.9} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/** One hanging spot: yoke, can, glowing lens and its shaft of light in the haze. */
function Fixture({ x, aim, color, beam }: { x: number; aim: [number, number, number]; color: string; beam: number }) {
  const head = useRef<import('three').Group>(null);
  const origin = useMemo(() => new Vector3(x, TRUSS.y - 0.42, TRUSS.z), [x]);
  const length = useMemo(() => origin.distanceTo(new Vector3(...aim)), [origin, aim]);
  const beamMaterial = useMemo(() => createBeamMaterial(color, 0.16 * beam), [color, beam]);
  useEffect(() => {
    head.current?.lookAt(aim[0], aim[1], aim[2]);
  }, [aim]);
  useEffect(() => () => beamMaterial.dispose(), [beamMaterial]);
  return (
    <group>
      <mesh position={[x, TRUSS.y - 0.24, TRUSS.z]}>
        <boxGeometry args={[0.05, 0.22, 0.05]} />
        <meshStandardMaterial color="#111214" roughness={0.6} metalness={0.6} />
      </mesh>
      <group ref={head} position={origin}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.13, 0.105, 0.34, 20]} />
          <meshStandardMaterial color="#0c0d0f" roughness={0.5} metalness={0.7} />
        </mesh>
        <mesh position={[0, 0, 0.172]}>
          <circleGeometry args={[0.115, 24]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.175]}>
          <circleGeometry args={[0.07, 20]} />
          <meshBasicMaterial color={[9, 8.4, 7.2]} />
        </mesh>
        {beam > 0 && (
          <mesh position={[0, 0, 0.18 + length / 2]} rotation={[-Math.PI / 2, 0, 0]} material={beamMaterial} renderOrder={5}>
            <cylinderGeometry args={[0.1, 0.1 + length * 0.16, length, 28, 1, true]} />
          </mesh>
        )}
      </group>
    </group>
  );
}

function Lectern({ assets }: { assets: HallAssets }) {
  const wood = usePbr(assets.textures.wood);
  const sign = useLecternSign();
  const material = useMemo(() => {
    const tiled = tileMaps(wood, assets.textures.wood?.tileMeters ?? 1, 1.1, 1.1, 4);
    return new MeshStandardMaterial({
      color: tiled.map ? '#9a8f88' : '#4a2d17',
      map: tiled.map,
      normalMap: tiled.normalMap,
      roughnessMap: tiled.roughnessMap,
      roughness: tiled.roughnessMap ? 0.75 : 0.42,
      metalness: 0,
    });
  }, [wood, assets.textures.wood]);
  useEffect(() => () => material.dispose(), [material]);
  const model = assets.props.lectern;
  const mic = assets.props.microphone;
  return (
    <group position={[LECTERN.x, STAGE.height, LECTERN.z]}>
      {model ? (
        <PropModel asset={model} fit={{ height: 1.16, yaw: num(model.meta.yaw) }} />
      ) : (
        <group>
          <RoundedBox args={[0.78, 1.04, 0.5]} radius={0.025} smoothness={3} position={[0, 0.52, 0]} castShadow receiveShadow material={material} />
          <mesh position={[0, 1.075, -0.02]} rotation={[0.2, 0, 0]} castShadow receiveShadow material={material}>
            <boxGeometry args={[0.9, 0.05, 0.62]} />
          </mesh>
        </group>
      )}
      <mesh position={[0, 0.66, 0.262]}>
        <planeGeometry args={[0.6, 0.3]} />
        <meshStandardMaterial map={sign} roughness={0.5} metalness={0} />
      </mesh>
      {mic ? (
        <PropModel asset={mic} fit={{ height: 0.34, yaw: num(mic.meta.yaw) }} position={[0.18, 1.1, -0.02]} />
      ) : (
        <group position={[0.2, 1.1, 0.02]} rotation={[-0.5, 0, 0]}>
          <mesh position={[0, 0.16, 0]} castShadow>
            <cylinderGeometry args={[0.006, 0.006, 0.34, 8]} />
            <meshStandardMaterial color="#17181b" metalness={0.9} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.345, 0]} castShadow>
            <capsuleGeometry args={[0.017, 0.035, 4, 10]} />
            <meshStandardMaterial color="#232528" metalness={0.5} roughness={0.75} />
          </mesh>
        </group>
      )}
      {/* The sound block the gavel lands on. */}
      <mesh position={[-0.2, 1.118, 0.06]} rotation={[0.2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.055, 0.06, 0.03, 20]} />
        <meshStandardMaterial color="#3b2212" roughness={0.45} />
      </mesh>
    </group>
  );
}

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);

interface SetProps {
  assets: HallAssets;
  anisotropy: number;
  wallTexture: CanvasTexture;
  /** Brightness of the LED wall relative to paper white. */
  wallGain: number;
  /** Fade the carpet into the photographed floor (only when there is a photograph to fade into). */
  fadeFloor: boolean;
  beams: boolean;
}

export default function HallSet({ assets, anisotropy, wallTexture, wallGain, fadeFloor, beams }: SetProps) {
  const camera = assets.props['tv-camera'];
  const trophy = assets.props.trophy;
  return (
    <group>
      <Carpet assets={assets} anisotropy={anisotropy} fade={fadeFloor} />
      <StageRiser assets={assets} anisotropy={anisotropy} wallTexture={wallTexture} />
      <Drapes assets={assets} />
      <LedWall texture={wallTexture} gain={wallGain} />
      <Truss beams={beams} />
      <Lectern assets={assets} />
      {camera && (
        <>
          <PropModel asset={camera} fit={{ height: 1.15, yaw: num(camera.meta.yaw) }} position={[-10.4, 0, 2.2]} rotation={[0, -1.25, 0]} />
          <PropModel asset={camera} fit={{ height: 1.15, yaw: num(camera.meta.yaw) }} position={[10.4, 0, 9.5]} rotation={[0, 0.9, 0]} />
        </>
      )}
      {trophy && (
        <group position={[5.6, STAGE.height, -3.6]}>
          <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.28, 0.32, 0.9, 32]} />
            <meshStandardMaterial color="#0b0c0f" roughness={0.3} metalness={0.2} />
          </mesh>
          <PropModel asset={trophy} fit={{ height: 0.62, yaw: num(trophy.meta.yaw) }} position={[0, 0.9, 0]} />
        </group>
      )}
    </group>
  );
}
