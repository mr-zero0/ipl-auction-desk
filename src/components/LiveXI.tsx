'use client';

import { motion } from 'framer-motion';
import { useMemo } from 'react';
import { overall } from '@/data/players';
import { formatMoney, MAX_OVERSEAS_XI } from '@/lib/rules';
import type { Franchise, Player } from '@/lib/types';
import PlayerPhoto from './media/PlayerPhoto';
import { initials, TeamChip } from './ui';

export interface XISlot {
  id: string;
  label: string;
  shortRole: string;
  /** Position on the overhead field graphic (percentages inside the pitch container). */
  x: number;
  y: number;
  player: Player | null;
}

const SLOT_COORDS: Array<{ id: string; label: string; shortRole: string; x: number; y: number }> = [
  // Openers
  { id: 'op1', label: 'Opener', shortRole: 'BAT', x: 35, y: 15 },
  { id: 'op2', label: 'Opener', shortRole: 'BAT', x: 65, y: 15 },
  // Middle order + WK
  { id: 'm3', label: 'No. 3', shortRole: 'BAT', x: 20, y: 37 },
  { id: 'm4', label: 'Keeper / #4', shortRole: 'WK', x: 50, y: 34 },
  { id: 'm5', label: 'No. 5', shortRole: 'BAT', x: 80, y: 37 },
  // All-rounders
  { id: 'ar1', label: 'All-Rounder', shortRole: 'AR', x: 32, y: 60 },
  { id: 'ar2', label: 'All-Rounder', shortRole: 'AR', x: 68, y: 60 },
  // Bowling attack
  { id: 'b1', label: 'Spinner', shortRole: 'SPIN', x: 18, y: 81 },
  { id: 'b2', label: 'Fast Bowler', shortRole: 'PACE', x: 39, y: 84 },
  { id: 'b3', label: 'Fast Bowler', shortRole: 'PACE', x: 61, y: 84 },
  { id: 'b4', label: 'Spinner / Pace', shortRole: 'BOWL', x: 82, y: 81 },
];

/** Dynamically maps a franchise's current auction squad into a legal live T20 Playing XI formation (max 4 OS). */
export function buildLiveXI(squad: Player[]): { slots: XISlot[]; starters: Player[]; bench: Player[]; overseas: number; bowlingOptions: number; avgRating: number } {
  const taken = new Set<string>();
  const picked: Array<Player | null> = Array(SLOT_COORDS.length).fill(null);
  let overseas = 0;

  const canTake = (p: Player) => !taken.has(p.id) && (!p.isOverseas || overseas < MAX_OVERSEAS_XI);
  const place = (slotIdx: number, p: Player | undefined) => {
    if (!p || picked[slotIdx] || !canTake(p)) return false;
    picked[slotIdx] = p;
    taken.add(p.id);
    if (p.isOverseas) overseas++;
    return true;
  };
  const byBat = (a: Player, b: Player) => b.bat - a.bat;
  const byBowl = (a: Player, b: Player) => b.bowl - a.bowl;
  const byOvr = (a: Player, b: Player) => overall(b) - overall(a);

  const pickFirst = (slotIdx: number, list: Player[]) => {
    for (const p of list) {
      if (place(slotIdx, p)) return;
    }
  };

  const wks = squad.filter((p) => p.role === 'WK').sort(byBat);
  const bats = squad.filter((p) => p.role === 'BAT').sort(byBat);
  const ars = squad.filter((p) => p.role === 'AR').sort(byOvr);
  const spinners = squad.filter((p) => p.role === 'BOWL' && p.bowlingType === 'SPIN').sort(byBowl);
  const pacers = squad.filter((p) => p.role === 'BOWL' && p.bowlingType === 'PACE').sort(byBowl);
  const allBowlers = squad.filter((p) => p.role === 'BOWL').sort(byBowl);

  // Fill signature specialist slots first so the live pitch always looks authentic as buys arrive.
  pickFirst(3, wks);
  pickFirst(0, [...bats, ...wks]);
  pickFirst(1, [...bats, ...wks]);
  pickFirst(2, [...bats, ...wks]);
  pickFirst(4, [...bats, ...wks]);
  pickFirst(5, ars);
  pickFirst(6, ars);
  pickFirst(7, [...spinners, ...ars.filter((p) => p.bowlingType === 'SPIN')]);
  pickFirst(8, pacers);
  pickFirst(9, pacers);
  pickFirst(10, [...allBowlers, ...ars]);

  // Fill any still-open slot with the best legal remaining squad player so the XI fills up smoothly.
  const remaining = squad.slice().sort(byOvr);
  for (let i = 0; i < picked.length; i++) {
    if (!picked[i]) pickFirst(i, remaining);
  }

  const starters = picked.filter((p): p is Player => p !== null);
  const bench = squad.filter((p) => !taken.has(p.id)).sort(byOvr);
  const bowlingOptions = starters.filter((p) => p.bowl >= 35).length;
  const avgRating = starters.length ? Math.round(starters.reduce((sum, p) => sum + overall(p), 0) / starters.length) : 0;

  return {
    slots: SLOT_COORDS.map((c, i) => ({ ...c, player: picked[i] })),
    starters,
    bench,
    overseas,
    bowlingOptions,
    avgRating,
  };
}

