import { useLoader } from '@react-three/fiber';
import { useMemo } from 'react';
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial,
  SRGBColorSpace, TextureLoader, Vector3, Vector4, type MeshStandardMaterial, type Texture,
} from 'three';
import type { PbrMaps, PbrSet } from './assets';

/** Geometry and shader helpers of the photographic hall. */

// A 1 x 1 transparent PNG: keeps the number of loader hooks constant when a map is missing.
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** The maps of a scanned PBR set (null for a map the set does not have). Suspends while they load. */
export function usePbr(set: PbrSet | undefined): PbrMaps {
  const color = useLoader(TextureLoader, set?.color ?? BLANK);
  const normal = useLoader(TextureLoader, set?.normal ?? BLANK);
  const roughness = useLoader(TextureLoader, set?.roughness ?? BLANK);
  return useMemo(
    () => ({ map: set?.color ? color : null, normalMap: set?.normal ? normal : null, roughnessMap: set?.roughness ? roughness : null }),
    [set, color, normal, roughness],
  );
}

const WORLD_VARYING_VERTEX = '#include <common>\nvarying vec3 vHallWorld;';
const WORLD_ASSIGN_VERTEX = '#include <fog_vertex>\nvHallWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;';

export interface WallMirror {
  map: Texture;
  /** x of the left edge, y of the bottom edge, width, height (metres, world). */
  rect: Vector4;
  z: number;
  gain: number;
}

/**
 * Glossy stage deck: adds the mirror image of the LED wall, computed analytically (the wall is a
 * known rectangle), so the deck reflects the lot graphics without rendering the scene twice.
 */
export function addWallReflection(material: MeshStandardMaterial, mirror: WallMirror): void {
  const uniforms = {
    uWallMap: { value: mirror.map },
    uWallRect: { value: mirror.rect },
    uWallZ: { value: mirror.z },
    uWallGain: { value: mirror.gain },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', WORLD_VARYING_VERTEX).replace('#include <fog_vertex>', WORLD_ASSIGN_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vHallWorld;
        uniform sampler2D uWallMap;
        uniform vec4 uWallRect;
        uniform float uWallZ;
        uniform float uWallGain;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 hallV = normalize( vHallWorld - cameraPosition );
          vec3 hallN = normalize( inverseTransformDirection( normal, viewMatrix ) );
          vec3 hallR = reflect( hallV, hallN );
          if ( hallR.z < -0.001 ) {
            float hallT = ( uWallZ - vHallWorld.z ) / hallR.z;
            vec3 hallHit = vHallWorld + hallR * hallT;
            vec2 hallUv = ( hallHit.xy - uWallRect.xy ) / uWallRect.zw;
            vec2 hallEdge = smoothstep( vec2( -0.01 ), vec2( 0.05 ), hallUv ) * smoothstep( vec2( -0.01 ), vec2( 0.05 ), 1.0 - hallUv );
            float hallInside = hallEdge.x * hallEdge.y;
            if ( hallInside > 0.0 ) {
              float hallFresnel = 0.04 + 0.96 * pow( max( 0.0001, 1.0 - clamp( dot( -hallV, hallN ), 0.0, 1.0 ) ), 5.0 );
              float hallLod = 1.0 + roughnessFactor * 7.0 + hallT * 0.1;
              vec3 hallColor = textureLod( uWallMap, clamp( hallUv, 0.0, 1.0 ), hallLod ).rgb;
              totalEmissiveRadiance += hallColor * hallInside * hallFresnel * uWallGain * ( 1.0 - 0.7 * roughnessFactor );
            }
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => 'hall-wall-mirror';
  material.needsUpdate = true;
}

/** Fade a floor material out between two radii, so that the photographed floor beyond it takes over without a seam. */
export function addEdgeFade(material: MeshStandardMaterial, inner: number, outer: number): void {
  const uniforms = { uFade: { value: new Vector4(inner, outer, 0, 0) } };
  material.transparent = true;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', WORLD_VARYING_VERTEX).replace('#include <fog_vertex>', WORLD_ASSIGN_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHallWorld;\nuniform vec4 uFade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= 1.0 - smoothstep( uFade.x, uFade.y, length( vHallWorld.xz ) );');
  };
  material.customProgramCacheKey = () => 'hall-edge-fade';
  material.needsUpdate = true;
}

interface OutlinePoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
}

