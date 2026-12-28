'use client';

import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import dynamic from 'next/dynamic';
import { Component, memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { audio, isBigJump } from '@/lib/audio';
import {
  BID_CLOCK_SECONDS, currentPlayer, lotCategories, userBidBlock, wheelCategories, type AuctionState,
} from '@/lib/engine';
import {
  BLOCK_MESSAGE, currentReserve, formatCr, formatMoney, MAX_OVERSEAS, MAX_SQUAD, nextBidAmount, ROLE_MIN,
  roleCounts, STARTING_PURSE,
} from '@/lib/rules';
import { playerKey } from '@/lib/slug';
import type { Franchise, Player } from '@/lib/types';
import { useGame } from '@/store/game';
import CategoryWheel from './CategoryWheel';
import { indexTablesByTeam, tablesForSeed } from './hall/layout';
import type { HallBoard } from './Hall3D';
import LiveXIPitch from './LiveXI';
import PlayerPhoto, { usePlayerPhoto } from './media/PlayerPhoto';
import { iplSides, playerBio, statCells } from './media/player-facts';
import { ClickSpark, DecryptedText, ShinyText, StarBorder } from './motion/ReactBits';
import { initials, roleText, SquadList, TeamChip, textOn } from './ui';

const Hall3D = dynamic(() => import('./Hall3D'), {
  ssr: false,
  loading: () => <StageNote>Opening the auction hall…</StageNote>,
});
const Credits = dynamic(() => import('./Credits'), { ssr: false });

const TICK_MS = 100;
const SPEEDS = [1, 2, 4];
const PADDLE_SPRING = { type: 'spring' as const, stiffness: 400, damping: 25 };
const HEADLINE_PRICE = 1000;
const MAX_STAT_CELLS = 8;
const MOBILE_STAT_CELLS = 5;
const MAX_SIDES_SHOWN = 5;

function useAuctionClock(paused: boolean) {
  const tick = useGame((s) => s.tick);
  useEffect(() => {
    if (paused) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      tick(Math.min(0.25, (now - last) / 1000));
      last = now;
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [tick, paused]);
}

function useAuctionSound(fxSeq: number, fxKind: AuctionState['fx']['kind'], done: boolean) {
  const muted = useGame((s) => s.muted);
  const voice = useGame((s) => s.voice);
  const heartbeatStep = useGame((s) => {
    const a = s.auction;
    return a && a.stage === 'bidding' && a.clock < 3 && a.holderId ? Math.ceil(a.clock * 2) : -1;
  });

  useEffect(() => {
    audio.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    audio.startAmbient();
    const wake = () => {
      audio.unlock();
      audio.startAmbient();
    };
    window.addEventListener('pointerdown', wake, { once: true });
    window.addEventListener('keydown', wake, { once: true });
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      audio.stopAmbient();
    };
  }, []);

  useEffect(() => {
    const state = useGame.getState().auction;
    if (!state) return;
    if (fxKind === 'bid') {
      const latest = state.bids[state.bids.length - 1];
      const before = state.bids[state.bids.length - 2]?.amount ?? currentPlayer(state)?.basePrice ?? null;
      if (latest && isBigJump(before, latest.amount)) audio.gasp();
      if (state.holderId === state.userId) {
        audio.userBid();
        audio.haptic(50);
      } else {
        const tblMap = indexTablesByTeam(tablesForSeed(state.seed));
        const tbl = state.holderId ? tblMap[state.holderId] : undefined;
        audio.bid(tbl ? audio.panFor(tbl.x, tbl.z) : 0);
      }
    } else if (fxKind === 'sold') {
      audio.gavel();
      audio.applause((state.currentBid ?? 0) >= HEADLINE_PRICE);
      audio.haptic([100, 60, 100]);
    } else if (fxKind === 'unsold') {
      audio.unsold();
    } else if (fxKind === 'once' || fxKind === 'twice') {
      audio.warn(fxKind === 'twice');
    }
    if (voice && fxKind !== 'bid') audio.speak(state.callout);
  }, [fxSeq, fxKind, voice]);

  useEffect(() => {
    if (done) audio.applause(true);
  }, [done]);

  useEffect(() => {
    if (heartbeatStep >= 0) audio.heartbeat();
  }, [heartbeatStep]);
}

/** Desktop keyboard controls: Space bid, P pass, S skip, N next lot, M mute, 1/2/4 speed, H wings, L/T/B/Q drawers. */
function useAuctionShortcuts(paused: boolean, onDrawer?: (d: DrawerKind) => void, onToggleWings?: () => void) {
  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const store = useGame.getState();
      const a = store.auction;
      if (!a || a.done) return;
      const key = e.key.toLowerCase();
      if (e.code === 'Space' && a.stage === 'bidding') {
        e.preventDefault();
        if (userBidBlock(a, 1) === null) store.bid(1);
      } else if (key === 'p' && a.stage === 'bidding' && !a.userPassed && a.holderId !== a.userId) {
        store.pass();
      } else if (key === 's' && (a.stage === 'intro' || a.stage === 'bidding')) {
        store.skipLot();
      } else if (key === 'n' && (a.stage === 'sold' || a.stage === 'unsold')) {
        store.nextLot();
      } else if (key === 'm') {
        store.toggleMuted();
      } else if (key === '1' || key === '2' || key === '4') {
        store.setSpeed(Number(key));
      } else if (onToggleWings && key === 'h') {
        onToggleWings();
      } else if (onDrawer && key === 'l') {
        onDrawer('lots');
      } else if (onDrawer && key === 't') {
        onDrawer('teams');
      } else if (onDrawer && key === 'b') {
        onDrawer('bids');
      } else if (onDrawer && key === 'q') {
        onDrawer('squad');
      } else if (onDrawer && key === 'x') {
        onDrawer('xi');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paused, onDrawer, onToggleWings]);
}

type DrawerKind = 'lots' | 'teams' | 'bids' | 'squad' | 'xi' | null;

function StageNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(80%_60%_at_50%_30%,#16213a,#060a13)] px-8 text-center text-sm text-muted">
      {children}
    </p>
  );
}

class HallBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('The 3D hall stopped; the auction carries on without it', error);
  }
  render() {
    if (this.state.failed) return <StageNote>The 3D hall could not be shown on this device. The auction carries on, and every control still works.</StageNote>;
    return this.props.children;
  }
}

/** Subscribes solely to the urgent glow tier so clock ticks never re-render the rest of the screen. */
function UrgentEdgeGlow() {
  const level = useGame((s) => {
    const a = s.auction;
    if (!a || a.stage !== 'bidding') return 0;
    if (a.clock <= 2.5) return 2;
    if (a.clock <= 5) return 1;
    return 0;
  });
  const glow = level === 2 ? 'inset 0 0 60px 6px rgba(248,113,113,.55)' : level === 1 ? 'inset 0 0 50px 2px rgba(251,191,36,.35)' : 'none';
  return <div className="edge-glow" style={{ boxShadow: glow }} aria-hidden />;
}

const HallStage = memo(function HallStage({
  holderId, userId, strikeSeq, board, done, allocatedCount, layoutSeed,
}: {
  holderId: string | null;
  userId: string;
  strikeSeq: number;
  board: HallBoard;
  done: boolean;
  allocatedCount: number;
  layoutSeed: number;
}) {
  const urgent = useGame((s) => {
    const a = s.auction;
    return !!a && a.stage === 'bidding' && a.clock <= 2.5;
  });
  return (
    <div className="stage fixed inset-0 z-0 overflow-hidden">
      <div className="absolute inset-0">
        <HallBoundary>
          <Hall3D holderId={holderId} userId={userId} strikeSeq={strikeSeq} urgent={urgent} board={board} layoutSeed={layoutSeed} fpp />
        </HallBoundary>
      </div>
      {done && (
        <div className="pointer-events-auto relative z-20 h-full w-full">
          <ClosedCard sold={strikeSeq} allocated={allocatedCount} />
        </div>
      )}
    </div>
  );
});