const shortLastName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] ?? name;
};

const roleDot = (p: Player) =>
  p.role === 'WK' ? 'WK' : p.role === 'AR' ? 'AR' : p.role === 'BOWL' ? (p.bowlingType === 'SPIN' ? 'SP' : 'PC') : 'BT';

function CricketFieldSurface({ compact }: { compact?: boolean }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        background:
          'radial-gradient(ellipse 92% 92% at 50% 50%, #1d6b44 0%, #134b31 54%, #0b2d1f 100%)',
      }}
    >
      {/* Subtle mowing bands */}
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.16) 0 10%, transparent 10% 20%)',
        }}
      />
      {/* Boundary oval, 30-yard circle, and center pitch */}
      <svg viewBox="0 0 200 150" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <ellipse cx="100" cy="75" rx="92" ry="68" fill="none" stroke="rgba(255,255,255,0.38)" strokeWidth={compact ? 1.4 : 1.1} />
        <ellipse cx="100" cy="75" rx="54" ry="40" fill="none" stroke="rgba(255,255,255,0.32)" strokeWidth="1" strokeDasharray="4 4" />
        <rect x="93" y="54" width="14" height="42" rx="2" fill="#d9be8c" fillOpacity="0.82" stroke="rgba(255,255,255,0.65)" strokeWidth="0.9" />
        <line x1="90" y1="60" x2="110" y2="60" stroke="rgba(255,255,255,0.78)" strokeWidth="0.9" />
        <line x1="90" y1="90" x2="110" y2="90" stroke="rgba(255,255,255,0.78)" strokeWidth="0.9" />
      </svg>
      {/* Liquid-glass top specular sheen */}
      <div
        className="absolute inset-x-0 top-0 h-1/3"
        style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.16), transparent)' }}
      />
    </div>
  );
}

interface LiveXIPitchProps {
  team: Franchise;
  compact?: boolean;
  onExpand?: () => void;
}

