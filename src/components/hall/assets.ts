import { useLoader } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import {
  EquirectangularReflectionMapping, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, TextureLoader,
  type DataTexture, type Texture,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { assetUrl, findAsset, listAssets, type AssetItem, type AssetManifest } from '@/lib/assets';
import type { RigInfo } from './rig';
import type { Quality } from './types';

/**
 * What the photographic hall can draw on, resolved from the asset manifest. Every field is
 * optional: an element whose asset is missing is drawn procedurally.
 */
export interface EnvAsset {
  /** HDR panorama used for image-based lighting. */
  light: string | null;
  /** Equirectangular photograph shown as the far field (full and reduced resolution). */
  backdrop: string | null;
  backdropLow: string | null;
  /** Ground projection: the height of the camera that took the photograph and the radius of the dome. */
  groundHeight: number;
  groundRadius: number;
  exposure: number;
  /** Rotation about Y that lines the photograph up with the stage. */
  yaw: number;
  /** Unit vector pointing from the scene towards the strongest light in the photograph. */
  lightDirection: [number, number, number] | null;
}

export interface PbrSet {
  color: string | null;
  normal: string | null;
  roughness: string | null;
  /** Real-world size of one tile of the texture. */
  tileMeters: number;
}

export interface PropAsset {
  url: string;
  /** Bounding size in metres as recorded by the pipeline. */
  size: [number, number, number] | null;
  meta: Record<string, unknown>;
}

export interface AvatarAsset {
  id: string;
  url: string;
  meta: Record<string, unknown>;
}

export interface ClipRef {
  /** URL of the GLB that holds the clip. */
  url: string;
  /** Name of the clip inside that GLB. */
  name: string;
  tags: string[];
}

export interface HallAssets {
  env: EnvAsset | null;
  textures: Record<string, PbrSet>;
  props: Record<string, PropAsset>;
  avatars: AvatarAsset[];
  clips: ClipRef[];
  rigUrl: string | null;
}

const num = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

function vec3(value: unknown): [number, number, number] | null {
  if (Array.isArray(value) && value.length >= 3 && value.every((v) => typeof v === 'number')) return [value[0], value[1], value[2]];
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.y === 'number' && typeof o.z === 'number') return [o.x, o.y, o.z];
  }
  return null;
}

const file = (item: AssetItem | undefined, ...roles: string[]): string | null => {
  for (const role of roles) {
    const rel = item?.files[role];
    if (rel) return assetUrl(rel);
  }
  return null;
};

function clipsOf(item: AssetItem): ClipRef[] {
  const url = file(item, 'glb', 'model', 'file');
  const list = item.meta?.clips;
  if (!url || !Array.isArray(list)) return [];
  const out: ClipRef[] = [];
  for (const entry of list) {
    if (typeof entry === 'string') out.push({ url, name: entry, tags: [entry] });
    else if (entry && typeof entry === 'object') {
      const o = entry as Record<string, unknown>;
      const name = typeof o.name === 'string' ? o.name : typeof o.clip === 'string' ? o.clip : null;
      if (!name) continue;
      const tags = Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string') : typeof o.tag === 'string' ? [o.tag] : [];
      out.push({ url, name, tags });
    }
  }
  return out;
}

