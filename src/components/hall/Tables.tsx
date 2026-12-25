'use client';

import { useEffect, useMemo } from 'react';
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, SRGBColorSpace, type BufferGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AssetManifest } from '@/lib/assets';
import { tileMaps, type HallAssets } from './assets';
import { useTableBoards } from './board';
import { clothColor, hash01, TABLE, TABLES, tableToWorld } from './layout';
import { InstancedProp, placeAt } from './props';
import { buildClothGeometry, usePbr } from './surfaces';

/** The ten delegation tables: cloth in the franchise colour, printed board, chairs, laptops, bottles, papers. */

const TEAMS = TABLES.map((t) => t.team);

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

function Cloths({ assets }: { assets: HallAssets }) {
  const set = assets.textures.tablecloth;
  const maps = usePbr(set);
  const mesh = useMemo(() => {
    const tile = set?.tileMeters ?? 0.5;
    const geometry = buildClothGeometry(TABLE.width, TABLE.depth, TABLE.height, tile);
    const tiled = tileMaps(maps, 1, 1, 1, 4);
    // Cloth: no specular highlight to speak of, a soft sheen at grazing angles.
    const material = new MeshPhysicalMaterial({
      color: '#ffffff',
      normalMap: tiled.normalMap,
      roughnessMap: tiled.roughnessMap,
      roughness: tiled.roughnessMap ? 1 : 0.9,
      metalness: 0,
      sheen: 0.55,
      sheenRoughness: 0.6,
      sheenColor: new Color('#ffffff'),
      envMapIntensity: 0.8,
    });
    material.normalScale.set(0.7, 0.7);
    const inst = instanced(geometry, material, TABLES.map((t) => placeAt(t.x, 0, t.z, t.angle)));
    const color = new Color();
    TABLES.forEach((t, i) => inst.setColorAt(i, color.set(clothColor(t.team.primaryColor))));
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return inst;
  }, [maps, set]);
  useEffect(() => () => disposeInstanced(mesh), [mesh]);
  return <primitive object={mesh} />;
}

function Boards({ manifest, userId }: { manifest: AssetManifest | null; userId: string }) {
  const textures = useTableBoards(manifest, TEAMS, userId);
  return (
    <>
      {TABLES.map((t) => (
        <group key={t.team.id} position={[t.x, 0, t.z]} rotation={[0, t.angle, 0]}>
          <mesh position={[0, 0.4, -(TABLE.depth / 2 + 0.085)]} rotation={[0.035, Math.PI, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.72, 0.54, 0.008]} />
            <meshStandardMaterial color="#e9e9e6" roughness={0.6} metalness={0} />
          </mesh>
          <mesh position={[0, 0.4, -(TABLE.depth / 2 + 0.0905)]} rotation={[0.035, Math.PI, 0]}>
            <planeGeometry args={[1.72, 0.54]} />
            <meshStandardMaterial map={textures[t.team.id]} roughness={0.55} metalness={0} envMapIntensity={0.6} />
          </mesh>
          {t.team.id === userId && (
            // The user's own table: a thin warm light line on the carpet under the board.
            <mesh position={[0, 0.02, -(TABLE.depth / 2 + 0.16)]}>
              <boxGeometry args={[1.72, 0.018, 0.03]} />
              <meshBasicMaterial color={[2.4, 1.85, 0.75]} />
            </mesh>
          )}
        </group>
      ))}
    </>
  );
}

/** Seat placements: where each chair stands and which way it faces. */
const SEAT_PLACEMENTS: Matrix4[] = TABLES.flatMap((t) =>
  t.seats.map((s) => {
    const [x, z] = tableToWorld(t, s.lx, s.lz + 0.06);
    return placeAt(x, 0, z, t.angle);
  }),
);

function proceduralChair(): { cushions: BufferGeometry; frame: BufferGeometry } {
  const seat = new BoxGeometry(0.44, 0.07, 0.44).translate(0, 0.455, 0);
  const back = new BoxGeometry(0.42, 0.5, 0.045).rotateX(0.14).translate(0, 0.78, 0.235);
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => new CylinderGeometry(0.014, 0.012, 0.43, 8).translate(sx * 0.19, 0.215, sz * 0.19));
  const rails = [-1, 1].map((sx) => new CylinderGeometry(0.013, 0.013, 0.62, 8).rotateX(0.14).translate(sx * 0.2, 0.73, 0.245));
  return { cushions: mergeGeometries([seat, back])!, frame: mergeGeometries([...legs, ...rails])! };
}