/** Live Playing XI pitch graphic (compact inside the right wing, full inside the Playing XI modal). */
export default function LiveXIPitch({ team, compact = false, onExpand }: LiveXIPitchProps) {
  const xi = useMemo(() => buildLiveXI(team.squad), [team.squad]);

  if (compact) {
    return (
      <button
        type="button"
        onClick={onExpand}
        title="Open full Playing XI graphic (X)"
        className="liquid-glass group relative block w-full overflow-hidden rounded-[18px] p-2 text-left transition hover:border-gold/55"
      >
        <div className="mb-1.5 flex items-center justify-between gap-1">
          <span className="display flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-gold">
            Live XI
            <span className="num rounded-full bg-white/12 px-1.5 py-px text-[9px] text-text">{xi.starters.length}/11</span>
          </span>
          <span className="num text-[10px] text-muted transition group-hover:text-gold">
            {xi.overseas}/{MAX_OVERSEAS_XI} OS · View ↗
          </span>
        </div>

        <div className="relative h-[168px] w-full overflow-hidden rounded-xl border border-white/20 shadow-inner">
          <CricketFieldSurface compact />
          {xi.slots.map((slot) => {
            const p = slot.player;
            return (
              <div
                key={slot.id}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
              >
                {p ? (
                  <motion.div
                    key={p.id}
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                    className="flex flex-col items-center"
                  >
                    <span
                      className="relative flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border-[1.5px] bg-[#0a1326] shadow-md"
                      style={{ borderColor: team.primaryColor }}
                    >
                      <PlayerPhoto
                        player={p}
                        className="h-full w-full object-cover object-top"
                        fallback={<span className="display text-[8px] font-bold text-text">{initials(p.name)}</span>}
                      />
                      {p.isOverseas && (
                        <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-gold ring-1 ring-ink" />
                      )}
                    </span>
                    <span className="mt-0.5 max-w-[46px] truncate rounded bg-black/72 px-1 py-px text-[8px] font-semibold leading-none text-white backdrop-blur-sm">
                      {shortLastName(p.name)}
                    </span>
                  </motion.div>
                ) : (
                  <div className="flex flex-col items-center opacity-70">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-white/55 bg-black/30 text-[7px] font-bold text-white/80">
                      {slot.shortRole.slice(0, 2)}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </button>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header stats row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <TeamChip id={team.id} size="md" decorative />
          <div>
            <h3 className="display text-2xl font-bold leading-none">{team.name}</h3>
            <p className="text-xs text-muted">Auto-selected best legal Playing XI as buys arrive</p>
          </div>
        </div>
        <div className="num flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className="liquid-pill px-2.5 py-1">XI <strong className="text-gold">{xi.starters.length}/11</strong></span>
          <span className="liquid-pill px-2.5 py-1">OS <strong className={xi.overseas >= MAX_OVERSEAS_XI ? 'text-warn' : 'text-text'}>{xi.overseas}/{MAX_OVERSEAS_XI}</strong></span>
          <span className="liquid-pill px-2.5 py-1">Bowl <strong className={xi.bowlingOptions >= 5 ? 'text-go' : 'text-warn'}>{xi.bowlingOptions}/5</strong></span>
          <span className="liquid-pill px-2.5 py-1">Avg <strong className="text-gold">{xi.avgRating || '–'}</strong></span>
        </div>
      </div>

      {/* Full emerald pitch graphic */}
      <div className="relative h-[320px] w-full overflow-hidden rounded-[22px] border border-white/25 shadow-[0_24px_60px_-20px_rgba(0,0,0,.95)] sm:h-[460px]">
        <CricketFieldSurface />
        {xi.slots.map((slot) => {
          const p = slot.player;
          return (
            <div
              key={slot.id}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
            >
              {p ? (
                <motion.div
                  key={p.id}
                  initial={{ scale: 0.55, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                  className="flex flex-col items-center"
                >
                  <div
                    className="relative h-9 w-9 overflow-hidden rounded-full border-2 bg-[#0b1326] shadow-[0_8px_22px_rgba(0,0,0,.65)] sm:h-14 sm:w-14"
                    style={{ borderColor: team.primaryColor }}
                  >
                    <PlayerPhoto
                      player={p}
                      priority
                      className="h-full w-full object-cover object-top"
                      fallback={<span className="display flex h-full w-full items-center justify-center text-xs font-bold sm:text-sm">{initials(p.name)}</span>}
                    />
                  </div>
                  <div className="mt-0.5 rounded-md border border-white/18 bg-[#060c19]/86 px-1 py-0.5 text-center shadow-lg backdrop-blur-md sm:mt-1 sm:rounded-lg sm:px-2">
                    <p className="display max-w-[58px] truncate text-[10px] font-bold leading-tight text-white sm:max-w-[116px] sm:text-sm">
                      {shortLastName(p.name)}
                    </p>
                    <p className="num flex items-center justify-center gap-0.5 text-[8px] font-semibold text-muted sm:gap-1 sm:text-[9px]">
                      <span className="text-gold">{roleDot(p)}</span>
                      {p.isOverseas && <span className="text-sky-300">OS</span>}
                      {p.soldPrice !== undefined && <span className="hidden sm:inline">{formatMoney(p.soldPrice)}</span>}
                    </p>
                  </div>
                </motion.div>
              ) : (
                <div className="flex flex-col items-center">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-dashed border-white/45 bg-black/28 backdrop-blur-sm sm:h-12 sm:w-12">
                    <span className="display text-[9px] font-bold uppercase tracking-wider text-white/80 sm:text-[10px]">{slot.shortRole}</span>
                  </div>
                  <span className="mt-0.5 rounded-md bg-black/55 px-1 py-px text-[8px] font-semibold uppercase tracking-wider text-white/75 sm:mt-1 sm:px-1.5 sm:py-0.5 sm:text-[9px]">
                    Open
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bench players */}
      {xi.bench.length > 0 && (
        <section>
          <h4 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Bench / Squad depth · {xi.bench.length}</h4>
          <ul className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2 sm:grid-cols-3">
            {xi.bench.map((p) => (
              <li key={p.id} className="liquid-pill flex items-center gap-2 px-2 py-1.5 text-xs">
                <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full border border-white/20 bg-panel">
                  <PlayerPhoto
                    player={p}
                    className="h-full w-full object-cover object-top"
                    fallback={<span className="display flex h-full w-full items-center justify-center text-[10px] font-bold">{initials(p.name)}</span>}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p.name}</span>
                  <span className="num text-[10px] text-muted">
                    {roleDot(p)}{p.isOverseas ? ' · OS' : ''}{p.soldPrice !== undefined ? ` · ${formatMoney(p.soldPrice)}` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