/** Points along a rounded rectangle in the XZ plane, with outward normals and arc length. */
function roundedOutline(width: number, depth: number, radius: number, step: number): { points: OutlinePoint[]; length: number } {
  const hw = width / 2 - radius;
  const hd = depth / 2 - radius;
  const corner = (Math.PI / 2) * radius;
  // Sides start at the front-left corner (-x, -z) and run counter-clockwise seen from above.
  const sides: Array<{ len: number; at: (t: number) => [number, number, number, number] }> = [
    { len: 2 * hw, at: (t) => [-hw + t, -hd - radius, 0, -1] },
    { len: corner, at: (t) => { const a = -Math.PI / 2 + t / radius; return [hw + Math.cos(a) * radius, -hd + Math.sin(a) * radius, Math.cos(a), Math.sin(a)]; } },
    { len: 2 * hd, at: (t) => [hw + radius, -hd + t, 1, 0] },
    { len: corner, at: (t) => { const a = t / radius; return [hw + Math.cos(a) * radius, hd + Math.sin(a) * radius, Math.cos(a), Math.sin(a)]; } },
    { len: 2 * hw, at: (t) => [hw - t, hd + radius, 0, 1] },
    { len: corner, at: (t) => { const a = Math.PI / 2 + t / radius; return [-hw + Math.cos(a) * radius, hd + Math.sin(a) * radius, Math.cos(a), Math.sin(a)]; } },
    { len: 2 * hd, at: (t) => [-hw - radius, hd - t, -1, 0] },
    { len: corner, at: (t) => { const a = Math.PI + t / radius; return [-hw + Math.cos(a) * radius, -hd + Math.sin(a) * radius, Math.cos(a), Math.sin(a)]; } },
  ];
  const length = sides.reduce((sum, side) => sum + side.len, 0);
  const count = Math.max(24, Math.round(length / step));
  const points: OutlinePoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const s = (i / count) * length;
    let rest = s;
    let side = sides[0];
    for (const candidate of sides) {
      side = candidate;
      if (rest <= candidate.len) break;
      rest -= candidate.len;
    }
    const [x, z, nx, nz] = side.at(Math.min(rest, side.len));
    points.push({ x, z, nx, nz, s });
  }
  return { points, length };
}

/**
 * A tablecloth: a flat top and a skirt that hangs to the floor in soft folds. One geometry is
 * shared by every table (the tables are the same size); the origin is on the floor under the centre.
 */
export function buildClothGeometry(width: number, depth: number, height: number, tile: number): BufferGeometry {
  const { points, length } = roundedOutline(width, depth, 0.05, 0.028);
  const n = points.length;
  const rows = [0, 0.03, 0.12, 0.3, 0.5, 0.72, 0.9, 1];
  const folds = Math.round(length / 0.21);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const v of rows) {
    const y = height - v * (height - 0.012);
    const amp = 0.004 + 0.05 * Math.pow(v, 1.25);
    const flare = 0.018 * v + (v > 0 ? 0.006 : 0);
    for (const p of points) {
      const phase = (p.s / length) * Math.PI * 2;
      const fold = Math.sin(phase * folds) * 0.7 + Math.sin(phase * (folds * 2 + 3) + 1.7) * 0.3;
      const out = flare + amp * (0.5 + 0.5 * fold);
      positions.push(p.x + p.nx * out, y, p.z + p.nz * out);
      uvs.push(p.s / tile, (height - y) / tile);
    }
  }
  for (let r = 0; r < rows.length - 1; r += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = r * n + i;
      const b = r * n + ((i + 1) % n);
      const c = (r + 1) * n + i;
      const d = (r + 1) * n + ((i + 1) % n);
      indices.push(a, b, c, b, d, c);
    }
  }
  // Top: a fan from the centre to the first ring.
  const centre = positions.length / 3;
  positions.push(0, height, 0);
  uvs.push(0, 0);
  for (let i = 0; i < n; i += 1) indices.push(centre, (i + 1) % n, i);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** A hanging drape: a wall of fabric with vertical pleats, facing +Z. */
