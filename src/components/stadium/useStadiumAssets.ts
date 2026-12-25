'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  EquirectangularReflectionMapping, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3, type Texture,
} from 'three';
import { assetUrl, findAsset, useManifest, type AssetItem, type AssetManifest } from '@/lib/assets';

/**
 * What the asset manifest offers the ground: the photographed stadium, the scanned turf and
 * pitch, the stumps. Everything is optional; a missing or broken file leaves its slot null
 * and the scene paints or models that part itself.
 */
export interface EnvAsset {
  id: string;
  light: string | null;
  backdrop: string | null;
  /** Ground projection of the backdrop: height of the photographer's camera and radius of the dome, metres. */
  ground: { height: number; radius: number } | null;
  exposure: number;
  /** Unit vector from the ground towards the strongest light of the photograph. */
  sun: [number, number, number] | null;
  /** Turn of the photograph about the vertical axis, radians. */
  rotation: number;
}

export interface SurfaceAsset {
  color: string | null;
  normal: string | null;
  roughness: string | null;
  ao: string | null;
  /** Packed occlusion / roughness / metalness. */
  arm: string | null;
  /** Width of ground one copy of the texture covers. */
  tileMetres: number;
}

export interface StadiumAssets {
  /** False until the manifest has been read. */
  resolved: boolean;
  env: EnvAsset | null;
  grass: SurfaceAsset | null;
  pitch: SurfaceAsset | null;
  stumpsGlb: string | null;
}

function fileOf(item: AssetItem | undefined, roles: string[]): string | null {
  if (!item) return null;
  const keys = Object.keys(item.files);
  for (const role of roles) {
    const key = keys.find((k) => k.toLowerCase() === role);
    if (key) return assetUrl(item.files[key]);
  }
  return null;
}

function numberOf(meta: Record<string, unknown> | undefined, names: string[], fallback: number): number {
  for (const name of names) {
    const value = meta?.[name];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return fallback;
}

function directionOf(value: unknown): [number, number, number] | null {
  let v: Vector3 | null = null;
  if (Array.isArray(value) && value.length >= 3 && value.every((n) => typeof n === 'number')) {
    v = new Vector3(value[0], value[1], value[2]);
  } else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.y === 'number' && typeof o.z === 'number') {
      v = new Vector3(o.x, o.y, o.z);
    } else if (typeof o.azimuth === 'number' && typeof o.elevation === 'number') {
      const az = (o.azimuth * Math.PI) / 180;
      const el = (o.elevation * Math.PI) / 180;
      v = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    }
  }
  if (!v || v.lengthSq() < 1e-6) return null;
  v.normalize();
  // A light below the horizon cannot light a ground; lift it to a low sun.
  if (v.y < 0.12) v.setY(0.12).normalize();
  return [v.x, v.y, v.z];
}

function envOf(item: AssetItem | undefined, lowDetail: boolean): EnvAsset | null {
  if (!item) return null;
  const light = fileOf(item, ['light', 'hdr', 'ibl', 'env']);
  const full = fileOf(item, ['backdrop', 'background', 'sky']);
  const low = fileOf(item, ['backdroplow', 'backdrop_low', 'backdrop-low']);
  const backdrop = (lowDetail ? low ?? full : full ?? low) ?? null;
  if (!light && !backdrop) return null;
  const meta = item.meta;
  const g = meta?.ground;
  let ground: EnvAsset['ground'] = null;
  if (typeof g === 'number' && g > 0) ground = { height: g, radius: 160 };
  else if (g && typeof g === 'object') {
    const o = g as Record<string, unknown>;
    const height = numberOf(o, ['height', 'cameraHeight'], 0);
    if (height > 0) ground = { height, radius: Math.max(140, numberOf(o, ['radius'], 160)) };
  }
  return {
    id: item.id,
    light: light ?? backdrop,
    backdrop: backdrop ?? light,
    ground,
    exposure: numberOf(meta, ['exposure'], 1),
    sun: directionOf(meta?.dominantLightDirection ?? meta?.sunDirection),
    rotation: (numberOf(meta, ['rotationDeg', 'yawDeg'], 0) * Math.PI) / 180,
  };
}

function surfaceOf(item: AssetItem | undefined, tileMetres: number): SurfaceAsset | null {
  if (!item) return null;
  const surface: SurfaceAsset = {
    color: fileOf(item, ['color', 'albedo', 'diffuse', 'basecolor', 'base', 'map', 'col', 'diff']),
    normal: fileOf(item, ['normal', 'normalgl', 'normal_gl', 'nor', 'nor_gl', 'nrm']),
    roughness: fileOf(item, ['roughness', 'rough']),
    ao: fileOf(item, ['ao', 'occlusion', 'ambientocclusion']),
    arm: fileOf(item, ['arm', 'orm']),
    tileMetres: numberOf(item.meta, ['tileMetres', 'tileMeters', 'sizeMetres', 'sizeMeters', 'metres', 'meters', 'size'], tileMetres),
  };
  return surface.color ? surface : null;
}

