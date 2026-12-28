'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, CylinderGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, SRGBColorSpace, TorusGeometry, type BufferGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AssetManifest } from '@/lib/assets';
import { tileMaps, type HallAssets } from './assets';
import { useTableBoards } from './board';
import { clothColor, hash01, TABLE, TABLES, tableToWorld, type TableSpot } from './layout';
import { InstancedProp, placeAt } from './props';
import { buildRoundClothGeometry, createGlowDiscTexture, createSoftShadowTexture, usePbr } from './surfaces';

/** The ten delegation tables: cloth in the franchise colour, printed board, chairs, laptops, bottles, papers. */

function instanced(geometry: BufferGeometry, material: Material, matrices: Matrix4[], shadows = true): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function disposeInstanced(mesh: InstancedMesh) {
  mesh.geometry.dispose();
  (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
  mesh.dispose();
}

function Cloths({ assets, tables }: { assets: HallAssets; tables: TableSpot[] }) {
  const set = assets.textures.tablecloth;
  const maps = usePbr(set);
  const { mesh, rim } = useMemo(() => {
    const geometry = buildRoundClothGeometry(TABLE.radius, TABLE.height, 0.55);
    const tiled = tileMaps(maps, set?.tileMeters ?? 0.5, 1, 1, 4);
    // Draped pleated round franchise banquet tablecloth with subtle satin sheen.
    const material = new MeshPhysicalMaterial({
      color: '#ffffff',
      normalMap: tiled.normalMap,
      roughnessMap: tiled.roughnessMap,
      roughness: tiled.roughnessMap ? 1 : 0.88,
      metalness: 0,
      sheen: 0.65,
      sheenRoughness: 0.54,
      sheenColor: new Color('#ffffff'),
      envMapIntensity: 0.9,
    });
    material.normalScale.set(0.75, 0.75);
    const inst = instanced(geometry, material, tables.map((t) => placeAt(t.x, 0, t.z, t.angle)));
    const color = new Color();
    tables.forEach((t, i) => inst.setColorAt(i, color.set(clothColor(t.team.primaryColor))));
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

    // Gold piped trim around the edge of every round table top.
    const rimGeo = new TorusGeometry(TABLE.radius + 0.005, 0.014, 10, 48);
    rimGeo.rotateX(Math.PI / 2);
    rimGeo.translate(0, TABLE.height - 0.005, 0);
    const rimMat = new MeshStandardMaterial({ color: '#d4af37', metalness: 0.85, roughness: 0.28 });
    const rimInst = instanced(rimGeo, rimMat, tables.map((t) => placeAt(t.x, 0, t.z, t.angle)), false);

    return { mesh: inst, rim: rimInst };
  }, [maps, set, tables]);
  useEffect(
    () => () => {
      disposeInstanced(mesh);
      disposeInstanced(rim);
    },
    [mesh, rim],
  );
  return (
    <>
      <primitive object={mesh} />
      <primitive object={rim} />
    </>
  );
}

function Boards({ manifest, userId, tables, mobile = false }: { manifest: AssetManifest | null; userId: string; tables: TableSpot[]; mobile?: boolean }) {
  const teams = useMemo(() => tables.map((t) => t.team), [tables]);
  const textures = useTableBoards(manifest, teams, userId, mobile);
  const arc = 1.72;
  const thetaStart = Math.PI - arc / 2;
  const boardR = TABLE.radius + 0.068;
  return (
    <>
      {tables.map((t) => (
        <group key={t.team.id} position={[t.x, 0, t.z]} rotation={[0, t.angle, 0]}>
          {/* Curved stage-facing franchise banner wrapping smoothly around the round table skirt */}
          <mesh position={[0, 0.39, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[boardR, boardR + 0.03, 0.48, 36, 1, true, thetaStart, arc]} />
            <meshStandardMaterial map={textures[t.team.id]} roughness={0.5} metalness={0} envMapIntensity={0.65} />
          </mesh>
          {t.team.id === userId && (
            // Warm glowing ring arc on the floor highlighting the user's round table.
            <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[TABLE.radius + 0.14, TABLE.radius + 0.19, 48]} />
              <meshBasicMaterial color={[2.2, 1.7, 0.65]} />
            </mesh>
          )}
        </group>
      ))}
    </>
  );
}

/** Seat placements: chairs arranged around each round table, facing inward & toward the main screen. */
const SEAT_PLACEMENTS: Matrix4[] = TABLES.flatMap((t) =>
  t.seats.map((s) => {
    const r = Math.hypot(s.lx, s.lz) + 0.06;
    const lx = Math.sin(s.arcAngle) * r;
    const lz = Math.cos(s.arcAngle) * r;
    const [x, z] = tableToWorld(t, lx, lz);
    return placeAt(x, 0, z, s.heading);
  }),
);

function proceduralChair(): { cushions: BufferGeometry; frame: BufferGeometry } {
  const seat = new BoxGeometry(0.44, 0.07, 0.44).translate(0, 0.455, 0);
  const back = new BoxGeometry(0.42, 0.5, 0.045).rotateX(0.14).translate(0, 0.78, 0.235);
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => new CylinderGeometry(0.014, 0.012, 0.43, 8).translate(sx * 0.19, 0.215, sz * 0.19));
  const rails = [-1, 1].map((sx) => new CylinderGeometry(0.013, 0.013, 0.62, 8).rotateX(0.14).translate(sx * 0.2, 0.73, 0.245));
  return { cushions: mergeGeometries([seat, back])!, frame: mergeGeometries([...legs, ...rails])! };
}

