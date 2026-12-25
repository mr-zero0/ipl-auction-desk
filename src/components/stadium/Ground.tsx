'use client';

import { useEffect } from 'react';
import {
  BackSide, CircleGeometry, MeshStandardMaterial, PlaneGeometry, type BufferGeometry, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BOARD_RADIUS, HALF_PITCH, PITCH_LENGTH, PITCH_WIDTH, POPPING_CREASE, RETURN_CREASE, ROPE_RADIUS, STAND_RADIUS,
} from './flight';
import { useOwned } from './owned';
import { boardTexture, grassTexture, pitchTexture, ropeTexture } from './textures';
import { useSurfaceMaps, type SurfaceAsset } from './useStadiumAssets';

const OUTFIELD_RADIUS = STAND_RADIUS + 2;
/** The prepared strip runs on behind both sets of stumps. */
const STRIP_LENGTH = PITCH_LENGTH + 3.9;
const LINE = 0.05;

const FIELD_PARS = /* glsl */ `
varying vec2 vField;
float fieldHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fieldNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fieldHash(i), fieldHash(i + vec2(1.0, 0.0)), f.x), mix(fieldHash(i + vec2(0.0, 1.0)), fieldHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fieldBands(float v, float width) {
  float s = sin(v * 3.14159265 / width);
  float w = fwidth(v) * 3.14159265 / width;
  return clamp(s / max(w * 1.5, 0.02), -1.0, 1.0);
}
`;

// Runs after the colour map: mowing bands, the paler square and the thirty-yard circle are
// drawn from the position on the field, so they stay sharp from every camera.
const FIELD_PAINT = /* glsl */ `
{
  vec2 p = vField;
  vec2 toEye = normalize(cameraPosition.xz - p + vec2(0.0001));
  float mow = fieldBands(p.x, 5.5) * (0.05 + 0.05 * abs(toEye.y)) + fieldBands(p.y, 5.5) * (0.04 + 0.05 * abs(toEye.x));
  float patchy = fieldNoise(p * 0.045) * 0.6 + fieldNoise(p * 0.19) * 0.4;
  vec3 turf = diffuseColor.rgb * (1.0 + mow) * (0.9 + 0.2 * patchy);

  vec2 sq = abs(p) - vec2(13.5, 15.5);
  float square = 1.0 - smoothstep(-0.25, 0.25, max(sq.x, sq.y));
  vec3 cut = diffuseColor.rgb * vec3(1.2, 1.15, 0.9) * (1.0 + 0.04 * fieldBands(p.x, 1.525)) * (0.95 + 0.1 * patchy);
  turf = mix(turf, cut, square);

  vec2 q = vec2(p.x, p.y - clamp(p.y, -10.06, 10.06));
  float ring = abs(length(q) - 27.43);
  float along = abs(p.y) <= 10.06 ? abs(p.y) : 10.06 + 27.43 * atan(abs(q.y), abs(q.x));
  float disc = step(0.72, fract(along / 2.2146 + 0.25));
  float mark = (1.0 - smoothstep(0.1, 0.1 + fwidth(ring) + 0.001, ring)) * disc;
  turf = mix(turf, vec3(0.82), mark * 0.9);

  diffuseColor.rgb = turf;
}
`;

function creaseGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const bar = (width: number, length: number, x: number, z: number) => {
    const g = new PlaneGeometry(width, length);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0, z);
    parts.push(g);
  };
  for (const end of [-1, 1]) {
    const stumps = end * HALF_PITCH;
    const popping = end * (HALF_PITCH - POPPING_CREASE);
    bar(2.64, LINE, 0, stumps);
    bar(3.66, LINE, 0, popping);
    for (const side of [-1, 1]) {
      // Return creases run from the popping crease to 2.44 m behind it; the wide guides stop at the stumps.
      bar(LINE, 2.44, side * RETURN_CREASE, end * (HALF_PITCH - POPPING_CREASE + 1.22));
      bar(LINE, POPPING_CREASE, side * 0.89, end * (HALF_PITCH - POPPING_CREASE / 2));
    }
  }
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged;
}

function tile(texture: Texture | null, across: number, along: number) {
  if (texture) texture.repeat.set(across, along);
}

interface GroundProps {
  grass: SurfaceAsset | null;
  pitch: SurfaceAsset | null;
  venueName: string | null;
  night: boolean;
  /** Called once the scanned surfaces have arrived or turned out to be absent. */
  onSettled?: () => void;
}

