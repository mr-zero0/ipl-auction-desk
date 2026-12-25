'use client';

import { useState } from 'react';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { assetFile, useManifest } from '@/lib/assets';
import { crestDataUrl } from '@/lib/crest';

/**
 * URL of a team's badge: the owner's licensed artwork when it has been dropped in
 * (manifest class "logos"), otherwise the original crest drawn from the team colours.
 */
export function useTeamBadge(teamId: string): string {
  const manifest = useManifest();
  const team = FRANCHISE_BY_ID[teamId];
  return assetFile(manifest, 'logos', teamId, 'img') ?? (team ? crestDataUrl(team) : '');
}

interface TeamCrestProps {
  teamId: string;
  /** Size comes from the caller, for example "h-10 w-10". */
  className?: string;
  /** Set where the team's name is written next to the crest, so screen readers do not hear it twice. */
  decorative?: boolean;
}

export default function TeamCrest({ teamId, className = 'h-10 w-10', decorative = false }: TeamCrestProps) {
  const team = FRANCHISE_BY_ID[teamId];
  const src = useTeamBadge(teamId);
  const [failed, setFailed] = useState<string | null>(null);
  if (!team) return null;
  const shown = failed === src ? crestDataUrl(team) : src;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- inline SVG data URL or a small local file
    <img src={shown} alt={decorative ? '' : `${team.name} crest`} draggable={false} onError={() => setFailed(src)} className={`inline-block shrink-0 object-contain ${className}`} />
  );
}