export function resolveHallAssets(manifest: AssetManifest | null): HallAssets {
  const envItem = findAsset(manifest, 'env', 'hall');
  const ground = (envItem?.meta?.ground ?? {}) as Record<string, unknown>;
  const env: EnvAsset | null = envItem
    ? {
        light: file(envItem, 'light', 'hdr'),
        backdrop: file(envItem, 'backdrop'),
        backdropLow: file(envItem, 'backdropLow', 'backdrop'),
        groundHeight: num(ground.height, 1.6),
        groundRadius: num(ground.radius, 30),
        exposure: num(envItem.meta?.exposure, 1),
        yaw: num(envItem.meta?.suggestedYaw, 0),
        lightDirection: vec3(envItem.meta?.dominantLightDirection),
      }
    : null;

  const textures: Record<string, PbrSet> = {};
  for (const item of listAssets(manifest, 'textures')) {
    textures[item.id] = {
      color: file(item, 'color', 'colour', 'albedo', 'basecolor'),
      normal: file(item, 'normal'),
      roughness: file(item, 'roughness', 'rough'),
      tileMeters: num(item.meta?.tileMeters, 1),
    };
  }

  const props: Record<string, PropAsset> = {};
  for (const item of listAssets(manifest, 'props')) {
    const url = file(item, 'glb', 'model');
    if (url) props[item.id] = { url, size: vec3(item.meta?.size), meta: item.meta ?? {} };
  }

  const avatars: AvatarAsset[] = [];
  const clips: ClipRef[] = [];
  let rigUrl: string | null = null;
  for (const item of listAssets(manifest, 'people')) {
    if (item.kind === 'avatar') {
      const url = file(item, 'glb', 'model');
      if (url) avatars.push({ id: item.id, url, meta: item.meta ?? {} });
    } else if (item.kind === 'animation') {
      clips.push(...clipsOf(item));
    } else if (item.kind === 'rig') {
      rigUrl = file(item, 'json', 'rig', 'file');
    }
  }
  return { env: env && (env.light || env.backdrop) ? env : null, textures, props, avatars, clips, rigUrl };
}

/** True when enough has arrived for the photographic hall to be worth showing. */
export function hasPhotoCore(assets: HallAssets): boolean {
  return !!assets.env || (assets.avatars.length > 0 && assets.clips.length > 0);
}

/** Loads rig.json. undefined while it is on its way, null when there is none (or it is unreadable). */
export function useRig(url: string | null | undefined): RigInfo | null | undefined {
  const [state, setState] = useState<{ url: string; rig: RigInfo | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => {
        if (alive) setState({ url, rig: json && typeof json === 'object' ? (json as RigInfo) : null });
      })
      .catch(() => {
        if (alive) setState({ url, rig: null });
      });
    return () => {
      alive = false;
    };
  }, [url]);
  if (url === undefined) return undefined;
  if (url === null) return null;
  return state && state.url === url ? state.rig : undefined;
}

const extendGltf = (loader: GLTFLoader) => {
  loader.setMeshoptDecoder(MeshoptDecoder);
};

/** A GLB from the asset folder (meshopt-compressed geometry and WebP textures are handled). Suspends. */
export function useGLB(url: string): GLTF {
  return useLoader(GLTFLoader, url, extendGltf);
}

/**
 * Several GLBs at once. The list is one cache entry: preload with the same list (preloadGLBs),
 * or the files are fetched and decoded twice.
 */
export function useGLBs(urls: string[]): GLTF[] {
  return useLoader(GLTFLoader, urls, extendGltf);
}

export function preloadGLBs(urls: string[]): void {
  if (urls.length > 0) useLoader.preload(GLTFLoader, urls, extendGltf);
}

/** An image texture. Suspends. */
export function useImageTexture(url: string): Texture {
  return useLoader(TextureLoader, url);
}

const isExr = (url: string) => /\.exr($|\?)/i.test(url);

/** The HDR panorama for image-based lighting. Suspends. */
export function useHdr(url: string): DataTexture {
  const texture = useLoader(isExr(url) ? EXRLoader : HDRLoader, url) as unknown as DataTexture;
  texture.mapping = EquirectangularReflectionMapping;
  return texture;
}

/** Load distinct formal avatars for the tier (capped tighter on mobile to stay well within WebGL VRAM budgets). */
export function pickAvatars(assets: HallAssets, tier: Quality, mobile = false): AvatarAsset[] {
  const limit = mobile ? 6 : tier === 'high' ? 17 : 12;
  const all = assets.avatars;
  if (all.length <= limit) return all;
  return Array.from({ length: limit }, (_, i) => all[Math.floor((i * all.length) / limit)]);
}

const SEATED_TAGS = ['sit-idle', 'sit-look', 'sit-think', 'sit-talk', 'sit-fidget'];

export const isSeatedClip = (clip: ClipRef): boolean => clip.tags.some((t) => t.startsWith('sit')) || (clip.tags.length === 0 && /sit/i.test(clip.name));
export const isStandClip = (clip: ClipRef): boolean => clip.tags.some((t) => t.startsWith('stand'));
export const isClapClip = (clip: ClipRef): boolean => clip.tags.some((t) => t.startsWith('clap'));
export const isCheerClip = (clip: ClipRef): boolean => clip.tags.some((t) => t.startsWith('cheer'));