const PurseMeter = memo(function PurseMeter({ team, compact = false }: { team: Franchise; compact?: boolean }) {
  const spent = STARTING_PURSE - team.purseRemaining;
  const reserve = currentReserve(team.squad.length);
  const spendable = team.purseRemaining - reserve;
  const tight = reserve > 0 && spendable < 200;
  const average = team.squad.length ? spent / team.squad.length : 0;
  return (
    <section className={`glass rounded-2xl ${compact ? 'p-2.5' : 'p-3'}`} aria-label="Your purse">
      <div className="flex items-center gap-2.5">
        <TeamChip id={team.id} size={compact ? 'md' : undefined} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className={`num font-bold leading-none ${compact ? 'text-xl' : 'text-2xl'}`}>₹{formatCr(team.purseRemaining)} Cr</span>
            <span className="text-[11px] text-muted">of ₹120 Cr left</span>
          </div>
          <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`Spent ${formatMoney(spent)}, reserve ${formatMoney(reserve)}`}>
            <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${(spent / STARTING_PURSE) * 100}%`, background: team.primaryColor }} />
            <div className={`absolute inset-y-0 right-0 bg-warn/60 ${tight ? 'strobe' : ''}`} style={{ width: `${Math.max(reserve > 0 ? 1.5 : 0, (reserve / STARTING_PURSE) * 100)}%` }} />
          </div>
        </div>
      </div>
      <dl className={`${compact ? 'mt-1.5' : 'mt-2'} grid grid-cols-4 gap-1 text-center`}>
        {[
          ['Spent', `₹${formatCr(spent)}`],
          ['Avg / buy', `₹${formatCr(average)}`],
          ['Squad', `${team.squad.length}/${MAX_SQUAD}`],
          ['Reserve', reserve ? formatMoney(reserve) : 'Clear'],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-[9px] uppercase tracking-wider text-muted">{label}</dt>
            <dd className={`num text-xs font-semibold sm:text-sm ${label === 'Reserve' && tight ? 'text-warn' : ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
});

const SquadMatrix = memo(function SquadMatrix({ team, wrap = false }: { team: Franchise; wrap?: boolean }) {
  const c = roleCounts(team.squad);
  const cells: Array<[string, number, number, boolean]> = [
    ['WK', c.WK, ROLE_MIN.WK, false],
    ['BAT', c.BAT, ROLE_MIN.BAT, false],
    ['AR', c.AR, ROLE_MIN.AR, false],
    ['BOWL', c.BOWL, ROLE_MIN.BOWL, false],
    ['SPIN', c.SPIN, ROLE_MIN.SPIN, false],
    ['PACE', c.PACE, ROLE_MIN.PACE, false],
    ['OS', team.overseasCount, MAX_OVERSEAS, true],
  ];
  return (
    <ul className={`flex gap-1 py-0.5 ${wrap ? 'flex-wrap' : 'mask-fade-r overflow-x-auto pr-4'}`} aria-label="Squad composition">
      {cells.map(([label, have, target, isCap]) => {
        const done = have >= target;
        const started = have > 0;
        return (
          <li
            key={label}
            className="num flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors"
            style={{
              borderColor: done ? '#e8b84b' : started ? team.primaryColor : 'rgba(255,255,255,.2)',
              background: started ? `${team.primaryColor}${done ? '55' : '33'}` : 'transparent',
              boxShadow: done ? '0 0 10px -2px #e8b84b' : undefined,
            }}
            title={isCap ? `Overseas: maximum ${target}` : `${label}: minimum ${target}`}
          >
            <span className="text-muted">{label}</span>
            <span>{have}/{target}</span>
            {done && <span aria-hidden className="text-gold">{isCap ? '■' : '✓'}</span>}
          </li>
        );
      })}
    </ul>
  );
});

/** Only this dial subscribes to the 100ms countdown clock. */
function Gauge({ player, compact = false }: { player: Player; compact?: boolean }) {
  const clock = useGame((s) => s.auction?.clock ?? 0);
  const stage = useGame((s) => s.auction?.stage ?? 'intro');
  const currentBid = useGame((s) => s.auction?.currentBid ?? null);
  const holderId = useGame((s) => s.auction?.holderId ?? null);
  const latestBidId = useGame((s) => {
    const bids = s.auction?.bids;
    return bids && bids.length > 0 ? bids[bids.length - 1].id : null;
  });
  const latestBidDiff = useGame((s) => {
    const bids = s.auction?.bids;
    if (!bids || bids.length < 2) return 0;
    return bids[bids.length - 1].amount - bids[bids.length - 2].amount;
  });

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const live = stage === 'bidding';
  const fraction = live ? clock / BID_CLOCK_SECONDS : stage === 'intro' ? 1 : 0;
  const color = !live ? '#93a0bd' : clock > 5 ? '#34d399' : clock > 2.5 ? '#fbbf24' : '#f87171';
  const holder = holderId ? FRANCHISE_BY_ID[holderId] : null;
  const ringColor = holder?.primaryColor ?? color;

  return (
    <div
      className={`relative shrink-0 rounded-full shadow-[0_20px_50px_-15px_rgba(0,0,0,.9)] backdrop-blur-md ${compact ? 'h-[70px] w-[70px] sm:h-[86px] sm:w-[86px]' : 'h-24 w-24 sm:h-32 sm:w-32'}`}
      role="timer"
      aria-label={`${clock.toFixed(0)} seconds left`}
    >
      {latestBidId !== null && (
        <span
          key={`ring-${latestBidId}`}
          aria-hidden
          className="pulse-ring pointer-events-none absolute inset-0 rounded-full border-2"
          style={{ borderColor: ringColor }}
        />
      )}
      <AnimatePresence>
        {latestBidId !== null && latestBidDiff > 0 && (
          <motion.span
            key={`delta-${latestBidId}`}
            initial={{ opacity: 0, y: 12, scale: 0.7 }}
            animate={{ opacity: [0, 1, 1, 0], y: -22, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.85, ease: 'easeOut' }}
            aria-hidden
            className="num pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold shadow-lg"
            style={{ background: ringColor, color: textOn(ringColor) }}
          >
            +{formatMoney(latestBidDiff)}
          </motion.span>
        )}
      </AnimatePresence>
      <svg viewBox="0 0 120 120" className={`h-full w-full -rotate-90 ${live && clock <= 2.5 ? 'urgent' : ''}`}>
        <circle cx="60" cy="60" r={radius} fill="rgba(6,10,19,.82)" stroke="rgba(255,255,255,.1)" strokeWidth="7" />
        <circle cx="60" cy="60" r={radius - 5} fill="none" stroke="rgba(255,255,255,.09)" strokeWidth="1" strokeDasharray="2 7" />
        <circle
          cx="60" cy="60" r={radius} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - fraction)}
          style={{ transition: `stroke-dashoffset ${TICK_MS}ms linear, stroke .3s` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[8px] uppercase tracking-widest text-muted sm:text-[9px]">{currentBid === null ? 'Base' : 'Bid'}</span>
        <motion.span
          key={currentBid ?? -1}
          initial={{ scale: 1.38, color: '#e8b84b' }}
          animate={{ scale: 1, color: '#ffffff' }}
          transition={PADDLE_SPRING}
          className={`num font-bold leading-none ${compact ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'}`}
        >
          {formatMoney(currentBid ?? player.basePrice)}
        </motion.span>
        <span className="mt-0.5 flex h-4 items-center gap-1 text-[10px] sm:h-5 sm:text-[11px]">
          {holder ? (
            <motion.span key={holder.id} initial={{ scale: 0.75, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={PADDLE_SPRING} className="display rounded px-1 py-0.5 leading-none font-bold" style={{ background: holder.primaryColor, color: textOn(holder.primaryColor) }}>{holder.code}</motion.span>
          ) : (
            <span className="text-muted">No bid</span>
          )}
          {live && <span className="num font-semibold" style={{ color }}>{clock.toFixed(1)}s</span>}
        </span>
      </div>
    </div>
  );
}

const colorOr = (country: string) => COUNTRY_COLOR[country] ?? '#64708a';

const COUNTRY_COLOR: Record<string, string> = {
  India: '#2f6fed', Australia: '#e0b000', England: '#cf2e3a', 'South Africa': '#1f9d55', 'New Zealand': '#64708a',
  'West Indies': '#8c2346', Afghanistan: '#d4302b', 'Sri Lanka': '#2456c4', Bangladesh: '#0b7a53', Ireland: '#2aa55b',
};

function Silhouette({ player, color }: { player: Player; color: string }) {
  const kit = `kit-${player.id}`;
  return (
    <span className="block h-full w-full" style={{ background: `radial-gradient(90% 80% at 50% 20%, ${color}, #0a1020 85%)` }}>
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden>
        <defs>
          <linearGradient id={kit} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f4f6fb" />
            <stop offset="1" stopColor="#aab6d2" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="24" r="10.5" fill={`url(#${kit})`} />
        <path d="M9 66C9 47 21 41 32 41s23 6 23 25Z" fill={`url(#${kit})`} />
        <path d="M27 41l5 7 5-7" fill="none" stroke={color} strokeWidth="2.2" />
      </svg>
    </span>
  );
}

function Portrait({ player, hasPhoto }: { player: Player; hasPhoto: boolean }) {
  const color = COUNTRY_COLOR[player.country] ?? '#64708a';
  return (
    <motion.div
      initial={{ scale: 0.72, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 360, damping: 24, delay: 0.06 }}
      className="relative h-14 w-14 shrink-0 sm:h-20 sm:w-20"
    >
      <div aria-hidden className="hex absolute inset-0" style={{ background: `linear-gradient(160deg, #ffffff, ${color})` }} />
      <div className="hex absolute inset-[3px] overflow-hidden">
        <PlayerPhoto player={player} priority className="h-full w-full align-top" fallback={<Silhouette player={player} color={color} />} />
      </div>
      {!hasPhoto && (
        <span aria-hidden className="display absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-ink px-1.5 text-xs font-bold tracking-wider ring-1 ring-white/25">
          {initials(player.name)}
        </span>
      )}
    </motion.div>
  );
}

function SkillBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-1.5" title={`${label} rating ${value}`}>
      <span className="w-8 text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <motion.span
          className="block h-full rounded-full"
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={{ duration: 0.7, ease: 'easeOut', delay: 0.15 }}
          style={{ background: value >= 85 ? '#e8b84b' : value >= 70 ? '#34d399' : '#7f8db0' }}
        />
      </span>
      <span className="num w-6 text-right text-xs font-semibold">{value}</span>
    </div>
  );
}

/** The broadcast lower third for the player on the block (also used on /lab/hud). */
export const PlayerCard = memo(function PlayerCard({ player, compact = false }: { player: Player; compact?: boolean }) {
  const photo = usePlayerPhoto(player);
  const accent = COUNTRY_COLOR[player.country] ?? '#64708a';
  const cells = statCells(player, compact ? 6 : MAX_STAT_CELLS);
  const bio = playerBio(player);
  const sides = iplSides(player);
  const shownSides = sides.slice(-MAX_SIDES_SHOWN);
  const styles = [
    bio.batting,
    bio.bowling,
    sides.length > 0
      ? `IPL: ${sides.length > shownSides.length ? `+${sides.length - shownSides.length}, ` : ''}${shownSides.join(', ')}`
      : bio.lastTeam ? `Last: ${bio.lastTeam}` : undefined,
  ].filter(Boolean).join(' · ');

  if (compact) {
    return (
      <motion.article
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 14, transition: { duration: 0.14 } }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="liquid-glass sheen-sweep relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-[18px] p-1.5 sm:gap-2.5 sm:p-2"
        aria-label={`On the block: ${player.name}`}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: `linear-gradient(${accent}, #e8b84b)` }} />
        <div className="relative h-11 w-11 shrink-0 pl-0.5 sm:h-14 sm:w-14">
          <div aria-hidden className="hex absolute inset-0" style={{ background: `linear-gradient(160deg, #ffffff, ${colorOr(player.country)})` }} />
          <div className="hex absolute inset-[2px] overflow-hidden">
            <PlayerPhoto player={player} priority className="h-full w-full align-top" fallback={<Silhouette player={player} color={accent} />} />
          </div>
          {!photo.src && (
            <span aria-hidden className="display absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-ink px-1 text-[10px] font-bold ring-1 ring-white/25">
              {initials(player.name)}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="display truncate text-base font-bold uppercase leading-none tracking-wide sm:text-2xl">
              <DecryptedText text={player.name} triggerKey={player.id} />
            </h2>
            {player.setCode && <span className="display hidden shrink-0 rounded bg-gold/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold sm:inline">{player.setCode}</span>}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-muted sm:mt-1 sm:text-xs">
            {roleText(player)} · {player.country}{bio.age !== undefined && ` · ${bio.age}y`}
          </p>
          <p className="mt-0.5 flex flex-nowrap items-center gap-1 overflow-hidden whitespace-nowrap text-[9px] font-semibold sm:mt-1 sm:flex-wrap sm:text-[10px]">
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 uppercase text-text/90">{player.isCapped ? 'Cap' : 'Uncap'}<span className="hidden sm:inline">ped</span></span>
            {player.isOverseas && <span className="shrink-0 rounded bg-gold/20 px-1.5 py-0.5 uppercase text-gold">OS<span className="hidden sm:inline"> · Overseas</span></span>}
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-text/90">Base {formatMoney(player.basePrice)}</span>
          </p>
        </div>
      </motion.article>
    );
  }

  return (
    <motion.article
      initial={{ opacity: 0, x: -36, skewX: -4 }}
      animate={{ opacity: 1, x: 0, skewX: 0 }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.14 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 26 }}
      className="lower-third sheen-sweep relative min-w-0 flex-1 overflow-hidden rounded-2xl p-2 sm:p-2.5 xl:max-w-3xl"
      aria-label={`On the block: ${player.name}`}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ background: `linear-gradient(${accent}, #e8b84b)` }} />
      <span aria-hidden className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full opacity-15 blur-2xl" style={{ background: accent }} />
      <div className="relative flex items-center gap-2.5 pl-1.5 sm:gap-3">
        <Portrait player={player} hasPhoto={!!photo.src} />
        <div className="min-w-0 flex-1">
          <h2 className="display line-clamp-1 text-xl font-bold uppercase leading-none tracking-wide sm:text-3xl">{player.name}</h2>
          <p className="mt-0.5 truncate text-[11px] text-muted sm:text-xs">
            {roleText(player)} · {player.country}{bio.age !== undefined && ` · Age ${bio.age}`}
          </p>
          {styles && <p className="hidden truncate text-[11px] text-muted sm:block" title={styles}>{styles}</p>}
          <p className="mt-1 flex gap-1 overflow-hidden whitespace-nowrap text-[10px] font-semibold sm:flex-wrap sm:overflow-visible">
            <span className="rounded bg-white/10 px-1.5 py-0.5">{player.isCapped ? 'Capped' : 'Uncapped'}</span>
            {player.isOverseas && <span className="rounded bg-gold/20 px-1.5 py-0.5 text-gold">Overseas</span>}
            <span className="rounded bg-white/10 px-1.5 py-0.5">Base {formatMoney(player.basePrice)}</span>
          </p>
        </div>
        <div className="hidden w-36 shrink-0 space-y-1.5 md:block">
          <SkillBar label="Bat" value={player.bat} />
          <SkillBar label="Bowl" value={player.bowl} />
        </div>
      </div>
      <dl className="relative mt-1.5 grid grid-cols-5 gap-1 pl-1.5 text-center sm:mt-2 sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none">
        {cells.map((cell, i) => (
          <div key={cell.label} title={cell.title} className={`rounded-lg bg-white/[0.06] py-0.5 ${i >= MOBILE_STAT_CELLS ? 'hidden sm:block' : ''}`}>
            <dt className="text-[9px] uppercase tracking-wider text-muted">{cell.label}</dt>
            <dd className="num text-xs font-semibold leading-tight sm:text-base">{cell.value}</dd>
          </div>
        ))}
      </dl>
      {photo.src && photo.credit && (
        <p className="mt-0.5 truncate pl-1.5 text-right text-[9px] leading-tight text-muted" title={photo.credit}>
          Photo:{' '}
          {photo.creditUrl ? (
            <a href={photo.creditUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-white/30 underline-offset-2 hover:text-text">
              {photo.credit}
            </a>
          ) : photo.credit}
        </p>
      )}
    </motion.article>
  );
});