export function buildDrapeGeometry(width: number, height: number, tile: number): BufferGeometry {
  const segments = Math.max(8, Math.round(width / 0.045));
  const geometry = new PlaneGeometry(width, height, segments, 1);
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const pleat = Math.sin(x * 20.5) * 0.045 + Math.sin(x * 47 + 1.1) * 0.012;
    pos.setZ(i, pleat);
    uv.setXY(i, (x * 1.25) / tile, (pos.getY(i) + height / 2) / tile);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const UP = new Vector3(0, 1, 0);

/** Matrix that turns a unit cylinder (along Y, radius 1, height 1) into a strut from `a` to `b`. */
export function strutMatrix(a: Vector3, b: Vector3, radius: number): Matrix4 {
  const dir = new Vector3().subVectors(b, a);
  const len = dir.length();
  const q = new Quaternion().setFromUnitVectors(UP, dir.normalize());
  return new Matrix4().compose(new Vector3().addVectors(a, b).multiplyScalar(0.5), q, new Vector3(radius, len, radius));
}

/** Struts of a square lighting truss from `a` to `b`: four chords and the lacing between them. */
export function trussStruts(a: Vector3, b: Vector3, size = 0.3, bay = 0.5): Matrix4[] {
  const axis = new Vector3().subVectors(b, a);
  const length = axis.length();
  axis.normalize();
  const side = Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3().crossVectors(axis, UP).normalize();
  const top = new Vector3().crossVectors(side, axis).normalize();
  const h = size / 2;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => new Vector3().addScaledVector(side, u * h).addScaledVector(top, v * h));
  const out: Matrix4[] = [];
  for (const c of corners) out.push(strutMatrix(new Vector3().addVectors(a, c), new Vector3().addVectors(b, c), 0.024));
  const bays = Math.max(1, Math.round(length / bay));
  for (let i = 0; i < bays; i += 1) {
    const p0 = new Vector3().copy(a).addScaledVector(axis, (i / bays) * length);
    const p1 = new Vector3().copy(a).addScaledVector(axis, ((i + 1) / bays) * length);
    for (let f = 0; f < 4; f += 1) {
      const from = corners[i % 2 === 0 ? f : (f + 1) % 4];
      const to = corners[i % 2 === 0 ? (f + 1) % 4 : f];
      out.push(strutMatrix(new Vector3().addVectors(p0, from), new Vector3().addVectors(p1, to), 0.011));
    }
  }
  return out;
}