export function resolveStadiumAssets(manifest: AssetManifest | null, night: boolean, lowDetail: boolean): StadiumAssets {
  if (!manifest) return { resolved: false, env: null, grass: null, pitch: null, stumpsGlb: null };
  // A night match needs a night photograph; a daylight one cannot stand in for it.
  const env = envOf(findAsset(manifest, 'env', night ? 'stadium-night' : 'stadium'), lowDetail);
  return {
    resolved: true,
    env,
    grass: surfaceOf(findAsset(manifest, 'textures', 'grass'), 2.4),
    pitch: surfaceOf(findAsset(manifest, 'textures', 'pitch'), 2),
    stumpsGlb: fileOf(findAsset(manifest, 'props', 'stumps'), ['glb', 'model', 'gltf']),
  };
}

export function useStadiumAssets(night: boolean, lowDetail: boolean): StadiumAssets {
  const manifest = useManifest();
  return useMemo(() => resolveStadiumAssets(manifest, night, lowDetail), [manifest, night, lowDetail]);
}

async function loadEquirect(url: string): Promise<Texture> {
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase();
  let texture: Texture;
  if (ext === 'hdr') {
    const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js');
    texture = await new HDRLoader().loadAsync(url);
  } else if (ext === 'exr') {
    const { EXRLoader } = await import('three/examples/jsm/loaders/EXRLoader.js');
    texture = await new EXRLoader().loadAsync(url);
  } else {
    texture = await new TextureLoader().loadAsync(url);
    texture.colorSpace = SRGBColorSpace;
  }
  texture.mapping = EquirectangularReflectionMapping;
  return texture;
}

export type Loaded<T> = { state: 'idle' | 'loading' | 'failed'; value: null } | { state: 'ready'; value: T };

/** Load something for a URL; null URL is idle, a failure is reported once and treated as absent. */
function useLoaded<T extends { dispose: () => void }>(url: string | null, load: (url: string) => Promise<T>): Loaded<T> {
  const [result, setResult] = useState<{ url: string; loaded: Loaded<T> } | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    let made: T | null = null;
    load(url).then(
      (value) => {
        if (alive) {
          made = value;
          setResult({ url, loaded: { state: 'ready', value } });
        } else {
          value.dispose();
        }
      },
      (error: unknown) => {
        console.warn(`Stadium asset unavailable, using the built-in version: ${url}`, error);
        if (alive) setResult({ url, loaded: { state: 'failed', value: null } });
      },
    );
    return () => {
      alive = false;
      made?.dispose();
    };
  }, [url, load]);
  if (!url) return { state: 'idle', value: null };
  return result && result.url === url ? result.loaded : { state: 'loading', value: null };
}

export function useEquirect(url: string | null): Loaded<Texture> {
  return useLoaded(url, loadEquirect);
}

function loadTiled(colorSpace: typeof SRGBColorSpace | typeof NoColorSpace) {
  return async (url: string): Promise<Texture> => {
    const texture = await new TextureLoader().loadAsync(url);
    texture.colorSpace = colorSpace;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  };
}

const loadColor = loadTiled(SRGBColorSpace);
const loadData = loadTiled(NoColorSpace);

export interface SurfaceMaps {
  /** True while the colour map of a present set is still on its way. */
  pending: boolean;
  map: Texture | null;
  normalMap: Texture | null;
  roughnessMap: Texture | null;
  aoMap: Texture | null;
}

/** The maps of a scanned surface; all null when the set is absent or its colour map fails. */
export function useSurfaceMaps(surface: SurfaceAsset | null): SurfaceMaps {
  const color = useLoaded(surface?.color ?? null, loadColor);
  const normal = useLoaded(surface?.normal ?? null, loadData);
  const rough = useLoaded(surface?.roughness ?? surface?.arm ?? null, loadData);
  const ao = useLoaded(surface?.ao ?? null, loadData);
  return useMemo(() => {
    const ok = color.state === 'ready';
    return {
      pending: color.state === 'loading',
      map: color.value,
      normalMap: ok ? normal.value : null,
      roughnessMap: ok ? rough.value : null,
      aoMap: ok ? ao.value : null,
    };
  }, [color, normal, rough, ao]);
}