function Chairs({ assets, castShadows = true }: { assets: HallAssets; castShadows?: boolean }) {
  const model = assets.props.chair;
  const fabric = usePbr(assets.textures['fabric-chair']);
  const stand = useMemo(() => {
    if (model) return null;
    const { cushions, frame } = proceduralChair();
    const tiled = tileMaps(fabric, assets.textures['fabric-chair']?.tileMeters ?? 0.4, 0.44, 0.44, 2);
    const cloth = new MeshStandardMaterial({ color: tiled.map ? '#8a8f9c' : '#23262d', map: tiled.map, normalMap: tiled.normalMap, roughnessMap: tiled.roughnessMap, roughness: 0.9 });
    const metal = new MeshStandardMaterial({ color: '#b08d4f', metalness: 1, roughness: 0.35 });
    return [instanced(cushions, cloth, SEAT_PLACEMENTS, castShadows), instanced(frame, metal, SEAT_PLACEMENTS, castShadows)];
  }, [model, fabric, assets.textures, castShadows]);
  useEffect(() => () => stand?.forEach(disposeInstanced), [stand]);
  if (model) {
    // chair.glb (dining_chair_02) has its backrest at -Z and faces +Z; turn by PI so it faces -Z (the table & stage).
    return <InstancedProp asset={model} fit={{ height: typeof model.meta.height === 'number' ? model.meta.height : 0.92, yaw: Math.PI }} placements={SEAT_PLACEMENTS} castShadow={castShadows} />;
  }
  return (
    <>
      {stand?.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}

/** Things placed radially on the round table tops directly in front of each seated delegate. */
function tabletop(kind: 'laptop' | 'bottle' | 'paper'): Matrix4[] {
  const out: Matrix4[] = [];
  TABLES.forEach((t) => {
    t.seats.forEach((s, i) => {
      const seed = t.index * 16 + i;
      const r = (n: number) => hash01(seed * 7 + n);
      const put = (rad: number, arcShift: number, turn: number) => {
        const a = s.arcAngle + arcShift;
        const [x, z] = tableToWorld(t, Math.sin(a) * rad, Math.cos(a) * rad);
        out.push(placeAt(x, TABLE.height + 0.004, z, s.heading + turn));
      };
      const hasLaptop = i % 2 === (t.index % 2 === 0 ? 0 : 1) || s.lead;
      if (kind === 'laptop' && hasLaptop && !s.lead) put(TABLE.radius - 0.34, (r(1) - 0.5) * 0.05, (r(3) - 0.5) * 0.2);
      if (kind === 'bottle') put(TABLE.radius - 0.56, 0.16 + (r(4) - 0.5) * 0.05, r(6) * 6);
      if (kind === 'paper' && (!hasLaptop || s.lead)) put(TABLE.radius - 0.34, (r(7) - 0.5) * 0.06, (r(9) - 0.5) * 0.4);
    });
  });
  return out;
}

function screenTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#eef2f7';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#1f5fbf';
    ctx.fillRect(0, 0, 256, 16);
    for (let row = 0; row < 11; row += 1) {
      ctx.fillStyle = row % 2 ? '#dfe6ef' : '#f6f8fb';
      ctx.fillRect(0, 22 + row * 12, 256, 12);
      ctx.fillStyle = '#56627a';
      for (let col = 0; col < 5; col += 1) ctx.fillRect(8 + col * 50, 26 + row * 12, 18 + ((row * 7 + col * 13) % 24), 4);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function Laptops({ assets, castShadows = true }: { assets: HallAssets; castShadows?: boolean }) {
  const model = assets.props.laptop;
  const placements = useMemo(() => tabletop('laptop'), []);
  const stand = useMemo(() => {
    if (model) return null;
    const base = new BoxGeometry(0.32, 0.014, 0.22).translate(0, 0.007, 0);
    const lid = new BoxGeometry(0.32, 0.2, 0.008).translate(0, 0.1, 0).rotateX(-0.32).translate(0, 0.012, -0.108);
    const shell = new MeshStandardMaterial({ color: '#9a9ea6', metalness: 0.9, roughness: 0.38 });
    const display = new PlaneGeometry(0.3, 0.185).translate(0, 0.1, 0.0046).rotateX(-0.32).translate(0, 0.012, -0.108);
    const screen = new MeshBasicMaterial({ map: screenTexture(), color: new Color(1.25, 1.25, 1.3) });
    return [instanced(mergeGeometries([base, lid])!, shell, placements, castShadows), instanced(display, screen, placements, false)];
  }, [model, placements, castShadows]);
  useEffect(
    () => () => {
      stand?.forEach((mesh) => {
        const material = mesh.material as MeshBasicMaterial;
        material.map?.dispose();
        disposeInstanced(mesh);
      });
    },
    [stand],
  );
  if (model) {
    // laptop.glb (classic_laptop) already has its screen facing +Z (toward the seated delegate); ignore any degree-valued meta.yaw.
    return <InstancedProp asset={model} fit={{ width: 0.34, yaw: 0 }} placements={placements} castShadow={castShadows} />;
  }
  return (
    <>
      {stand?.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}

function Bottles({ assets, castShadows = true }: { assets: HallAssets; castShadows?: boolean }) {
  const model = assets.props['water-bottle'];
  const placements = useMemo(() => tabletop('bottle'), []);
  const stand = useMemo(() => {
    if (model) return null;
    const body = new CylinderGeometry(0.03, 0.032, 0.17, 14).translate(0, 0.085, 0);
    const neck = new CylinderGeometry(0.014, 0.028, 0.035, 12).translate(0, 0.187, 0);
    const cap = new CylinderGeometry(0.0155, 0.0155, 0.018, 12).translate(0, 0.213, 0);
    const label = new CylinderGeometry(0.0326, 0.0326, 0.06, 14, 1, true).translate(0, 0.095, 0);
    const water = new MeshStandardMaterial({ color: '#d4e6f2', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false });
    const print = new MeshStandardMaterial({ color: '#1d63c4', roughness: 0.5 });
    return [instanced(mergeGeometries([cap, label])!, print, placements, castShadows), instanced(mergeGeometries([body, neck])!, water, placements, false)];
  }, [model, placements, castShadows]);
  useEffect(() => () => stand?.forEach(disposeInstanced), [stand]);
  if (model) {
    const yaw = typeof model.meta.yaw === 'number' ? model.meta.yaw : 0;
    return <InstancedProp asset={model} fit={{ height: 0.22, yaw }} placements={placements} castShadow={castShadows} />;
  }
  return (
    <>
      {stand?.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}

function Papers() {
  const mesh = useMemo(() => {
    const geometry = new BoxGeometry(0.21, 0.004, 0.297);
    const material = new MeshStandardMaterial({ color: '#e8e6df', roughness: 0.85 });
    return instanced(geometry, material, tabletop('paper'), false);
  }, []);
  useEffect(() => () => disposeInstanced(mesh), [mesh]);
  return <primitive object={mesh} />;
}

/** Baked contact-AO floor shadow discs under all 10 tables & all 35 chairs (zero shadow-map cost). */
function ContactAO() {
  const { tablesAO, chairsAO, aoTex } = useMemo(() => {
    const tex = createSoftShadowTexture();
    const mat = new MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.78, depthWrite: false });
    const tGeo = new PlaneGeometry(TABLE.radius * 2.85, TABLE.radius * 2.85).rotateX(-Math.PI / 2);
    const cGeo = new PlaneGeometry(0.76, 0.82).rotateX(-Math.PI / 2);
    const tMats = TABLES.map((t) => placeAt(t.x, 0.006, t.z, t.angle));
    const cMats = TABLES.flatMap((t) =>
      t.seats.map((s) => {
        const r = Math.hypot(s.lx, s.lz) + 0.06;
        const [x, z] = tableToWorld(t, Math.sin(s.arcAngle) * r, Math.cos(s.arcAngle) * r);
        return placeAt(x, 0.005, z, s.heading);
      }),
    );
    return { tablesAO: instanced(tGeo, mat, tMats, false), chairsAO: instanced(cGeo, mat.clone(), cMats, false), aoTex: tex };
  }, []);
  useEffect(
    () => () => {
      aoTex.dispose();
      disposeInstanced(tablesAO);
      disposeInstanced(chairsAO);
    },
    [tablesAO, chairsAO, aoTex],
  );
  return (
    <>
      <primitive object={tablesAO} />
      <primitive object={chairsAO} />
    </>
  );
}

/** Cordless brass banquet lamps at the centre of every round table + soft tabletop glow discs (zero extra PointLights). */
function TableLamps() {
  const { bases, shades, pools, glowTex } = useMemo(() => {
    const tex = createGlowDiscTexture();
    const mats = TABLES.map((t) => placeAt(t.x, TABLE.height, t.z, t.angle));
    const basePart = new CylinderGeometry(0.062, 0.072, 0.018, 16).translate(0, 0.009, 0);
    const stemPart = new CylinderGeometry(0.01, 0.013, 0.2, 10).translate(0, 0.11, 0);
    const finialPart = new CylinderGeometry(0.012, 0.012, 0.018, 10).translate(0, 0.285, 0);
    const brass = new MeshStandardMaterial({ color: '#d4af37', metalness: 0.92, roughness: 0.26 });

    const shadeGeo = new CylinderGeometry(0.056, 0.088, 0.115, 18, 1, false).translate(0, 0.228, 0);
    const shadeMat = new MeshBasicMaterial({ color: new Color(1.06, 0.9, 0.64), toneMapped: false });

    const poolGeo = new PlaneGeometry(1.05, 1.05).rotateX(-Math.PI / 2).translate(0, 0.003, 0);
    const poolMat = new MeshBasicMaterial({
      map: tex,
      color: new Color('#ffcb7a'),
      transparent: true,
      opacity: 0.36,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    return {
      bases: instanced(mergeGeometries([basePart, stemPart, finialPart])!, brass, mats, true),
      shades: instanced(shadeGeo, shadeMat, mats, false),
      pools: instanced(poolGeo, poolMat, mats, false),
      glowTex: tex,
    };
  }, []);
  useEffect(
    () => () => {
      glowTex.dispose();
      disposeInstanced(bases);
      disposeInstanced(shades);
      disposeInstanced(pools);
    },
    [bases, shades, pools, glowTex],
  );
  return (
    <>
      <primitive object={bases} />
      <primitive object={shades} />
      <primitive object={pools} />
    </>
  );
}

/** Soft cool-blue screen light pools resting on the cloth directly in front of each open laptop. */
function LaptopGlowPools() {
  const { mesh, glowTex } = useMemo(() => {
    const tex = createGlowDiscTexture();
    const out: Matrix4[] = [];
    TABLES.forEach((t) => {
      t.seats.forEach((s, i) => {
        const hasLaptop = i % 2 === (t.index % 2 === 0 ? 0 : 1) || s.lead;
        if (!hasLaptop || s.lead) return;
        const rad = TABLE.radius - 0.19;
        const [x, z] = tableToWorld(t, Math.sin(s.arcAngle) * rad, Math.cos(s.arcAngle) * rad);
        out.push(placeAt(x, TABLE.height + 0.003, z, s.heading));
      });
    });
    const geo = new PlaneGeometry(0.46, 0.34).rotateX(-Math.PI / 2);
    const mat = new MeshBasicMaterial({
      map: tex,
      color: new Color('#84b8ff'),
      transparent: true,
      opacity: 0.24,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    return { mesh: instanced(geo, mat, out, false), glowTex: tex };
  }, []);
  useEffect(
    () => () => {
      glowTex.dispose();
      disposeInstanced(mesh);
    },
    [mesh, glowTex],
  );
  return <primitive object={mesh} />;
}

/** Subtle franchise-coloured skirt bounce ring on the carpet (pulses gently for the leading bidder). */
function SkirtBounceRings({ holderId, tables }: { holderId?: string | null; tables: TableSpot[] }) {
  const matRef = useRef<MeshBasicMaterial | null>(null);
  const { mesh, glowTex } = useMemo(() => {
    const tex = createGlowDiscTexture();
    const geo = new PlaneGeometry(TABLE.radius * 3.1, TABLE.radius * 3.1).rotateX(-Math.PI / 2);
    const mat = new MeshBasicMaterial({
      map: tex,
      color: new Color('#ffffff'),
      transparent: true,
      opacity: 0.16,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    matRef.current = mat;
    const inst = instanced(geo, mat, tables.map((t) => placeAt(t.x, 0.011, t.z, t.angle)), false);
    const c = new Color();
    tables.forEach((t, i) => inst.setColorAt(i, c.set(t.team.primaryColor)));
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return { mesh: inst, glowTex: tex };
  }, [tables]);
  useFrame(({ clock }) => {
    if (matRef.current) matRef.current.opacity = holderId ? 0.16 + Math.sin(clock.elapsedTime * 3.2) * 0.04 : 0.14;
  });
  useEffect(
    () => () => {
      glowTex.dispose();
      disposeInstanced(mesh);
    },
    [mesh, glowTex],
  );
  return <primitive object={mesh} />;
}

interface TablesProps {
  assets: HallAssets;
  manifest: AssetManifest | null;
  userId: string;
  holderId?: string | null;
  tables?: TableSpot[];
  mobile?: boolean;
}

export default function Tables({ assets, manifest, userId, holderId = null, tables = TABLES, mobile = false }: TablesProps) {
  return (
    <group>
      <ContactAO />
      <SkirtBounceRings holderId={holderId} tables={tables} />
      <Cloths assets={assets} tables={tables} />
      <Boards manifest={manifest} userId={userId} tables={tables} mobile={mobile} />
      <Chairs assets={assets} castShadows={!mobile} />
      <TableLamps />
      <Laptops assets={assets} castShadows={!mobile} />
      <LaptopGlowPools />
      <Bottles assets={assets} castShadows={!mobile} />
      <Papers />
    </group>
  );
}
