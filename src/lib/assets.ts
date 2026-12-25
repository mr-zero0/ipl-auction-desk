import { useEffect, useState } from 'react';

/**
 * Runtime view of public/assets/manifest.json (built by scripts/assets/build-manifest.mjs).
 * Everything here is optional content: when the manifest or an item is missing the
 * caller falls back to its procedural version, so the app works with no assets at all.
 */
export interface AssetSource {
  name: string;
  url: string;
  author?: string;
  licence: string;
  licenceUrl?: string;
  attribution?: string;
}

export interface AssetItem {
  id: string;
  kind: string;
  /** Role -> path relative to /assets, for example { glb: "people/avatars/business-male-01.glb" }. */
  files: Record<string, string>;
  source: AssetSource;
  meta?: Record<string, unknown>;
}

export interface AssetManifest {
  version: number;
  classes: Record<string, AssetItem[]>;
}

const EMPTY: AssetManifest = { version: 0, classes: {} };

let pending: Promise<AssetManifest> | null = null;
let loaded: AssetManifest | null = null;

export function loadManifest(): Promise<AssetManifest> {
  if (!pending) {
    pending = fetch('/assets/manifest.json')
      .then((res) => (res.ok ? res.json() : EMPTY))
      .then((json: unknown) => {
        const ok = !!json && typeof json === 'object' && typeof (json as AssetManifest).classes === 'object';
        loaded = ok ? (json as AssetManifest) : EMPTY;
        return loaded;
      })
      .catch(() => {
        loaded = EMPTY;
        return EMPTY;
      });
  }
  return pending;
}

/** The manifest once it has loaded, or null while it is still on its way. */
export function useManifest(): AssetManifest | null {
  const [manifest, setManifest] = useState<AssetManifest | null>(loaded);
  useEffect(() => {
    let alive = true;
    loadManifest().then((m) => {
      if (alive) setManifest(m);
    });
    return () => {
      alive = false;
    };
  }, []);
  return manifest;
}

export const assetUrl = (rel: string): string => `/assets/${rel}`;

const manifestIndex = new WeakMap<AssetManifest, Map<string, Map<string, AssetItem>>>();
const prefetched = new Set<string>();

function getClassMap(manifest: AssetManifest, cls: string): Map<string, AssetItem> {
  let byClass = manifestIndex.get(manifest);
  if (!byClass) {
    byClass = new Map();
    manifestIndex.set(manifest, byClass);
  }
  let map = byClass.get(cls);
  if (!map) {
    map = new Map();
    for (const item of manifest.classes[cls] ?? []) map.set(item.id, item);
    byClass.set(cls, map);
  }
  return map;
}

export function listAssets(manifest: AssetManifest | null, cls: string, kind?: string): AssetItem[] {
  const items = manifest?.classes[cls] ?? [];
  return kind ? items.filter((item) => item.kind === kind) : items;
}

export function findAsset(manifest: AssetManifest | null, cls: string, id: string): AssetItem | undefined {
  if (!manifest) return undefined;
  return getClassMap(manifest, cls).get(id);
}

/** URL of one file of an asset, or null when the asset or that role is absent. */
export function assetFile(manifest: AssetManifest | null, cls: string, id: string, role: string): string | null {
  const rel = findAsset(manifest, cls, id)?.files[role];
  return rel ? assetUrl(rel) : null;
}

/** Warm the browser cache for an upcoming image asset (portrait, venue or logo). */
export function prefetchImage(url: string | null | undefined): void {
  if (!url || typeof window === 'undefined' || prefetched.has(url)) return;
  prefetched.add(url);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
}
