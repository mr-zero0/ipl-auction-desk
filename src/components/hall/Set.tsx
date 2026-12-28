'use client';

import { RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, InstancedMesh, Matrix4, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Vector3, Vector4, type CanvasTexture,
} from 'three';
import { tileMaps, type HallAssets } from './assets';
import { useLecternSign } from './board';
import { FLOOR_RADIUS, GAVEL_BLOCK, hash01, LECTERN, STAGE, STAGE_CENTRE_Z, TRUSS, WALL, WALL_CENTRE_Y } from './layout';
import { PropModel } from './props';
import {
  addEdgeFade, addWallReflection, buildDrapeGeometry, createBeamMaterial, createDustMaterial, createLedRibbonMaterial,
  createSoftShadowTexture, trussStruts, usePbr,
} from './surfaces';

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

function Truss({ beams, castShadows = true }: { beams: boolean; castShadows?: boolean }) {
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
    inst.castShadow = castShadows;
    inst.computeBoundingSphere();
    return inst;
  }, [struts, castShadows]);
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

/** Flanking angled LED wing pillars + animated stage fascia ticker ribbon (pure GPU shaders, zero canvas redraws). */
function LedAccents({ color, still }: { color: string; still: boolean }) {
  const wingMat = useMemo(() => createLedRibbonMaterial('#6f83b5', true), []);
  const fasciaMat = useMemo(() => createLedRibbonMaterial('#6f83b5', false), []);
  const target = useMemo(() => new Color(color), [color]);
  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = still ? 0 : clock.elapsedTime;
    wingMat.uniforms.uTime.value = t;
    fasciaMat.uniforms.uTime.value = t;
    (wingMat.uniforms.uColor.value as Color).lerp(target, Math.min(1, dt * 4));
    (fasciaMat.uniforms.uColor.value as Color).lerp(target, Math.min(1, dt * 4));
  });
  useEffect(
    () => () => {
      wingMat.dispose();
      fasciaMat.dispose();
    },
    [wingMat, fasciaMat],
  );
  return (
    <group>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (WALL.width / 2 + 0.92), WALL_CENTRE_Y, WALL.z + 0.42]} rotation={[0, -side * 0.28, 0]}>
          <mesh>
            <boxGeometry args={[0.92, WALL.height + 0.2, 0.12]} />
            <meshStandardMaterial color="#07080d" roughness={0.5} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0, 0.068]} material={wingMat}>
            <planeGeometry args={[0.72, WALL.height - 0.16]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, STAGE.height - 0.032, STAGE.frontZ + 0.032]} material={fasciaMat}>
        <planeGeometry args={[STAGE.width - 0.4, 0.048]} />
      </mesh>
    </group>
  );
}

/** Pure GPU volumetric floating dust motes illuminated by the truss spots (zero CPU loop per frame). */
function SpotlightDust({ count }: { count: number }) {
  const { geometry, material } = useMemo(() => {
    const geo = new BufferGeometry();
    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      pos[i * 3] = (hash01(i * 11 + 1) - 0.5) * 16;
      pos[i * 3 + 1] = 1.2 + hash01(i * 17 + 2) * 5.0;
      pos[i * 3 + 2] = -6.2 + hash01(i * 23 + 3) * 14.0;
      phase[i] = hash01(i * 31 + 4) * Math.PI * 2;
      size[i] = 0.8 + hash01(i * 37 + 5) * 1.9;
    }
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new BufferAttribute(phase, 1));
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    return { geometry: geo, material: createDustMaterial() };
  }, [count]);
  useFrame(({ clock, gl }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPixelRatio.value = Math.min(2, gl.getPixelRatio());
  });
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  if (count <= 0) return null;
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={7} />;
}

/** Brief golden dust/spark puff bursting from the sound block when the gavel strikes. */
function GavelSparks({ strikeSeq }: { strikeSeq: number }) {
  const COUNT = 24;
  const ref = useRef<InstancedMesh>(null);
  const last = useRef(strikeSeq);
  const life = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);
  const parts = useMemo(() => Array.from({ length: COUNT }, () => ({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0 })), []);
  useFrame((_, delta) => {
    const inst = ref.current;
    if (!inst) return;
    if (last.current !== strikeSeq) {
      last.current = strikeSeq;
      life.current = 0.65;
      parts.forEach((p, i) => {
        const a = (i / COUNT) * Math.PI * 2 + (hash01(strikeSeq * 13 + i) - 0.5) * 0.4;
        const sp = 0.45 + hash01(strikeSeq * 7 + i * 3) * 0.9;
        p.x = GAVEL_BLOCK.x;
        p.y = GAVEL_BLOCK.y + 0.02;
        p.z = GAVEL_BLOCK.z;
        p.vx = Math.cos(a) * sp;
        p.vy = 0.8 + hash01(strikeSeq * 19 + i) * 1.1;
        p.vz = Math.sin(a) * sp;
      });
    }
    if (life.current <= 0) return;
    const dt = Math.min(delta, 0.08);
    life.current -= dt;
    const hide = life.current <= 0;
    const s = hide ? 0 : Math.min(1, life.current * 2.2) * 0.024;
    parts.forEach((p, i) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 3.2 * dt;
      dummy.position.set(p.x, hide ? -10 : p.y, p.z);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, COUNT]} frustumCulled={false}>
      <octahedronGeometry args={[1, 0]} />
      <meshBasicMaterial color={[1.6, 1.25, 0.55]} toneMapped={false} />
    </instancedMesh>
  );
}

