'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { assetUrl, findAsset, useManifest, type AssetManifest } from '@/lib/assets';
import { playerKey } from '@/lib/slug';
import { safeHttpUrl } from './safe-url';

interface PhotoSubject {
  name: string;
  key?: string;
}

export interface PhotoInfo {
  /** URL of the photograph, or null when no freely licensed photograph is available. */
  src: string | null;
  /** Attribution line the licence asks for, for example "Jane Doe, CC BY-SA 4.0, via Wikimedia Commons". */
  credit: string | null;
  /** Page describing the photograph and its licence. */
  creditUrl: string | null;
}

const NONE: PhotoInfo = { src: null, credit: null, creditUrl: null };

function lookup(manifest: AssetManifest | null, id: string): PhotoInfo {
  const item = findAsset(manifest, 'photos', id);
  const rel = item?.files.img;
  if (!item || !rel) return NONE;
  return {
    src: assetUrl(rel),
    credit: item.source.attribution ?? [item.source.author, item.source.licence].filter(Boolean).join(', '),
    // The manifest is built from downloaded data: only a real web address may become a link.
    creditUrl: safeHttpUrl(item.source.url),
  };
}

/** Real photograph of a player, when one exists in the asset manifest. */
export function usePlayerPhoto(player: PhotoSubject | null | undefined): PhotoInfo {
  const manifest = useManifest();
  return player ? lookup(manifest, `player/${playerKey(player)}`) : NONE;
}

/** Real photograph of a home ground, keyed by the venue slug. */
export function useVenuePhoto(venueSlug: string | null | undefined): PhotoInfo {
  const manifest = useManifest();
  return venueSlug ? lookup(manifest, `venue/${venueSlug}`) : NONE;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

interface PlayerPhotoProps {
  player: PhotoSubject;
  /** Sizing and shape come from the caller, for example "h-24 w-20 rounded-xl" or "hex h-28 w-28". */
  className?: string;
  /** Load at once: for the player on the block. Lists should leave this off. */
  priority?: boolean;
  /** Shown in place of the neutral silhouette when there is no photograph, for a caller that draws its own. */
  fallback?: ReactNode;
}

/**
 * Portrait of a player: the real photograph when the manifest has one, otherwise a
 * neutral silhouette with initials. The frame is the caller's; the image fills it.
 */
export default function PlayerPhoto({ player, className = '', priority = false, fallback }: PlayerPhotoProps) {
  const { src } = usePlayerPhoto(player);
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const show = src && failed !== src;
  const arrived = show && loaded === src;

  const markReady = useCallback((el: HTMLImageElement | null) => {
    if (!el || !src) return;
    if (el.complete && el.naturalWidth > 0) {
      if (typeof el.decode === 'function') {
        el.decode().then(() => setLoaded(src), () => setLoaded(src));
      } else {
        setLoaded(src);
      }
    }
  }, [src]);

  return (
    <span className={`relative inline-block shrink-0 overflow-hidden bg-[#141a26] ${className}`} role="img" aria-label={show ? `Photograph of ${player.name}` : `${player.name} (no photograph available)`}>
      {/* Keep silhouette underneath until the decoded photo fades in, eliminating blank flashes. */}
      <span className={`absolute inset-0 transition-opacity duration-200 motion-reduce:transition-none ${arrived ? 'opacity-0' : 'opacity-100'}`} aria-hidden="true">
        {fallback !== undefined ? fallback : (
          <svg viewBox="0 0 80 100" className="h-full w-full" preserveAspectRatio="xMidYMax slice" style={{ background: 'linear-gradient(#26303f, #10151f)' }}>
            <circle cx="40" cy="38" r="17" fill="#3b4759" />
            <path d="M8 100c2-24 15-36 32-36s30 12 32 36z" fill="#3b4759" />
            <text x="40" y="45" textAnchor="middle" fontSize="15" fontWeight="700" fill="#aeb9c9" fontFamily="inherit">
              {initialsOf(player.name)}
            </text>
          </svg>
        )}
      </span>
      {show && (
        // eslint-disable-next-line @next/next/no-img-element -- local, pre-sized WebP; the image optimiser adds nothing
        <img
          ref={markReady}
          src={src}
          alt=""
          width={480}
          height={600}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          draggable={false}
          onLoad={(e) => markReady(e.currentTarget)}
          onError={() => setFailed(src)}
          className={`relative h-full w-full object-cover object-top transition-opacity duration-250 motion-reduce:transition-none ${arrived ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </span>
  );
}

interface VenuePhotoProps {
  venueSlug: string;
  name: string;
  className?: string;
}

/** Photograph of a ground as a cover image; a quiet gradient when none is available. */
export function VenuePhoto({ venueSlug, name, className = '' }: VenuePhotoProps) {
  const { src } = useVenuePhoto(venueSlug);
  const [failed, setFailed] = useState<string | null>(null);
  const show = src && failed !== src;
  return (
    <span className={`relative block overflow-hidden bg-gradient-to-br from-[#16302a] to-[#0c1320] ${className}`} role="img" aria-label={show ? `Photograph of ${name}` : name}>
      {show ? (
        // eslint-disable-next-line @next/next/no-img-element -- local, pre-sized WebP
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} className="h-full w-full object-cover" />
      ) : null}
    </span>
  );
}
