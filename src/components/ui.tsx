'use client';

import { formatMoney } from '@/lib/rules';
import type { Player } from '@/lib/types';
import PlayerPhoto from './media/PlayerPhoto';
import TeamCrest from './media/TeamCrest';

/** Dark or light text, whichever reads better on the given franchise colour. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const luminance = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return luminance > 0.6 ? '#0b1020' : '#ffffff';
}

interface TeamChipProps {
  id: string;
  size?: 'sm' | 'md' | 'lg';
  /** Set where the team's name or code is written beside the chip, so it is not read out twice. */
  decorative?: boolean;
}

/** A franchise's crest at one of the three sizes the screens use. */
export function TeamChip({ id, size = 'md', decorative = false }: TeamChipProps) {
  const dims = size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  return <TeamCrest teamId={id} decorative={decorative} className={`${dims} drop-shadow-[0_2px_3px_rgba(0,0,0,.6)]`} />;
}

export const ROLE_LABEL: Record<Player['role'], string> = { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-Rounder', WK: 'Wicketkeeper' };

export const ROLE_ORDER: Player['role'][] = ['WK', 'BAT', 'AR', 'BOWL'];

export function roleText(p: Player): string {
  if (p.role === 'BOWL') return p.bowlingType === 'SPIN' ? 'Spinner' : 'Fast Bowler';
  if (p.role === 'AR') return p.bowlingType === 'SPIN' ? 'Spin All-Rounder' : 'Pace All-Rounder';
  return ROLE_LABEL[p.role];
}

export function initials(name: string): string {
  const parts = name.split(' ');
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Marks an overseas player: only eight may be signed and four may play, so it matters at a glance. */
export function OverseasMark() {
  return (
    <>
      <span aria-hidden className="ml-1 text-xs text-gold" title="Overseas player">✈</span>
      <span className="sr-only"> (overseas)</span>
    </>
  );
}

export function SquadList({ squad }: { squad: Player[] }) {
  if (squad.length === 0) return <p className="py-3 text-sm text-muted">No players signed yet. Raise the paddle to make a first signing.</p>;
  return (
    <ul className="space-y-1">
      {ROLE_ORDER.flatMap((role) => squad.filter((p) => p.role === role)).map((p) => (
        <li key={p.id} className="flex items-center gap-2 rounded-md bg-white/5 py-1 pl-1 pr-2 text-sm">
          <span aria-hidden className="flex shrink-0">
            <PlayerPhoto player={p} className="h-8 w-8 rounded-full" />
          </span>
          <span className="num w-10 shrink-0 rounded bg-white/10 py-0.5 text-center text-[11px] font-semibold text-muted" title={roleText(p)}>{p.role}</span>
          <span className="min-w-0 flex-1 truncate">
            {p.name}
            {p.isOverseas && <OverseasMark />}
          </span>
          <span className="num shrink-0 text-sm font-semibold">{formatMoney(p.soldPrice ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}