/** Grand ballroom perimeter pilasters & warm sconce glow strips visible when looking 360° around the hall. */
function BallroomDepth() {
  const { pilasters, sconces } = useMemo(() => {
    const pMats: Matrix4[] = [];
    const sMats: Matrix4[] = [];
    const q = new Object3D();
    const put = (x: number, z: number, ry: number) => {
      q.position.set(x, 3.6, z);
      q.rotation.set(0, ry, 0);
      q.updateMatrix();
      pMats.push(q.matrix.clone());
      q.position.set(x, 3.2, z);
      q.translateZ(0.24);
      q.updateMatrix();
      sMats.push(q.matrix.clone());
    };
    for (let x = -14; x <= 14; x += 7) put(x, 18.8, Math.PI);
    for (let z = -2; z <= 14; z += 8) {
      put(-17.8, z, Math.PI / 2);
      put(17.8, z, -Math.PI / 2);
    }
    const pGeo = new BoxGeometry(0.95, 7.2, 0.42);
    const pMat = new MeshStandardMaterial({ color: '#0d111a', roughness: 0.72, metalness: 0.25 });
    const sGeo = new PlaneGeometry(0.18, 2.2);
    const sMat = new MeshBasicMaterial({ color: new Color(1.05, 0.76, 0.4), transparent: true, opacity: 0.45, toneMapped: false });
    const pInst = new InstancedMesh(pGeo, pMat, pMats.length);
    const sInst = new InstancedMesh(sGeo, sMat, sMats.length);
    pMats.forEach((m, i) => pInst.setMatrixAt(i, m));
    sMats.forEach((m, i) => sInst.setMatrixAt(i, m));
    pInst.instanceMatrix.needsUpdate = true;
    sInst.instanceMatrix.needsUpdate = true;
    pInst.receiveShadow = true;
    return { pilasters: pInst, sconces: sInst };
  }, []);
  useEffect(
    () => () => {
      pilasters.geometry.dispose();
      (pilasters.material as MeshStandardMaterial).dispose();
      pilasters.dispose();
      sconces.geometry.dispose();
      (sconces.material as MeshBasicMaterial).dispose();
      sconces.dispose();
    },
    [pilasters, sconces],
  );
  return (
    <group>
      <primitive object={pilasters} />
      <primitive object={sconces} />
    </group>
  );
}

/** Ground contact AO decals for the lectern and trophy plinth on the stage deck. */
function StagePropsAO() {
  const tex = useMemo(() => createSoftShadowTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <>
      <mesh position={[LECTERN.x, STAGE.height + 0.005, LECTERN.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.65, 1.35]} />
        <meshBasicMaterial map={tex} transparent opacity={0.75} depthWrite={false} />
      </mesh>
      <mesh position={[5.6, STAGE.height + 0.005, -3.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.1, 1.1]} />
        <meshBasicMaterial map={tex} transparent opacity={0.72} depthWrite={false} />
      </mesh>
    </>
  );
}

interface SetProps {
  assets: HallAssets;
  anisotropy: number;
  wallTexture: CanvasTexture;
  /** Brightness of the LED wall relative to paper white. */
  wallGain: number;
  /** Fade the carpet into the photographed floor (only when there is a photograph to fade into). */
  fadeFloor: boolean;
  beams: boolean;
  holderColor?: string;
  strikeSeq?: number;
  dustCount?: number;
  still?: boolean;
  mobile?: boolean;
}

export default function HallSet({
  assets, anisotropy, wallTexture, wallGain, fadeFloor, beams,
  holderColor = '#6f83b5', strikeSeq = 0, dustCount = 0, still = false, mobile = false,
}: SetProps) {
  const camera = assets.props['tv-camera'];
  const trophy = assets.props.trophy;
  const surfaceAnisotropy = mobile ? Math.min(4, anisotropy) : anisotropy;
  return (
    <group>
      <Carpet assets={assets} anisotropy={surfaceAnisotropy} fade={fadeFloor} />
      <StageRiser assets={assets} anisotropy={surfaceAnisotropy} wallTexture={wallTexture} />
      <StagePropsAO />
      <Drapes assets={assets} />
      <LedWall texture={wallTexture} gain={wallGain} />
      <LedAccents color={holderColor} still={still} />
      <Truss beams={beams} castShadows={!mobile} />
      {!still && <SpotlightDust count={dustCount} />}
      <GavelSparks strikeSeq={strikeSeq} />
      <BallroomDepth />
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