function Chairs({ assets }: { assets: HallAssets }) {
  const model = assets.props.chair;
  const fabric = usePbr(assets.textures['fabric-chair']);
  const stand = useMemo(() => {
    if (model) return null;
    const { cushions, frame } = proceduralChair();
    const tiled = tileMaps(fabric, assets.textures['fabric-chair']?.tileMeters ?? 0.4, 0.44, 0.44, 2);
    const cloth = new MeshStandardMaterial({ color: tiled.map ? '#8a8f9c' : '#23262d', map: tiled.map, normalMap: tiled.normalMap, roughnessMap: tiled.roughnessMap, roughness: 0.9 });
    const metal = new MeshStandardMaterial({ color: '#b08d4f', metalness: 1, roughness: 0.35 });
    return [instanced(cushions, cloth, SEAT_PLACEMENTS), instanced(frame, metal, SEAT_PLACEMENTS)];
  }, [model, fabric, assets.textures]);
  useEffect(() => () => stand?.forEach(disposeInstanced), [stand]);
  if (model) {
    const yaw = typeof model.meta.yaw === 'number' ? model.meta.yaw : 0;
    return <InstancedProp asset={model} fit={{ height: typeof model.meta.height === 'number' ? model.meta.height : 0.92, yaw }} placements={SEAT_PLACEMENTS} />;
  }
  return (
    <>
      {stand?.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}

/** Things on the table tops, in the table frame: x along the table, z towards the delegates. */
function tabletop(kind: 'laptop' | 'bottle' | 'paper'): Matrix4[] {
  const out: Matrix4[] = [];
  TABLES.forEach((t) => {
    t.seats.forEach((s, i) => {
      const seed = t.index * 16 + i;
      const r = (n: number) => hash01(seed * 7 + n);
      const put = (lx: number, lz: number, turn: number) => {
        const [x, z] = tableToWorld(t, lx, lz);
        out.push(placeAt(x, TABLE.height + 0.004, z, t.angle + turn));
      };
      const hasLaptop = i % 2 === (t.index % 2 === 0 ? 0 : 1) || s.lead;
      if (kind === 'laptop' && hasLaptop && !s.lead) put(s.lx + (r(1) - 0.5) * 0.06, 0.06 + r(2) * 0.05, (r(3) - 0.5) * 0.25);
      if (kind === 'bottle') put(s.lx + 0.24 + (r(4) - 0.5) * 0.05, -0.2 + (r(5) - 0.5) * 0.14, r(6) * 6);
      if (kind === 'paper' && (!hasLaptop || s.lead)) put(s.lx - 0.02 + (r(7) - 0.5) * 0.08, 0.1 + r(8) * 0.06, (r(9) - 0.5) * 0.5);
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

function Laptops({ assets }: { assets: HallAssets }) {
  const model = assets.props.laptop;
  const placements = useMemo(() => tabletop('laptop'), []);
  const stand = useMemo(() => {
    if (model) return null;
    const base = new BoxGeometry(0.32, 0.014, 0.22).translate(0, 0.007, 0);
    const lid = new BoxGeometry(0.32, 0.2, 0.008).translate(0, 0.1, 0).rotateX(-0.32).translate(0, 0.012, -0.108);
    const shell = new MeshStandardMaterial({ color: '#9a9ea6', metalness: 0.9, roughness: 0.38 });
    const display = new PlaneGeometry(0.3, 0.185).translate(0, 0.1, 0.0046).rotateX(-0.32).translate(0, 0.012, -0.108);
    const screen = new MeshBasicMaterial({ map: screenTexture(), color: new Color(1.25, 1.25, 1.3) });
    return [instanced(mergeGeometries([base, lid])!, shell, placements), instanced(display, screen, placements, false)];
  }, [model, placements]);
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
    // The lid's back faces the stage: turn the model so that its screen looks at the delegate.
    const yaw = typeof model.meta.yaw === 'number' ? model.meta.yaw : 0;
    return <InstancedProp asset={model} fit={{ width: 0.34, yaw }} placements={placements} />;
  }
  return (
    <>
      {stand?.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}

function Bottles({ assets }: { assets: HallAssets }) {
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
    return [instanced(mergeGeometries([cap, label])!, print, placements), instanced(mergeGeometries([body, neck])!, water, placements, false)];
  }, [model, placements]);
  useEffect(() => () => stand?.forEach(disposeInstanced), [stand]);
  if (model) {
    const yaw = typeof model.meta.yaw === 'number' ? model.meta.yaw : 0;
    return <InstancedProp asset={model} fit={{ height: 0.22, yaw }} placements={placements} />;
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

interface TablesProps {
  assets: HallAssets;
  manifest: AssetManifest | null;
  userId: string;
}

export default function Tables({ assets, manifest, userId }: TablesProps) {
  return (
    <group>
      <Cloths assets={assets} />
      <Boards manifest={manifest} userId={userId} />
      <Chairs assets={assets} />
      <Laptops assets={assets} />
      <Bottles assets={assets} />
      <Papers />
    </group>
  );
}