/** The clips a tier plays: a varied handful of seated ones, the auctioneer's, and the applause. */
export function pickClips(assets: HallAssets, tier: Quality, mobile = false): ClipRef[] {
  const seatedLimit = mobile ? 3 : tier === 'high' ? 8 : 5;
  const seatedAll = assets.clips.filter(isSeatedClip);
  const seated: ClipRef[] = [];
  // One of each kind first, then more of each, so that a short list is still a varied one.
  for (let round = 0; seated.length < Math.min(seatedLimit, seatedAll.length) && round < seatedAll.length; round += 1) {
    for (const tag of SEATED_TAGS) {
      const next = seatedAll.filter((c) => c.tags.includes(tag) && !seated.includes(c))[0];
      if (next && seated.length < seatedLimit) seated.push(next);
    }
    const untagged = seatedAll.filter((c) => !SEATED_TAGS.some((tag) => c.tags.includes(tag)) && !seated.includes(c))[0];
    if (untagged && seated.length < seatedLimit) seated.push(untagged);
  }
  const stand = assets.clips.filter(isStandClip);
  const talk = stand.filter((c) => c.tags.includes('stand-talk'));
  const standing = (talk.length > 0 ? talk : stand).slice(0, 1);
  const clap = assets.clips.filter(isClapClip).slice(0, tier === 'high' ? 2 : 1);
  const cheer = assets.clips.filter(isCheerClip).slice(0, 1);
  return [...seated, ...standing, ...clap, ...cheer];
}

export const avatarUrls = (assets: HallAssets, tier: Quality, mobile = false): string[] => pickAvatars(assets, tier, mobile).map((a) => a.url);
export const clipUrls = (assets: HallAssets, tier: Quality, mobile = false): string[] => [...new Set(pickClips(assets, tier, mobile).map((c) => c.url))];

/** The scanned surfaces and the models the set is built from (anything else in the manifest is not downloaded). */
export const USED_TEXTURES = ['carpet', 'stage-floor', 'curtain', 'wood', 'tablecloth', 'fabric-chair'];
export const USED_PROPS = ['chair', 'laptop', 'water-bottle', 'microphone', 'lectern', 'tv-camera', 'trophy'];

/** Start every download of the photographic hall at once, so that the scene does not load in a waterfall. */
export function preloadHall(assets: HallAssets, backdropUrl: string | null, tier: Quality, mobile = false): void {
  try {
    // Skip the 6.3 MB HDR panorama on mobile; Backdrop falls back to lightweight procedural softbox IBL.
    if (!mobile && assets.env?.light) useLoader.preload(isExr(assets.env.light) ? EXRLoader : HDRLoader, assets.env.light);
    if (backdropUrl) useLoader.preload(TextureLoader, backdropUrl);
    for (const id of USED_TEXTURES) {
      const set = assets.textures[id];
      if (!set) continue;
      for (const url of [set.color, set.normal, set.roughness]) if (url) useLoader.preload(TextureLoader, url);
    }
    for (const id of USED_PROPS) {
      const prop = assets.props[id];
      if (prop) useLoader.preload(GLTFLoader, prop.url, extendGltf);
    }
    preloadGLBs(avatarUrls(assets, tier, mobile));
    preloadGLBs(clipUrls(assets, tier, mobile));
  } catch {
    // Preloading is an optimisation; the scene reports real load failures itself.
  }
}

export interface PbrMaps {
  map: Texture | null;
  normalMap: Texture | null;
  roughnessMap: Texture | null;
}

/**
 * Give a scanned texture set its real-world scale on a surface of `width` x `height` metres.
 * Returns clones (the image is shared, so nothing is uploaded twice).
 */
export function tileMaps(maps: PbrMaps, tileMeters: number, width: number, height: number, anisotropy: number): PbrMaps {
  const fit = (texture: Texture | null, srgb: boolean): Texture | null => {
    if (!texture) return null;
    const t = texture.clone();
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.repeat.set(width / tileMeters, height / tileMeters);
    t.anisotropy = anisotropy;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: fit(maps.map, true), normalMap: fit(maps.normalMap, false), roughnessMap: fit(maps.roughnessMap, false) };
}