export function Ground({ grass, pitch, venueName, night, onSettled }: GroundProps) {
  const grassMaps = useSurfaceMaps(grass);
  const pitchMaps = useSurfaceMaps(pitch);
  const paintedGrass = useOwned(grassTexture, []);
  const paintedPitch = useOwned(pitchTexture, []);
  const boards = useOwned(() => boardTexture(venueName), [venueName]);
  const rope = useOwned(ropeTexture, []);
  const creases = useOwned(creaseGeometry, []);
  const outfieldGeometry = useOwned(() => new CircleGeometry(OUTFIELD_RADIUS, 128), []);

  const settled = !grassMaps.pending && !pitchMaps.pending;
  useEffect(() => {
    if (settled) onSettled?.();
  }, [settled, onSettled]);

  const outfield = useOwned(() => {
    const scanned = grassMaps.map !== null;
    const span = (OUTFIELD_RADIUS * 2) / (scanned ? grass?.tileMetres ?? 2.4 : 1.6);
    const map = grassMaps.map ?? paintedGrass;
    tile(map, span, span);
    tile(grassMaps.normalMap, span, span);
    tile(grassMaps.roughnessMap, span, span);
    tile(grassMaps.aoMap, span, span);
    const material = new MeshStandardMaterial({
      color: night ? '#609158' : '#ffffff',
      map,
      normalMap: grassMaps.normalMap,
      roughnessMap: grassMaps.roughnessMap,
      aoMap: grassMaps.aoMap,
      roughness: 0.95,
      metalness: 0,
    });
    material.normalScale.set(0.6, 0.6);
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vField;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FIELD_PARS}`)
        .replace('#include <map_fragment>', `#include <map_fragment>\n${FIELD_PAINT}`);
    };
    material.customProgramCacheKey = () => 'stadium-outfield';
    return material;
  }, [grassMaps, paintedGrass, grass?.tileMetres, night]);

  const strip = useOwned(() => {
    const scanned = pitchMaps.map !== null;
    const size = pitch?.tileMetres ?? 2;
    if (scanned) {
      tile(pitchMaps.map, PITCH_WIDTH / size, STRIP_LENGTH / size);
      tile(pitchMaps.normalMap, PITCH_WIDTH / size, STRIP_LENGTH / size);
      tile(pitchMaps.roughnessMap, PITCH_WIDTH / size, STRIP_LENGTH / size);
    }
    const material = new MeshStandardMaterial({
      map: pitchMaps.map ?? paintedPitch,
      normalMap: pitchMaps.normalMap,
      roughnessMap: pitchMaps.roughnessMap,
      roughness: 0.92,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    material.normalScale.set(0.5, 0.5);
    return material;
  }, [pitchMaps, paintedPitch, pitch?.tileMetres]);

  useEffect(() => {
    rope.repeat.set(54, 1);
    boards.repeat.set(-8, 1);
  }, [rope, boards]);

  return (
    <group>
      <mesh geometry={outfieldGeometry} material={outfield} rotation={[-Math.PI / 2, 0, 0]} receiveShadow />

      <mesh material={strip} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} receiveShadow>
        <planeGeometry args={[PITCH_WIDTH, STRIP_LENGTH]} />
      </mesh>
      <mesh geometry={creases} position={[0, 0.014, 0]} receiveShadow>
        <meshStandardMaterial color="#f3f1ea" roughness={0.9} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
      </mesh>

      {/* Boundary cushions, then the apron and the perimeter boards. */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.1, 0]}>
        <torusGeometry args={[ROPE_RADIUS, 0.16, 3, 220]} />
        <meshStandardMaterial map={rope} roughness={0.7} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <ringGeometry args={[BOARD_RADIUS + 0.25, OUTFIELD_RADIUS, 128]} />
        <meshStandardMaterial color={night ? '#3b414c' : '#6f7682'} roughness={0.95} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <cylinderGeometry args={[BOARD_RADIUS, BOARD_RADIUS, 1, 180, 1, true]} />
        <meshBasicMaterial map={boards} side={BackSide} color={night ? '#ffffff' : '#d9d9d9'} />
      </mesh>

      {/* Sight screens behind each arm: black, because the ball is white. */}
      {[-1, 1].map((end) => (
        <group key={end} position={[0, 0, end * (BOARD_RADIUS + 2.3)]}>
          <mesh position={[0, 3.9, 0]}>
            <boxGeometry args={[17, 5.4, 0.35]} />
            <meshStandardMaterial color="#0a0c10" roughness={0.55} />
          </mesh>
          {[-8.2, 8.2].map((x) => (
            <mesh key={x} position={[x, 2.1, 0]}>
              <boxGeometry args={[0.3, 4.2, 0.3]} />
              <meshStandardMaterial color="#565d69" roughness={0.6} metalness={0.4} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