/** Soft pleated round banquet tablecloth: flat top + hanging vertical satin folds with subtle flare. */
export function buildRoundClothGeometry(radius: number, height: number, tile = 0.55): BufferGeometry {
  const segs = 72;
  const rows = [0, 0.025, 0.1, 0.28, 0.5, 0.72, 0.9, 1];
  const folds = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const v of rows) {
    const y = height - v * (height - 0.01);
    const flare = 0.085 * Math.pow(v, 1.15);
    const amp = v === 0 ? 0 : 0.004 + 0.022 * Math.pow(v, 1.3);
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      const fold = Math.sin(a * folds) * 0.65 + Math.sin(a * (folds * 2 + 3) + 1.4) * 0.35;
      const r = radius + flare + amp * (0.5 + 0.5 * fold);
      positions.push(Math.sin(a) * r, y, Math.cos(a) * r);
      uvs.push((a * radius) / tile, (height - y) / tile);
    }
  }
  for (let r = 0; r < rows.length - 1; r += 1) {
    for (let i = 0; i < segs; i += 1) {
      const a = r * segs + i;
      const b = r * segs + ((i + 1) % segs);
      const c = (r + 1) * segs + i;
      const d = (r + 1) * segs + ((i + 1) % segs);
      indices.push(a, b, c, b, d, c);
    }
  }
  // Flat circular top fan
  const topRingStart = positions.length / 3;
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    positions.push(Math.sin(a) * radius, height, Math.cos(a) * radius);
    uvs.push((Math.sin(a) * radius) / tile, (Math.cos(a) * radius) / tile);
  }
  const centre = positions.length / 3;
  positions.push(0, height, 0);
  uvs.push(0, 0);
  for (let i = 0; i < segs; i += 1) indices.push(centre, topRingStart + i, topRingStart + ((i + 1) % segs));

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Shared soft radial contact-AO shadow decal texture (grounds tables, chairs, and lectern at zero shadow-map cost). */
export function createSoftShadowTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.68)');
    g.addColorStop(0.52, 'rgba(0,0,0,0.34)');
    g.addColorStop(0.82, 'rgba(0,0,0,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Shared soft additive glow disc (tabletop warm lamp halos, laptop screen pools, and floor skirt bounce). */
export function createGlowDiscTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.65)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Pure GPU animated LED ribbon shader (stage ticker fascia & flanking wing pillars — zero canvas redraws). */
export function createLedRibbonMaterial(color: string, vertical = false): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) },
      uTime: { value: 0 },
      uVertical: { value: vertical ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uVertical;
      varying vec2 vUv;
      void main() {
        float axis = uVertical > 0.5 ? vUv.y : vUv.x;
        float crossAxis = uVertical > 0.5 ? vUv.x : vUv.y;
        float edgeFade = smoothstep(0.0, 0.14, axis) * smoothstep(1.0, 0.86, axis);
        float pulse = 0.55 + 0.45 * sin(axis * 16.0 - uTime * 2.4);
        float sweep = smoothstep(0.18, 0.0, abs(fract(axis - uTime * 0.18) - 0.5));
        float grid = 0.86 + 0.14 * sin(vUv.x * 160.0) * sin(vUv.y * 120.0);
        float centerCore = smoothstep(0.5, 0.08, abs(crossAxis - 0.5));
        vec3 base = mix(vec3(0.08, 0.11, 0.19), uColor, 0.55 + 0.45 * centerCore);
        vec3 col = base * (0.45 + 0.48 * pulse + 0.55 * sweep) * grid * edgeFade;
        gl_FragColor = vec4(col, 0.92 * edgeFade);
      }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/** Pure GPU volumetric floating dust motes inside the spotlight cones (zero CPU updates per frame). */
export function createDustMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.24 + aPhase) * 0.35;
        p.y += sin(uTime * 0.19 + aPhase * 1.7) * 0.26;
        p.z += cos(uTime * 0.21 + aPhase * 0.9) * 0.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * uPixelRatio * (18.0 / max(2.0, -mv.z));
        vAlpha = 0.22 + 0.26 * (0.5 + 0.5 * sin(uTime * 0.8 + aPhase * 3.1));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float glow = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * glow * vAlpha, glow * vAlpha);
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}
export function createBeamMaterial(color: string, strength: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vToEye;
      varying float vAlong;
      void main() {
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vNormalView = normalize( normalMatrix * normal );
        vToEye = normalize( -mv.xyz );
        vAlong = uv.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec3 vNormalView;
      varying vec3 vToEye;
      varying float vAlong;
      void main() {
        vec3 n = vNormalView / max( length( vNormalView ), 0.0001 );
        vec3 e = vToEye / max( length( vToEye ), 0.0001 );
        float facing = clamp( abs( dot( n, e ) ), 0.0001, 1.0 );
        float alongCoord = clamp( vAlong, 0.0001, 1.0 );
        float core = pow( facing, 2.4 );
        float along = mix( 0.1, 1.0, pow( alongCoord, 1.7 ) ) * smoothstep( 0.0, 0.22, alongCoord );
        vec3 col = clamp( uColor * uStrength * core * along, 0.0, 4.0 );
        gl_FragColor = vec4( col, 1.0 );
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
    toneMapped: false,
  });
}