const Ticker = memo(function Ticker({
  ticker, franchises, sales,
}: {
  ticker: string[];
  franchises: Franchise[];
  sales: AuctionState['sales'];
}) {
  const items = useMemo(() => {
    const leaders = franchises.slice().sort((a, b) => b.purseRemaining - a.purseRemaining).slice(0, 3)
      .map((f) => `${f.code} ₹${formatCr(f.purseRemaining)} Cr`).join(' · ');
    const top = sales.slice().sort((a, b) => b.price - a.price).slice(0, 3)
      .map((s) => `${s.name} ${formatMoney(s.price)} (${FRANCHISE_BY_ID[s.team].code})`).join(' · ');
    return [...ticker.slice(-10).reverse(), `Purse leaders: ${leaders}`, ...(top ? [`Top buys: ${top}`] : [])];
  }, [ticker, franchises, sales]);

  return (
    <div className="flex items-center overflow-hidden rounded-lg border border-line bg-black/50" aria-hidden>
      <span className="display z-10 shrink-0 bg-stop px-2 py-1 text-[11px] font-bold uppercase tracking-widest text-white">Live</span>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="ticker-track flex w-max whitespace-nowrap text-xs">
          {[0, 1].map((copy) => (
            <span key={copy} className="flex">
              {items.map((item, i) => (
                <span key={i} className="px-3 py-1">
                  <span className="mr-3 text-gold">◆</span>
                  {item}
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
});

function BidDock({ player, compact = false }: { player: Player; compact?: boolean }) {
  const stage = useGame((s) => s.auction?.stage ?? 'intro');
  const currentBid = useGame((s) => s.auction?.currentBid ?? null);
  const holderId = useGame((s) => s.auction?.holderId ?? null);
  const userId = useGame((s) => s.auction?.userId ?? 'rcb');
  const userPassed = useGame((s) => s.auction?.userPassed ?? false);
  const callout = useGame((s) => s.auction?.callout ?? '');
  const block1 = useGame((s) => (s.auction ? userBidBlock(s.auction, 1) : 'CLOSED'));
  const block2 = useGame((s) => (s.auction ? userBidBlock(s.auction, 2) : 'CLOSED'));
  const block4 = useGame((s) => (s.auction ? userBidBlock(s.auction, 4) : 'CLOSED'));
  const isLastInLot = useGame((s) => {
    const a = s.auction;
    if (!a) return false;
    const cur = a.pool[a.lotIndex];
    const next = a.pool[a.lotIndex + 1];
    return !next || next.setCode !== cur?.setCode || next.set !== cur?.set;
  });
  const bid = useGame((s) => s.bid);
  const pass = useGame((s) => s.pass);
  const skipLot = useGame((s) => s.skipLot);
  const nextLot = useGame((s) => s.nextLot);

  const team = FRANCHISE_BY_ID[userId];
  const holding = block1 === 'HOLDING';
  const open = stage === 'bidding';
  const settled = stage === 'sold' || stage === 'unsold';
  const amount = (steps: number) => nextBidAmount(currentBid, player.basePrice, steps);
  const winner = stage === 'sold' && holderId ? FRANCHISE_BY_ID[holderId] : null;
  const hint = settled
    ? winner
      ? `${player.name} sold to ${winner.name} for ${formatMoney(currentBid ?? player.basePrice)}.`
      : `${player.name} went unsold.`
    : !open
      ? stage === 'intro' ? 'Bidding opens in a moment — or click Skip to jump to the final price.' : callout
      : holding ? 'You hold the bid. Waiting on the room — or Skip to settle this lot.'
      : block1 && block1 !== 'CLOSED' ? BLOCK_MESSAGE[block1]
      : userPassed ? 'You passed. Fast-forwarding this lot; bid again to rejoin.'
      : callout;

  if (settled) {
    return (
      <motion.section
        key="dock-settled"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 26 }}
        className={compact ? 'liquid-glass flex w-full shrink-0 flex-col justify-center rounded-[18px] border-gold/45 !bg-[#070d1b]/75 p-1.5 md:w-[292px] lg:w-[330px]' : 'glass rounded-2xl p-2'}
        style={compact ? undefined : { paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        aria-label={isLastInLot ? 'Lot complete' : 'Player settled'}
      >
        <p className="mb-1.5 truncate text-center text-[11px] font-medium text-text/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" aria-live="polite">{hint}</p>
        <ClickSpark color="#e8b84b" sparkCount={10}>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={nextLot}
            className="cta-shimmer display flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gold text-lg font-bold uppercase tracking-wider text-ink transition hover:brightness-110 sm:text-xl"
          >
            {isLastInLot ? 'Next lot' : 'Next player'} <span aria-hidden>→</span>
            <kbd className="kbd ml-1 hidden !border-ink/30 !bg-ink/15 !text-ink lg:inline-flex">N</kbd>
          </motion.button>
        </ClickSpark>
      </motion.section>
    );
  }

  return (
    <section
      className={compact ? 'liquid-glass w-full shrink-0 rounded-[18px] p-1.5 md:w-[292px] lg:w-[340px]' : 'glass rounded-2xl p-2'}
      style={compact ? undefined : { paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      aria-label="Bidding controls"
    >
      {!compact && <p className="mb-1 min-h-4 truncate text-center text-[11px] text-muted sm:text-xs" aria-live="polite">{hint}</p>}
      <div className="grid grid-cols-4 gap-1">
        {([2, 4] as const).map((steps) => {
          const disabled = !open || (steps === 2 ? block2 : block4) !== null;
          return (
            <button
              key={steps}
              disabled={disabled}
              onClick={() => bid(steps)}
              className="num min-h-10 rounded-lg border border-line bg-white/5 px-1 text-[11px] font-semibold transition hover:bg-white/12 disabled:opacity-35 sm:min-h-9"
            >
              <span className="block text-[8px] uppercase tracking-wider text-muted">{steps === 2 ? '+2' : '+4'}</span>
              {formatMoney(amount(steps))}
            </button>
          );
        })}
        <button
          disabled={!open || holding || userPassed}
          onClick={pass}
          className="display flex min-h-10 items-center justify-center gap-1 rounded-lg border border-line bg-white/5 text-xs font-semibold uppercase tracking-wider transition hover:bg-white/12 disabled:opacity-35 sm:min-h-9"
        >
          {userPassed ? 'Passed' : 'Pass'}
          {!userPassed && <kbd className="kbd hidden lg:inline-flex">P</kbd>}
        </button>
        <button
          onClick={skipLot}
          className="display flex min-h-10 items-center justify-center gap-1 rounded-lg border border-gold/60 bg-gold/15 px-1 text-xs font-bold uppercase tracking-wider text-gold transition hover:bg-gold/25 sm:min-h-9"
          title="Skip the bidding timer and show the final price and buyer (S)"
        >
          Skip ⏭
          <kbd className="kbd hidden !border-gold/40 !bg-gold/15 !text-gold lg:inline-flex">S</kbd>
        </button>
      </div>
      <ClickSpark color={team.primaryColor} sparkCount={10} className="mt-1">
        <motion.button
          whileTap={{ scale: 0.96, y: 2 }}
          transition={PADDLE_SPRING}
          disabled={!open || block1 !== null}
          onClick={() => bid(1)}
          title={hint}
          className={`display flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-base font-bold uppercase tracking-wider transition hover:brightness-110 disabled:opacity-40 sm:min-h-10 sm:text-lg ${open && block1 === null ? 'cta-shimmer' : ''}`}
          style={{ background: `linear-gradient(140deg, ${team.primaryColor}, ${team.secondaryColor})`, color: textOn(team.primaryColor), boxShadow: `0 10px 28px -10px ${team.primaryColor}` }}
        >
          {holding ? 'Bid is with you' : <>Raise paddle <span className="num">{formatMoney(amount(1))}</span></>}
          {!holding && <kbd className="kbd hidden !border-black/25 !bg-black/20 !text-current lg:inline-flex">Space</kbd>}
        </motion.button>
      </ClickSpark>
    </section>
  );
}

const FranchiseBoard = memo(function FranchiseBoard({
  franchises, userId, holderId,
}: {
  franchises: Franchise[];
  userId: string;
  holderId: string | null;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => ({ [userId]: true }));
  const allOpen = franchises.every((f) => expanded[f.id]);

  const toggleAll = () => {
    if (allOpen) {
      setExpanded({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const f of franchises) next[f.id] = true;
    setExpanded(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wider text-muted">{franchises.length} franchises</span>
        <button
          type="button"
          onClick={toggleAll}
          className="rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-muted transition hover:border-gold/50 hover:text-gold"
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>
      <ul className="space-y-1.5">
        {franchises.map((f) => {
          const leading = holderId === f.id;
          const isOpen = !!expanded[f.id];
          const spent = STARTING_PURSE - f.purseRemaining;
          const reserve = currentReserve(f.squad.length);
          const rc = roleCounts(f.squad);
          return (
            <li key={f.id} className="rounded-xl border bg-white/[0.045] transition-colors hover:bg-white/[0.07]" style={{ borderColor: leading ? f.primaryColor : 'rgba(255,255,255,.08)' }}>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left"
                onClick={() => setExpanded((prev) => ({ ...prev, [f.id]: !prev[f.id] }))}
                aria-expanded={isOpen}
                aria-label={`${f.name}: ₹${formatCr(f.purseRemaining)} crore left, ${f.squad.length} signed`}
              >
                <TeamChip id={f.id} size="md" decorative />
                <span className="min-w-0 flex-1">
                  <span className="display flex items-center gap-1.5 truncate text-sm font-semibold leading-tight">
                    {leading && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full urgent" style={{ background: f.primaryColor, boxShadow: `0 0 8px ${f.primaryColor}` }} />}
                    <span className="truncate">{f.code}{f.id === userId && <span className="ml-1 text-gold">· You</span>}</span>
                  </span>
                  <span className="block h-1 overflow-hidden rounded-full bg-white/10">
                    <motion.span
                      className="block h-full"
                      initial={false}
                      animate={{ width: `${(f.purseRemaining / STARTING_PURSE) * 100}%` }}
                      transition={{ type: 'spring', stiffness: 180, damping: 24 }}
                      style={{ background: f.primaryColor }}
                    />
                  </span>
                </span>
                <span className="num text-right text-sm font-semibold leading-tight">
                  ₹{formatCr(f.purseRemaining)}
                  <span className="block text-[10px] font-normal text-muted">{f.squad.length}/{MAX_SQUAD} · {f.overseasCount} OS</span>
                </span>
                <span aria-hidden className={`ml-0.5 text-base leading-none text-muted transition-transform ${isOpen ? 'rotate-90 text-gold' : ''}`}>›</span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-2 border-t border-line p-2">
                      <div className="num grid grid-cols-3 gap-1 rounded-lg bg-black/25 px-2 py-1.5 text-center text-[10px]">
                        <div><span className="block uppercase text-muted">Spent</span><span className="font-semibold text-text">₹{formatCr(spent)} Cr</span></div>
                        <div><span className="block uppercase text-muted">Reserve</span><span className="font-semibold text-text">{reserve ? formatMoney(reserve) : 'Clear'}</span></div>
                        <div><span className="block uppercase text-muted">OS</span><span className="font-semibold text-text">{f.overseasCount}/{MAX_OVERSEAS}</span></div>
                      </div>
                      <div className="num flex flex-wrap justify-between gap-1 px-0.5 text-[10px] text-muted">
                        <span>WK <strong className="text-text">{rc.WK}</strong></span>
                        <span>BAT <strong className="text-text">{rc.BAT}</strong></span>
                        <span>AR <strong className="text-text">{rc.AR}</strong></span>
                        <span>SP <strong className="text-text">{rc.SPIN}</strong></span>
                        <span>PC <strong className="text-text">{rc.PACE}</strong></span>
                      </div>
                      <SquadList squad={f.squad} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

const CategorySchedule = memo(function CategorySchedule({
  pool, lotIndex, sales, unsoldIds,
}: {
  pool: Player[];
  lotIndex: number;
  sales: AuctionState['sales'];
  unsoldIds: Set<string>;
}) {
  const categories = useMemo(() => lotCategories(pool), [pool]);
  const saleMap = useMemo(() => new Map(sales.map((s) => [s.playerId, s])), [sales]);
  const activeCat = categories.find((c) => lotIndex >= c.startIndex && lotIndex < c.startIndex + c.count) ?? categories[0];

  return (
    <div className="space-y-4">
      {activeCat && (() => {
        const lotPlayers = pool.slice(activeCat.startIndex, activeCat.startIndex + activeCat.count);
        const revealed = lotPlayers
          .map((p, idx) => ({ p, idx, absIdx: activeCat.startIndex + idx }))
          .filter(({ absIdx }) => absIdx <= lotIndex);
        const hidden = lotPlayers
          .map((_, idx) => ({ idx, absIdx: activeCat.startIndex + idx }))
          .filter(({ absIdx }) => absIdx > lotIndex);

        return (
          <section aria-label="Current category lot">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="display flex items-center gap-1.5 text-sm font-bold uppercase tracking-widest text-gold">
                {activeCat.setCode && <span className="rounded bg-gold/20 px-1.5 py-0.5 text-[10px]">{activeCat.setCode}</span>}
                {activeCat.set}
              </h3>
              <span className="num text-[11px] text-muted">{activeCat.count} players</span>
            </div>
            <p className="mb-2 text-[10px] text-muted">Random draw · uncalled players stay hidden until on the floor.</p>
            <ul className="space-y-1">
              {revealed.map(({ p, absIdx }) => {
                const isCurrent = absIdx === lotIndex;
                const sale = saleMap.get(p.id);
                const isUnsold = !sale && unsoldIds.has(p.id);
                const team = sale ? FRANCHISE_BY_ID[sale.team] : null;
                return (
                  <li
                    key={p.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                      isCurrent ? 'border-gold/70 bg-gold/12' : 'border-white/5 bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={`truncate font-semibold ${isCurrent ? 'text-gold' : ''}`}>
                        {isCurrent ? '▸ ' : ''}{p.name}
                      </p>
                      <p className="truncate text-[10px] text-muted">{roleText(p)} · {p.country} · Base {formatMoney(p.basePrice)}</p>
                    </div>
                    {sale && team ? (
                      <span className="flex shrink-0 items-center gap-1.5">
                        <TeamChip id={team.id} size="sm" decorative />
                        <span className="num text-[11px] font-bold text-go">{formatMoney(sale.price)}</span>
                      </span>
                    ) : isUnsold ? (
                      <span className="rounded bg-stop/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-stop">Unsold</span>
                    ) : (
                      <span className="rounded bg-gold px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink">Live</span>
                    )}
                  </li>
                );
              })}

              {hidden.length > 0 && hidden.length <= 6 && hidden.map(({ idx, absIdx }) => (
                <li
                  key={`hidden-${absIdx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-white/12 bg-white/[0.025] px-2 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span aria-hidden className="display flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/[0.05] text-xs font-bold text-muted">?</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-text/75">Mystery player #{idx + 1}</p>
                      <p className="truncate text-[10px] text-muted">Hidden until called to the floor</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted">Hidden</span>
                </li>
              ))}

              {hidden.length > 6 && (
                <li className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-white/12 bg-white/[0.025] px-2.5 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="display flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/[0.05] text-xs font-bold text-muted">?</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-text/80">{hidden.length} mystery players remaining</p>
                      <p className="truncate text-[10px] text-muted">Names and order stay hidden until called</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted">Sealed</span>
                </li>
              )}
            </ul>
          </section>
        );
      })()}

      <section aria-label="Full auction schedule">
        <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">All category lots · {categories.length}</h3>
        <ol className="space-y-1">
          {categories.map((cat) => {
            const done = lotIndex >= cat.startIndex + cat.count;
            const live = lotIndex >= cat.startIndex && lotIndex < cat.startIndex + cat.count;
            const isUncapped = cat.set.startsWith('Uncapped');
            const isForeign = cat.set.startsWith('Foreign');
            const isIndian = cat.set.startsWith('Indian');
            return (
              <li
                key={`${cat.startIndex}-${cat.set}`}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                  live ? 'border-gold/70 bg-gold/14' : done ? 'border-white/5 bg-white/[0.02] opacity-60' : 'border-white/10 bg-white/[0.04]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {cat.setCode && (
                    <span className={`display w-12 shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold uppercase tracking-wider ${
                      isUncapped ? 'bg-sky-500/20 text-sky-300' : isForeign ? 'bg-fuchsia-500/20 text-fuchsia-300' : isIndian ? 'bg-gold/22 text-gold' : 'bg-stop/25 text-stop'
                    }`}>
                      {cat.setCode}
                    </span>
                  )}
                  <span className="truncate font-semibold">{cat.set}</span>
                </div>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="num text-[10px] text-muted">{cat.count}</span>
                  {done ? (
                    <span className="text-[10px] font-bold uppercase text-go">Done</span>
                  ) : live ? (
                    <span className="rounded bg-gold px-1.5 py-0.5 text-[9px] font-bold uppercase text-ink">Now</span>
                  ) : (
                    <span className="text-[10px] text-muted">Next</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
});

const WING_CARD = 'liquid-glass pointer-events-auto rounded-[20px] p-2.5';

/** Left peripheral display over the full-bleed FPP hall: all 10 purses + active category radar. */
const LeftWing = memo(function LeftWing({
  franchises, userId, holderId, pool, lotIndex, sales, unsoldIds, onOpenDrawer,
}: {
  franchises: Franchise[];
  userId: string;
  holderId: string | null;
  pool: Player[];
  lotIndex: number;
  sales: AuctionState['sales'];
  unsoldIds: Set<string>;
  onOpenDrawer: (kind: DrawerKind) => void;
}) {
  const categories = useMemo(() => lotCategories(pool), [pool]);
  const activeIdx = Math.max(0, categories.findIndex((c) => lotIndex >= c.startIndex && lotIndex < c.startIndex + c.count));
  const activeCat = categories[activeIdx];
  const upcomingCats = categories.slice(activeIdx + 1, activeIdx + 3);
  const doneInCat = activeCat ? Math.max(0, Math.min(activeCat.count, lotIndex - activeCat.startIndex)) : 0;
  const catPct = activeCat ? (doneInCat / Math.max(1, activeCat.count)) * 100 : 0;
  const soldSet = useMemo(() => new Set(sales.map((s) => s.playerId)), [sales]);
  const catPlayers = activeCat ? pool.slice(activeCat.startIndex, activeCat.startIndex + activeCat.count) : [];
  const catSold = catPlayers.filter((p) => soldSet.has(p.id)).length;
  const catUnsold = catPlayers.filter((p) => !soldSet.has(p.id) && unsoldIds.has(p.id)).length;

  return (
    <motion.aside
      initial={{ opacity: 0, x: -24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -24 }}
      transition={{ type: 'spring', stiffness: 320, damping: 30 }}
      aria-label="Live franchise and category display"
      className="scroll-thin pointer-events-none fixed bottom-[136px] left-2.5 top-[58px] z-10 hidden w-[252px] flex-col gap-2 overflow-y-auto pr-0.5 xl:flex"
      style={{ left: 'max(0.625rem, env(safe-area-inset-left))' }}
    >
      <section className={WING_CARD}>
        <div className="mb-1.5 flex items-center justify-between">
          <h2 className="display text-[11px] font-bold uppercase tracking-[0.18em] text-gold">Franchise Purses</h2>
          <button
            type="button"
            onClick={() => onOpenDrawer('teams')}
            className="text-[10px] font-semibold text-muted transition hover:text-gold"
          >
            All ↗
          </button>
        </div>
        <ul className="space-y-1">
          {franchises.map((f) => {
            const leading = holderId === f.id;
            const isUser = f.id === userId;
            return (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => onOpenDrawer('teams')}
                  className="flex w-full items-center gap-1.5 rounded-lg border px-1.5 py-1 text-left transition hover:bg-white/10"
                  style={{
                    borderColor: leading ? f.primaryColor : isUser ? 'rgba(232,184,75,.42)' : 'rgba(255,255,255,.06)',
                    background: leading ? `${f.primaryColor}26` : 'rgba(255,255,255,.025)',
                  }}
                >
                  <TeamChip id={f.id} size="sm" decorative />
                  <span className="min-w-0 flex-1">
                    <span className="display flex items-center gap-1 text-xs font-bold leading-tight">
                      {leading && <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full urgent" style={{ background: f.primaryColor, boxShadow: `0 0 6px ${f.primaryColor}` }} />}
                      <span>{f.code}</span>
                      {isUser && <span className="text-[9px] font-semibold text-gold">YOU</span>}
                    </span>
                    <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-white/10">
                      <span className="block h-full transition-[width] duration-300" style={{ width: `${(f.purseRemaining / STARTING_PURSE) * 100}%`, background: f.primaryColor }} />
                    </span>
                  </span>
                  <span className="num shrink-0 text-right text-[11px] font-bold leading-tight">
                    ₹{formatCr(f.purseRemaining)}
                    <span className="block text-[9px] font-normal text-muted">{f.squad.length}/{MAX_SQUAD} · {f.overseasCount}OS</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {activeCat && (
        <section className={WING_CARD}>
          <div className="mb-1 flex items-center justify-between gap-1">
            <h2 className="display text-[11px] font-bold uppercase tracking-[0.18em] text-gold">Category Lot</h2>
            <button
              type="button"
              onClick={() => onOpenDrawer('lots')}
              className="text-[10px] font-semibold text-muted transition hover:text-gold"
            >
              Schedule ↗
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {activeCat.setCode && (
              <span className="display shrink-0 rounded bg-gold px-1.5 py-0.5 text-[10px] font-bold text-ink">{activeCat.setCode}</span>
            )}
            <span className="display truncate text-sm font-bold leading-tight">{activeCat.set}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gold transition-[width] duration-300" style={{ width: `${catPct}%` }} />
          </div>
          <p className="num mt-1 flex items-center justify-between text-[10px] text-muted">
            <span>{doneInCat}/{activeCat.count} done</span>
            <span><strong className="text-go">{catSold} sold</strong> · {catUnsold} unsold</span>
          </p>
          <p className="mt-1 text-[9px] font-medium uppercase tracking-wider text-muted/85">Next players sealed · random order</p>
          {upcomingCats.length > 0 && (
            <div className="mt-2 space-y-1 border-t border-white/10 pt-1.5">
              <p className="text-[9px] font-semibold uppercase tracking-wider text-muted">Up next</p>
              {upcomingCats.map((cat) => (
                <button
                  key={`${cat.startIndex}-${cat.set}`}
                  type="button"
                  onClick={() => onOpenDrawer('lots')}
                  className="flex w-full items-center justify-between gap-1.5 rounded-md bg-white/[0.04] px-1.5 py-1 text-left text-[10px] transition hover:bg-white/10"
                >
                  <span className="flex min-w-0 items-center gap-1">
                    {cat.setCode && <span className="display shrink-0 rounded bg-white/10 px-1 text-[9px] font-bold text-gold">{cat.setCode}</span>}
                    <span className="truncate font-semibold">{cat.set}</span>
                  </span>
                  <span className="num shrink-0 text-muted">{cat.count}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </motion.aside>
  );
});

/** Right peripheral display over the full-bleed FPP hall: your war-room desk, live bids & top buys. */
const RightWing = memo(function RightWing({
  team, bids, sales, onOpenDrawer,
}: {
  team: Franchise;
  bids: AuctionState['bids'];
  sales: AuctionState['sales'];
  onOpenDrawer: (kind: DrawerKind) => void;
}) {
  const spent = STARTING_PURSE - team.purseRemaining;
  const reserve = currentReserve(team.squad.length);
  const topBuys = useMemo(() => sales.slice().sort((a, b) => b.price - a.price).slice(0, 3), [sales]);
  const recentBuys = team.squad.slice(-3).reverse();
  const c = roleCounts(team.squad);
  const targets: Array<[string, number, number, boolean]> = [
    ['WK', c.WK, ROLE_MIN.WK, false],
    ['BAT', c.BAT, ROLE_MIN.BAT, false],
    ['AR', c.AR, ROLE_MIN.AR, false],
    ['SP', c.SPIN, ROLE_MIN.SPIN, false],
    ['PC', c.PACE, ROLE_MIN.PACE, false],
    ['OS', team.overseasCount, MAX_OVERSEAS, true],
  ];

  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ type: 'spring', stiffness: 320, damping: 30 }}
      aria-label="War-room purse, live bids, and top sales display"
      className="scroll-thin pointer-events-none fixed bottom-[136px] right-2.5 top-[58px] z-10 hidden w-[252px] flex-col gap-2 overflow-y-auto pl-0.5 xl:flex"
      style={{ right: 'max(0.625rem, env(safe-area-inset-right))' }}
    >
      <section className={WING_CARD}>
        <div className="mb-1.5 flex items-center justify-between gap-1">
          <h2 className="display text-[11px] font-bold uppercase tracking-[0.18em] text-gold">Your Desk</h2>
          <button
            type="button"
            onClick={() => onOpenDrawer('squad')}
            className="text-[10px] font-semibold text-muted transition hover:text-gold"
          >
            Squad ↗
          </button>
        </div>
        <div className="flex items-center gap-2">
          <TeamChip id={team.id} size="md" decorative />
          <div className="min-w-0 flex-1">
            <p className="num text-lg font-bold leading-none">₹{formatCr(team.purseRemaining)} Cr</p>
            <p className="num mt-0.5 text-[10px] text-muted">
              Spent ₹{formatCr(spent)} · Res {reserve ? formatMoney(reserve) : 'Clear'}
            </p>
          </div>
        </div>
        <div className="relative mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${(spent / STARTING_PURSE) * 100}%`, background: team.primaryColor }} />
          <div className="absolute inset-y-0 right-0 bg-warn/65" style={{ width: `${Math.max(reserve > 0 ? 1.5 : 0, (reserve / STARTING_PURSE) * 100)}%` }} />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1">
          {targets.map(([label, have, target, isCap]) => {
            const met = have >= target;
            return (
              <div
                key={label}
                className="num flex items-center justify-between rounded-md border px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  borderColor: met ? 'rgba(232,184,75,.65)' : 'rgba(255,255,255,.1)',
                  background: met ? 'rgba(232,184,75,.14)' : 'rgba(255,255,255,.03)',
                }}
                title={isCap ? `Overseas limit ${target}` : `${label} minimum ${target}`}
              >
                <span className="text-muted">{label}</span>
                <span>{have}/{target}</span>
              </div>
            );
          })}
        </div>
        {recentBuys.length > 0 && (
          <ul className="mt-2 space-y-1 border-t border-white/10 pt-1.5">
            {recentBuys.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-1.5 text-[10px]">
                <span className="truncate text-text/90">{p.name}</span>
                <span className="num shrink-0 font-semibold text-gold">{p.soldPrice ? formatMoney(p.soldPrice) : '—'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <LiveXIPitch team={team} compact onExpand={() => onOpenDrawer('xi')} />

      <section className={WING_CARD}>
        <div className="mb-1.5 flex items-center justify-between gap-1">
          <h2 className="display text-[11px] font-bold uppercase tracking-[0.18em] text-gold">Live Bids</h2>
          <button
            type="button"
            onClick={() => onOpenDrawer('bids')}
            className="text-[10px] font-semibold text-muted transition hover:text-gold"
          >
            Feed ↗
          </button>
        </div>
        {bids.length === 0 ? (
          <p className="text-[11px] text-muted">Waiting for the opening paddle…</p>
        ) : (
          <ol className="space-y-1">
            {bids.slice(-5).reverse().map((b, i) => {
              const f = FRANCHISE_BY_ID[b.franchiseId];
              return (
                <li
                  key={b.id}
                  className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11px] ${i === 0 ? 'bg-white/12 ring-1 ring-gold/40' : 'bg-white/[0.03]'}`}
                >
                  <TeamChip id={b.franchiseId} size="sm" decorative />
                  <span className="display flex-1 truncate font-bold">{f.code}</span>
                  <span className={`num font-bold ${i === 0 ? 'text-gold' : 'text-text/90'}`}>{formatMoney(b.amount)}</span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {topBuys.length > 0 && (
        <section className={WING_CARD}>
          <div className="mb-1.5 flex items-center justify-between gap-1">
            <h2 className="display text-[11px] font-bold uppercase tracking-[0.18em] text-gold">Top Buys</h2>
            <span className="num text-[10px] text-muted">{sales.length} sold</span>
          </div>
          <ul className="space-y-1">
            {topBuys.map((s) => (
              <li key={s.playerId} className="flex items-center gap-1.5 rounded-md bg-white/[0.03] px-1.5 py-1 text-[11px]">
                <TeamChip id={s.team} size="sm" decorative />
                <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                <span className="num shrink-0 font-bold text-gold">{formatMoney(s.price)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </motion.aside>
  );
});

const BidHistory = memo(function BidHistory({ bids }: { bids: AuctionState['bids'] }) {
  if (bids.length === 0) return <p className="text-sm text-muted">No bids on this lot yet.</p>;
  return (
    <ol className="space-y-1">
      <AnimatePresence initial={false}>
        {bids.slice(-8).reverse().map((b, i) => (
          <motion.li
            key={b.id}
            layout
            initial={{ opacity: 0, x: 24, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -16, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm ${i === 0 ? 'bg-white/10 ring-1 ring-gold/30' : ''}`}
          >
            <TeamChip id={b.franchiseId} size="sm" decorative />
            <span className="flex-1 truncate">{FRANCHISE_BY_ID[b.franchiseId].name}</span>
            <span className="num font-semibold">{formatMoney(b.amount)}</span>
          </motion.li>
        ))}
      </AnimatePresence>
    </ol>
  );
});

/** Shown over the hall once the last lot is done (also used on /lab/hud). */
export function ClosedCard({ sold, allocated }: { sold: number; allocated: number }) {
  const startSeason = useGame((s) => s.startSeason);
  const goTo = useGame((s) => s.goTo);
  return (
    <div className="scroll-thin absolute inset-0 flex overflow-y-auto bg-ink/75 p-3 sm:p-4">
      <section aria-labelledby="closed-title" aria-live="polite" className="glass m-auto w-full max-w-xl rounded-2xl p-4 text-center sm:p-6">
        <p className="display text-xs font-semibold uppercase text-gold">Squads locked</p>
        <h2 id="closed-title" className="display text-4xl font-bold leading-tight sm:text-5xl">Auction closed</h2>
        <p className="mt-1 text-sm text-muted">
          {sold} players sold under the hammer
          {allocated > 0 && `, ${allocated} more allocated at the floor price to complete short squads`}.
          The season comes next: 70 league matches, then the playoffs.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button onClick={() => startSeason('manual')} className="min-h-20 rounded-xl bg-gold px-3 py-2 text-ink transition hover:brightness-110">
            <span className="display block text-xl font-bold uppercase">Play the season</span>
            <span className="block text-xs font-medium leading-snug">Match by match: pick your XI, call the toss, set the tactics and watch every ball.</span>
          </button>
          <button onClick={() => startSeason('auto')} className="min-h-20 rounded-xl border border-gold/60 bg-gold/10 px-3 py-2 text-gold transition hover:bg-gold/20">
            <span className="display block text-xl font-bold uppercase">Simulate the season</span>
            <span className="block text-xs font-medium leading-snug text-text">All 74 matches played for you, straight through to the champion and the awards.</span>
          </button>
        </div>
        <button onClick={() => goTo('squads')} className="mt-2 min-h-12 w-full rounded-xl border border-line px-3 py-1.5 transition hover:bg-white/5">
          <span className="display block text-lg font-semibold uppercase">Review squads</span>
          <span className="block text-xs leading-snug text-muted">See what all ten franchises bought, and the audit, before the season starts.</span>
        </button>
      </section>
    </div>
  );
}

export default function AuctionScreen() {
  const hasAuction = useGame((s) => !!s.auction);
  const reset = useGame((s) => s.reset);
  if (!hasAuction) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="display text-3xl font-bold">No auction in progress</h1>
        <p className="text-sm text-muted">There is nothing on the block. Go back to the start to pick a franchise and open the hall.</p>
        <button onClick={reset} className="display min-h-12 rounded-xl bg-gold px-6 text-lg font-bold uppercase text-ink">Back to the start</button>
      </main>
    );
  }
  return <AuctionView />;
}

/** Fine-grained Zustand selectors keep 100ms timer ticks out of the 3D hall, tracker, and cards. */
function AuctionView() {
  const speed = useGame((s) => s.speed);
  const muted = useGame((s) => s.muted);
  const voice = useGame((s) => s.voice);
  const setSpeed = useGame((s) => s.setSpeed);
  const toggleMuted = useGame((s) => s.toggleMuted);
  const toggleVoice = useGame((s) => s.toggleVoice);
  const spinCategory = useGame((s) => s.spinCategory);
  const simulateRest = useGame((s) => s.simulateRest);

  const seed = useGame((s) => s.auction!.seed);
  const userId = useGame((s) => s.auction!.userId);
  const franchises = useGame((s) => s.auction!.franchises);
  const pool = useGame((s) => s.auction!.pool);
  const lotIndex = useGame((s) => s.auction!.lotIndex);
  const totalPoolSize = useGame((s) => s.auction!.totalPoolSize ?? s.auction!.pool.length);
  const remainingLen = useGame((s) => s.auction!.remaining?.length ?? 0);
  const lotNumber = useGame((s) => s.auction!.lotNumber ?? 1);
  const awaitingSpin = useGame((s) => !!s.auction!.awaitingSpin);
  const auctionSnap = useGame((s) => s.auction!);
  const poolLen = totalPoolSize;
  const player = useGame((s) => (s.auction ? currentPlayer(s.auction) : null));
  const stage = useGame((s) => s.auction!.stage);
  const holderId = useGame((s) => s.auction!.holderId);
  const currentBid = useGame((s) => s.auction!.currentBid);
  const bids = useGame((s) => s.auction!.bids);
  const sales = useGame((s) => s.auction!.sales);
  const unsold = useGame((s) => s.auction!.unsold);
  const allocatedLen = useGame((s) => s.auction!.allocated.length);
  const ticker = useGame((s) => s.auction!.ticker);
  const callout = useGame((s) => s.auction!.callout);
  const fxSeq = useGame((s) => s.auction!.fx.seq);
  const fxKind = useGame((s) => s.auction!.fx.kind);
  const done = useGame((s) => s.auction!.done);

  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [xiTeamId, setXiTeamId] = useState<string>(userId);
  const [showWings, setShowWings] = useState(true);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [confirmSim, setConfirmSim] = useState(false);
  const [credits, setCredits] = useState(false);
  const [catBanner, setCatBanner] = useState<{ set: string; setCode: string; count: number; seq: number } | null>(null);
  const paused = confirmSim || credits || awaitingSpin;
  const wheelOpts = useMemo(
    () => (awaitingSpin ? wheelCategories(auctionSnap) : []),
    [awaitingSpin, auctionSnap],
  );

  const toggleDrawer = useMemo(
    () => (kind: DrawerKind) => {
      setMobileMenu(false);
      setDrawer((prev) => (prev === kind ? null : kind));
    },
    [],
  );
  const toggleWings = useMemo(() => () => setShowWings((prev) => !prev), []);

  useAuctionClock(paused);
  useAuctionSound(fxSeq, fxKind, done);
  useAuctionShortcuts(paused, toggleDrawer, toggleWings);

  // Flash a sleek non-blocking banner whenever the auction enters a new IPL category lot.
  const currentSetName = player?.set ?? '';
  const currentSetCode = player?.setCode ?? '';
  useEffect(() => {
    if (!currentSetName || done) return;
    let count = 0;
    for (const p of pool) if (p.set === currentSetName) count++;
    setCatBanner({ set: currentSetName, setCode: currentSetCode, count, seq: Date.now() });
    const timer = setTimeout(() => setCatBanner(null), 3200);
    return () => clearTimeout(timer);
  }, [currentSetName, currentSetCode, done, pool]);

  useEffect(() => {
    if (!drawer && !confirmSim && !mobileMenu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setDrawer(null);
      setConfirmSim(false);
      setMobileMenu(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, confirmSim, mobileMenu]);

  const unsoldIds = useMemo(() => new Set(unsold.map((u) => u.id)), [unsold]);
  const team = franchises.find((f) => f.id === userId);
  const soldTo = stage === 'sold' && holderId ? FRANCHISE_BY_ID[holderId] : null;
  const boardStatus: HallBoard['status'] = stage === 'sold' ? 'SOLD' : stage === 'unsold' ? 'UNSOLD' : stage === 'intro' || awaitingSpin ? 'UP NEXT' : 'LIVE';
  const boardAmount = player ? formatMoney(currentBid ?? player.basePrice) : '';
  const boardHolder = holderId ? FRANCHISE_BY_ID[holderId].code : null;
  const pKey = player ? playerKey(player) : undefined;
  const pSet = player ? (player.setCode ? `${player.setCode} · ${player.set}` : player.set) : awaitingSpin ? `LOT ${lotNumber + 1}` : 'Auction closed';
  const pName = player?.name ?? (awaitingSpin ? 'Spin Category Wheel' : 'Squads locked');
  const pRole = player?.role;
  const pCountry = player?.country;
  const pBat = player?.bat;
  const pBowl = player?.bowl;
  const pCapped = player?.isCapped;
  const pOverseas = player?.isOverseas;
  const wallStats = useMemo(
    () => (player ? statCells(player, 5).map(({ label, value }) => ({ label, value })) : undefined),
    [player],
  );

  const board = useMemo<HallBoard>(
    () => ({
      set: pSet,
      name: pName,
      amount: boardAmount,
      holder: boardHolder,
      status: boardStatus,
      playerKey: pKey,
      role: pRole,
      country: pCountry,
      stats: wallStats,
      bat: pBat,
      bowl: pBowl,
      isCapped: pCapped,
      isOverseas: pOverseas,
    }),
    [pSet, pName, boardAmount, boardHolder, boardStatus, pKey, pRole, pCountry, wallStats, pBat, pBowl, pCapped, pOverseas],
  );

  if (!team) return null;

  const toolButton = 'liquid-pill pointer-events-auto flex min-h-9 min-w-9 items-center justify-center gap-1 px-2 text-xs font-semibold transition hover:border-white/35 hover:brightness-110 sm:gap-1.5 sm:px-2.5';
  const drawerActive = (kind: DrawerKind) => (drawer === kind ? '!border-gold/75 text-gold' : '');
  const drawerTitle = drawer === 'lots' ? 'Category Lots' : drawer === 'teams' ? 'Franchise Tracker' : drawer === 'bids' ? 'Bids & Room Feed' : drawer === 'squad' ? `${team.name}` : drawer === 'xi' ? 'Live Playing XI' : '';
  const isLeftDrawer = drawer === 'lots' || drawer === 'teams';
  const xiTeam = franchises.find((f) => f.id === xiTeamId) ?? team;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative h-dvh w-screen overflow-hidden bg-ink" style={{ ['--team' as string]: team.primaryColor }}>
        {/* Layer 0: Full-bleed First-Person Perspective 3D Auction Hall */}
        <HallStage holderId={holderId} userId={userId} strikeSeq={sales.length} board={board} done={done} allocatedCount={allocatedLen} layoutSeed={seed} />
        <UrgentEdgeGlow />

        {/* Layer 1: Single-row floating top bar (never wraps onto the 3D LED wall on narrow phones) */}
        <header
          className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-nowrap items-center justify-between gap-1.5 pb-2 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-2 sm:px-3 sm:py-3"
        >
          <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none">
            <button
              type="button"
              onClick={() => toggleDrawer('lots')}
              aria-expanded={drawer === 'lots'}
              title="Open category lot schedule (L)"
              className={`liquid-pill display flex min-h-9 min-w-0 max-w-full items-center gap-1.5 px-2.5 text-xs font-semibold uppercase tracking-wider transition hover:brightness-110 sm:max-w-xs sm:gap-2 sm:px-3 sm:text-sm md:max-w-md ${drawer === 'lots' ? '!border-gold/75' : ''}`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${done ? 'bg-muted' : 'urgent bg-stop'}`} aria-hidden />
              {player?.setCode && (
                <span className="shrink-0 rounded bg-gold/20 px-1.5 py-0.5 text-[10px] font-bold text-gold">{player.setCode}</span>
              )}
              <span className={`truncate text-gold ${player?.setCode ? 'hidden sm:inline' : ''}`}>{player?.set ?? 'Closed'}</span>
              {player && <span className="num hidden shrink-0 text-muted md:inline">Lot {lotIndex + 1}/{poolLen}</span>}
              <span aria-hidden className="shrink-0 text-[10px] text-muted">▾</span>
            </button>
            <span className="hidden rounded-lg border border-white/10 bg-[#070d1b]/55 px-2 py-1 text-[10px] text-muted backdrop-blur-sm xl:inline">
              360° free look · Drag / arrows · R or dbl-click reset
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleWings}
              aria-pressed={showWings}
              title={showWings ? 'Hide side displays for pure FPP view (H)' : 'Show side displays (H)'}
              className={`${toolButton} hidden xl:flex ${showWings ? 'border-gold/55 text-gold' : ''}`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M8 4v16M16 4v16" />
              </svg>
              <span>{showWings ? 'HUD' : 'Show HUD'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setXiTeamId(userId);
                toggleDrawer('xi');
              }}
              aria-expanded={drawer === 'xi'}
              title="Open live Playing XI field graphic (X)"
              className={`${toolButton} ${drawerActive('xi')}`}
            >
              <span className="display text-[11px] font-bold uppercase tracking-wider text-gold">XI</span>
              <span className="num hidden text-[11px] sm:inline">{Math.min(11, team.squad.length)}/11</span>
            </button>
            <button
              type="button"
              onClick={() => toggleDrawer('squad')}
              aria-expanded={drawer === 'squad'}
              title="Your purse, role targets & squad (Q)"
              className={`${toolButton} ${drawerActive('squad')}`}
            >
              <TeamChip id={team.id} size="sm" decorative />
              <span className="num font-bold">₹{formatCr(team.purseRemaining)}<span className="hidden sm:inline"> Cr</span></span>
              <span className="num hidden text-[10px] text-muted md:inline">{team.squad.length}/{MAX_SQUAD}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleDrawer('teams')}
              aria-expanded={drawer === 'teams'}
              aria-label="Franchise tracker"
              title="All 10 franchises & squads (T)"
              className={`${toolButton} ${drawerActive('teams')}`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 6h16M4 12h16M4 18h10" /></svg>
              <span className="hidden md:inline">Tables</span>
            </button>
            <button
              type="button"
              onClick={() => toggleDrawer('bids')}
              aria-expanded={drawer === 'bids'}
              aria-label="Bids and room feed"
              title="Bids on this lot & live ticker (B)"
              className={`${toolButton} relative ${drawerActive('bids')}`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>
              <span className="hidden md:inline">Bids</span>
              {bids.length > 0 && (
                <span className="num rounded bg-gold/25 px-1 text-[10px] font-bold text-gold max-sm:absolute max-sm:-right-1 max-sm:-top-1 max-sm:bg-gold max-sm:text-[9px] max-sm:text-ink">
                  {bids.length}
                </span>
              )}
            </button>

            {/* Full secondary controls directly visible on tablet/desktop */}
            <button className={`${toolButton} hidden md:flex`} onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} aria-label={`Speed ${speed}x, tap to change`} title="Cycle speed (keys 1, 2, 4)">
              <span className="num">{speed}×</span>
            </button>
            <button className={`${toolButton} hidden md:flex`} onClick={toggleVoice} aria-pressed={voice} aria-label={voice ? 'Auctioneer voice on' : 'Auctioneer voice off'} style={{ color: voice ? '#e8b84b' : undefined }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
            <button className={`${toolButton} hidden md:flex`} onClick={toggleMuted} aria-pressed={muted} aria-label={muted ? 'Sound off' : 'Sound on'} style={{ color: muted ? '#f87171' : undefined }} title="Mute audio (M)">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 9v6h4l5 4V5L8 9H4Z" />{muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M17 8.5a5 5 0 0 1 0 7" />}
              </svg>
            </button>
            <button className={`${toolButton} hidden md:flex`} onClick={() => setCredits(true)} aria-label="Credits and licences">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.6v.1" /></svg>
            </button>
            <button className={`${toolButton} hidden md:flex`} onClick={() => setConfirmSim(true)} aria-label="End auction and simulate all remaining lots" title="Simulate the entire rest of the auction">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M4 5l8 7-8 7V5Zm9 0l8 7-8 7V5Z" /></svg>
              <span className="hidden lg:inline">End</span>
            </button>

            {/* Compact overflow controls menu on phones (< md) */}
            <div className="relative md:hidden">
              <button
                type="button"
                onClick={() => setMobileMenu((open) => !open)}
                aria-expanded={mobileMenu}
                aria-label="More auction controls"
                className={`${toolButton} ${mobileMenu ? '!border-gold/75 text-gold' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                </svg>
              </button>
              <AnimatePresence>
                {mobileMenu && (
                  <div key="menu-backdrop" className="fixed inset-0 z-30 md:hidden" aria-hidden onClick={() => setMobileMenu(false)} />
                )}
                {mobileMenu && (
                  <motion.div
                    key="menu-popover"
                    initial={{ opacity: 0, scale: 0.94, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -6 }}
                    transition={{ duration: 0.16 }}
                    className="liquid-glass absolute right-0 top-11 z-40 w-52 space-y-1 rounded-2xl p-2"
                    role="menu"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
                      className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold hover:bg-white/10"
                    >
                      <span>Auction speed</span>
                      <span className="num rounded bg-white/12 px-2 py-0.5 text-gold">{speed}×</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={toggleVoice}
                      className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold hover:bg-white/10"
                    >
                      <span>Auctioneer voice</span>
                      <span className={voice ? 'text-gold' : 'text-muted'}>{voice ? 'On' : 'Off'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={toggleMuted}
                      className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold hover:bg-white/10"
                    >
                      <span>Sound effects</span>
                      <span className={muted ? 'text-stop' : 'text-go'}>{muted ? 'Muted' : 'On'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileMenu(false);
                        setCredits(true);
                      }}
                      className="flex min-h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold hover:bg-white/10"
                    >
                      <span>Credits &amp; licences</span>
                      <span aria-hidden className="text-muted">›</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileMenu(false);
                        setConfirmSim(true);
                      }}
                      className="flex min-h-10 w-full items-center justify-between rounded-xl border border-gold/35 bg-gold/10 px-3 text-xs font-bold text-gold hover:bg-gold/20"
                    >
                      <span>Simulate rest</span>
                      <span aria-hidden>⏭</span>
                    </button>
                    <p className="border-t border-white/10 px-3 pt-1.5 text-[10px] text-muted">
                      Drag anywhere for 360° look · Double-tap to reset
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Layer 1.5: Translucent left & right floating displays around the unobstructed FPP center stage */}
        <AnimatePresence>
          {showWings && !done && !awaitingSpin && (
            <LeftWing
              key="left-wing"
              franchises={franchises}
              userId={userId}
              holderId={holderId}
              pool={pool}
              lotIndex={lotIndex}
              sales={sales}
              unsoldIds={unsoldIds}
              onOpenDrawer={toggleDrawer}
            />
          )}
          {showWings && !done && !awaitingSpin && (
            <RightWing
              key="right-wing"
              team={team}
              bids={bids}
              sales={sales}
              onOpenDrawer={toggleDrawer}
            />
          )}
        </AnimatePresence>

        {/* Interactive Category Spin Wheel after every 5-player lot completes */}
        <AnimatePresence>
          {awaitingSpin && !done && (
            <CategoryWheel
              key={`wheel-lot-${lotNumber + 1}`}
              options={wheelOpts}
              nextLotNumber={lotNumber + 1}
              remainingPlayers={remainingLen}
              totalPlayers={totalPoolSize}
              onConfirmCategory={(catId) => spinCategory(catId)}
              onSimulateRest={() => {
                setConfirmSim(false);
                simulateRest();
              }}
            />
          )}
        </AnimatePresence>

        {/* Layer 2: Brief Category Lot Banner on each new category */}
        <AnimatePresence>
          {catBanner && !done && (
            <motion.div
              key={catBanner.seq}
              initial={{ opacity: 0, y: -14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.28 }}
              className="pointer-events-none fixed left-1/2 top-[calc(max(0.5rem,env(safe-area-inset-top))+3rem)] z-20 max-w-[calc(100vw-1rem)] -translate-x-1/2 sm:top-[calc(max(0.5rem,env(safe-area-inset-top))+3.35rem)]"
            >
              <StarBorder color="#e8b84b" secondaryColor="#fff6d6" radius="9999px" speed="4.5s">
                <div className="flex max-w-full items-center gap-1.5 rounded-full bg-[#070d1b]/92 px-3 py-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,.9)] backdrop-blur-md sm:gap-2 sm:px-4">
                  <span className="display hidden text-[10px] font-bold uppercase tracking-[0.22em] text-muted sm:inline">Category Lot</span>
                  {catBanner.setCode && <span className="display shrink-0 rounded bg-gold px-1.5 py-0.5 text-[10px] font-bold text-ink">{catBanner.setCode}</span>}
                  <span className="display truncate text-xs font-bold uppercase tracking-wider text-gold sm:text-sm">
                    <ShinyText text={catBanner.set} speed="3.6s" />
                  </span>
                  <span className="num shrink-0 whitespace-nowrap text-[10px] text-muted sm:text-[11px]">· {catBanner.count}</span>
                </div>
              </StarBorder>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Layer 3: Ultra-slim bottom-edge dock (switches side-by-side from md+ so landscape phones stay wide open) */}
        {player && !done && (
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-[960px] space-y-1 sm:space-y-1.5 xl:max-w-[1060px]"
            style={{
              paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
              paddingLeft: 'max(0.5rem, env(safe-area-inset-left))',
              paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
              <motion.p
                key={fxSeq}
                initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }}
                className="pointer-events-auto flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-white/12 bg-[#070d1b]/78 py-0.5 pl-1 pr-2 text-[11px] backdrop-blur-md sm:max-w-xl sm:gap-2 sm:pr-2.5 sm:text-xs [@media(max-height:460px)]:hidden"
              >
                <span className="display shrink-0 rounded bg-gold px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-ink">Auctioneer</span>
                <span className="truncate">{callout}</span>
              </motion.p>
              <AnimatePresence mode="wait">
                {(stage === 'sold' || stage === 'unsold') && (
                  <motion.div
                    key={stage + lotIndex}
                    initial={{ scale: 1.7, opacity: 0, rotate: -2 }}
                    animate={{ scale: 1, opacity: 1, rotate: 0 }}
                    exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.14 } }}
                    transition={{ type: 'spring', stiffness: 460, damping: 22 }}
                    className="pointer-events-auto sheen-sweep flex max-w-full items-center gap-2 rounded-xl border-2 px-2.5 py-1 text-xs font-bold shadow-xl backdrop-blur-md sm:px-3 sm:text-sm"
                    style={soldTo
                      ? { borderColor: soldTo.primaryColor, background: `${soldTo.primaryColor}38`, color: '#fff', boxShadow: `0 8px 28px -8px ${soldTo.primaryColor}` }
                      : { borderColor: '#93a0bd', background: 'rgba(15,23,42,.82)', color: '#d0d8ea' }}
                  >
                    {soldTo ? (
                      <>
                        <TeamChip id={soldTo.id} size="sm" decorative />
                        <span className="display truncate uppercase tracking-wider">Sold · <span className="sm:hidden">{soldTo.code}</span><span className="hidden sm:inline">{soldTo.name}</span></span>
                        <span className="num shrink-0 text-sm text-gold sm:text-base">{formatMoney(currentBid ?? player.basePrice)}</span>
                      </>
                    ) : (
                      <span className="display truncate uppercase tracking-wider">Unsold · {player.name}</span>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="pointer-events-auto flex flex-col gap-1.5 md:flex-row md:items-center md:gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                <AnimatePresence mode="wait">
                  <PlayerCard key={player.id} player={player} compact />
                </AnimatePresence>
                <Gauge player={player} compact />
              </div>
              <BidDock player={player} compact />
            </div>
          </div>
        )}

        {/* Layer 4: Secondary liquid-glass slide-over drawers & full Live Playing XI modal */}
        <AnimatePresence>
          {drawer === 'xi' && (
            <motion.div
              className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3 backdrop-blur-md sm:p-6"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawer(null)}
            >
              <motion.div
                role="dialog"
                aria-label="Live Playing XI"
                className="liquid-glass scroll-thin max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-[24px] p-3.5 sm:max-h-[92dvh] sm:rounded-[28px] sm:p-6"
                initial={{ opacity: 0, scale: 0.94, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="display text-xl font-bold uppercase tracking-wide text-gold">Live Playing XI</h2>
                  <button
                    className="liquid-pill min-h-9 px-3 text-xs font-semibold hover:brightness-115"
                    onClick={() => setDrawer(null)}
                  >
                    Close
                  </button>
                </div>
                <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
                  {franchises.map((f) => {
                    const active = f.id === xiTeam.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setXiTeamId(f.id)}
                        className={`liquid-pill flex shrink-0 items-center gap-1.5 px-2.5 py-1 text-xs font-semibold transition ${active ? '!border-gold/80 text-gold' : 'opacity-80 hover:opacity-100'}`}
                        style={active ? { boxShadow: `0 0 0 1px ${f.primaryColor}, 0 8px 20px -8px ${f.primaryColor}` } : undefined}
                      >
                        <TeamChip id={f.id} size="sm" decorative />
                        <span className="display">{f.code}</span>
                      </button>
                    );
                  })}
                </div>
                <LiveXIPitch team={xiTeam} />
              </motion.div>
            </motion.div>
          )}
          {drawer && drawer !== 'xi' && (
            <motion.div
              className="fixed inset-0 z-40 bg-black/45 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawer(null)}
            >
              <motion.aside
                role="dialog"
                aria-label={drawerTitle}
                className={`liquid-glass scroll-thin absolute overflow-y-auto rounded-[24px] p-4 ${
                  isLeftDrawer ? 'left-2' : 'right-2'
                }`}
                style={{
                  width: 'min(94vw, 400px)',
                  top: 'max(0.5rem, env(safe-area-inset-top))',
                  bottom: 'max(0.5rem, env(safe-area-inset-bottom))',
                  ...(isLeftDrawer
                    ? { left: 'max(0.5rem, env(safe-area-inset-left))' }
                    : { right: 'max(0.5rem, env(safe-area-inset-right))' }),
                }}
                initial={{ x: isLeftDrawer ? '-105%' : '105%' }}
                animate={{ x: 0 }}
                exit={{ x: isLeftDrawer ? '-105%' : '105%' }}
                transition={{ type: 'spring', stiffness: 340, damping: 32 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="display text-xl font-bold uppercase tracking-wide text-gold">{drawerTitle}</h2>
                  <button
                    className="min-h-9 rounded-lg border border-line px-3 text-xs font-semibold hover:bg-white/10"
                    onClick={() => setDrawer(null)}
                  >
                    Close
                  </button>
                </div>

                {drawer === 'lots' && (
                  <CategorySchedule pool={pool} lotIndex={lotIndex} sales={sales} unsoldIds={unsoldIds} />
                )}

                {drawer === 'teams' && (
                  <FranchiseBoard franchises={franchises} userId={userId} holderId={holderId} />
                )}

                {drawer === 'squad' && (
                  <div className="space-y-3">
                    <PurseMeter team={team} />
                    <section className="glass rounded-2xl p-3" aria-label="Squad targets">
                      <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Role targets</h3>
                      <SquadMatrix team={team} wrap />
                    </section>
                    <section className="glass rounded-2xl p-3">
                      <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Your squad · {team.squad.length}/{MAX_SQUAD}</h3>
                      <SquadList squad={team.squad} />
                    </section>
                  </div>
                )}

                {drawer === 'bids' && (
                  <div className="space-y-4">
                    <section>
                      <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Bids on this lot</h3>
                      <BidHistory bids={bids} />
                    </section>
                    <section>
                      <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Live ticker</h3>
                      <Ticker ticker={ticker} franchises={franchises} sales={sales} />
                    </section>
                    <section>
                      <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Recent room activity</h3>
                      <ul className="space-y-1 text-xs">
                        {ticker.slice(-14).reverse().map((line, i) => (
                          <li key={`${i}-${line}`} className="rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-text/90">
                            {line}
                          </li>
                        ))}
                      </ul>
                    </section>
                    {sales.length > 0 && (
                      <section>
                        <h3 className="display mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Top buys so far</h3>
                        <ul className="space-y-1">
                          {sales.slice().sort((a, b) => b.price - a.price).slice(0, 6).map((s) => (
                            <li key={s.playerId} className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2 py-1.5 text-xs">
                              <span className="flex min-w-0 items-center gap-2">
                                <TeamChip id={s.team} size="sm" decorative />
                                <span className="truncate">{s.name}</span>
                              </span>
                              <span className="num shrink-0 font-bold text-gold">{formatMoney(s.price)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                )}
              </motion.aside>
            </motion.div>
          )}
        </AnimatePresence>

        {confirmSim && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="End the rest of the auction">
            <div className="w-full max-w-sm rounded-2xl border border-line bg-panel p-5 shadow-2xl">
              <h2 className="display text-2xl font-bold">End the rest of the auction?</h2>
              <p className="mt-2 text-sm text-muted">
                The nine AI franchises finish all remaining lots between themselves. You make no more bids, and any gaps in your squad are filled from unsold players at ₹30 L each.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button autoFocus className="min-h-12 rounded-xl border border-line font-semibold" onClick={() => setConfirmSim(false)}>Keep bidding</button>
                <button
                  className="display min-h-12 rounded-xl bg-gold text-lg font-bold uppercase tracking-wider text-ink"
                  onClick={() => {
                    setConfirmSim(false);
                    simulateRest();
                  }}
                >
                  Finish auction
                </button>
              </div>
            </div>
          </div>
        )}

        {credits && <Credits onClose={() => setCredits(false)} />}
      </div>
    </MotionConfig>
  );
}
