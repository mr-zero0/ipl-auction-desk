'use client';

import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import dynamic from 'next/dynamic';
import { memo, useState } from 'react';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { currentReserve, formatCr, formatMoney, isSquadValid, MAX_OVERSEAS, roleCounts, STARTING_PURSE } from '@/lib/rules';
import type { Franchise, Player } from '@/lib/types';
import { useGame } from '@/store/game';
import PlayerPhoto, { VenuePhoto } from './media/PlayerPhoto';
import { statCells } from './media/player-facts';
import { OverseasMark, ROLE_ORDER, roleText, TeamChip } from './ui';

const Credits = dynamic(() => import('./Credits'), { ssr: false });

const ROLE_HEADING: Record<Player['role'], string> = { WK: 'Wicketkeepers', BAT: 'Batters', AR: 'All-rounders', BOWL: 'Bowlers' };
/** Matches plus the two figures that say most about the player's role. */
const ROW_STAT_CELLS = 3;

const SquadRow = memo(function SquadRow({ player }: { player: Player }) {
  const figures = statCells(player, ROW_STAT_CELLS).map((cell) => `${cell.label} ${cell.value}`).join(' · ');
  return (
    <li className="flex items-center gap-3 rounded-xl bg-white/[0.045] py-1.5 pl-1.5 pr-3 transition-colors hover:bg-white/[0.08]">
      <span aria-hidden className="flex shrink-0">
        <PlayerPhoto player={player} className="h-11 w-11 rounded-lg" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {player.name}
          {player.isOverseas && <OverseasMark />}
        </span>
        <span className="block truncate text-xs text-muted">
          {roleText(player)} · {player.country}
          <span className="num hidden sm:inline"> · {figures}</span>
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="num block text-sm font-semibold">{formatMoney(player.soldPrice ?? 0)}</span>
        {player.isOverseas && <span className="block text-[10px] font-semibold uppercase text-gold" aria-hidden>Overseas</span>}
      </span>
    </li>
  );
});

function SquadAudit({ team }: { team: Franchise }) {
  if (team.squad.length === 0) return <p className="py-2 text-sm text-muted">This franchise signed no one.</p>;
  const spent = STARTING_PURSE - team.purseRemaining;
  const dearest = team.squad.reduce((top, p) => ((p.soldPrice ?? 0) > (top.soldPrice ?? 0) ? p : top), team.squad[0]);
  return (
    <div className="space-y-3">
      <p className="num text-xs text-muted">
        Spent ₹{formatCr(spent)} Cr · average ₹{formatCr(spent / team.squad.length)} Cr a player · dearest {dearest.name} at {formatMoney(dearest.soldPrice ?? 0)}
      </p>
      {ROLE_ORDER.map((role) => {
        const players = team.squad.filter((p) => p.role === role).sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
        if (players.length === 0) return null;
        return (
          <section key={role} aria-label={`${ROLE_HEADING[role]}, ${players.length}`}>
            <h3 className="display mb-1 flex items-baseline gap-2 text-sm font-semibold uppercase text-muted">
              {ROLE_HEADING[role]}
              <span className="num text-xs">{players.length}</span>
            </h3>
            <ul className="space-y-1">
              {players.map((p) => <SquadRow key={p.id} player={p} />)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export default function SquadsScreen() {
  const auction = useGame((s) => s.auction);
  const startSeason = useGame((s) => s.startSeason);
  const reset = useGame((s) => s.reset);
  const [open, setOpen] = useState<Record<string, boolean>>(() => (auction?.userId ? { [auction.userId]: true } : {}));
  const [confirmNew, setConfirmNew] = useState(false);
  const [credits, setCredits] = useState(false);

  if (!auction) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="display text-3xl font-bold">No squads to show</h1>
        <p className="text-sm text-muted">Squads appear here once an auction has been held. Go back to the start to pick a franchise and open the hall.</p>
        <button onClick={reset} className="display min-h-12 rounded-xl bg-gold px-6 text-lg font-bold uppercase text-ink">Back to the start</button>
      </main>
    );
  }

  const teams = auction.franchises.slice().sort((a, b) => Number(b.id === auction.userId) - Number(a.id === auction.userId));
  const record = auction.sales.slice().sort((a, b) => b.price - a.price)[0];
  const allocatedToUser = auction.allocated.filter((a) => a.team === auction.userId);

  return (
    <MotionConfig reducedMotion="user">
    <main className="mx-auto max-w-6xl overflow-x-clip px-3 pb-56 pt-6 sm:px-6 sm:pb-36">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="display text-sm font-semibold uppercase tracking-[0.3em] text-gold">{auction.done ? 'Squads locked' : 'Auction in progress'}</p>
          <h1 className="display mt-1 text-4xl font-bold sm:text-6xl">The auction audit</h1>
        </div>
        <button onClick={() => setCredits(true)} className="min-h-11 shrink-0 rounded-xl border border-line px-3 text-sm font-semibold text-muted transition-colors hover:border-gold hover:text-gold">Credits</button>
      </div>
      {record ? (
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="glass rounded-xl p-3">
            <dt className="text-[10px] uppercase tracking-widest text-muted">Record buy</dt>
            <dd className="display mt-0.5 truncate text-xl font-bold text-gold">{record.name}</dd>
            <dd className="num text-xs text-muted">{formatMoney(record.price)} · {FRANCHISE_BY_ID[record.team]?.code}</dd>
          </div>
          <div className="glass rounded-xl p-3">
            <dt className="text-[10px] uppercase tracking-widest text-muted">Total spend</dt>
            <dd className="num mt-0.5 text-2xl font-bold">₹{formatCr(auction.sales.reduce((sum, s) => sum + s.price, 0))} Cr</dd>
            <dd className="text-xs text-muted">across 10 franchises</dd>
          </div>
          <div className="glass rounded-xl p-3">
            <dt className="text-[10px] uppercase tracking-widest text-muted">Sold / Unsold</dt>
            <dd className="num mt-0.5 text-2xl font-bold">{auction.sales.length} <span className="text-base text-muted">/ {auction.unsold.length}</span></dd>
            <dd className="text-xs text-muted">{auction.allocated.length} floor-filled</dd>
          </div>
          <div className="glass rounded-xl p-3">
            <dt className="text-[10px] uppercase tracking-widest text-muted">Compliant squads</dt>
            <dd className="num mt-0.5 text-2xl font-bold text-go">
              {teams.filter((t) => isSquadValid(t) && currentReserve(t.squad.length) === 0).length}/{teams.length}
            </dd>
            <dd className="text-xs text-muted">ready for season</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-2 text-muted">No player has been sold under the hammer yet.</p>
      )}
      {allocatedToUser.length > 0 && (
        <p className="glass mt-3 rounded-xl p-3 text-sm">
          Your squad was short of the minimum, so {allocatedToUser.length} unsold player{allocatedToUser.length === 1 ? ' was' : 's were'} added
          at ₹30 L each: {allocatedToUser.map((a) => a.name).join(', ')}.
        </p>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          onClick={() => {
            const allOpen = teams.every((t) => open[t.id]);
            const next: Record<string, boolean> = {};
            if (!allOpen) for (const t of teams) next[t.id] = true;
            setOpen(next);
          }}
          className="min-h-10 rounded-xl border border-line px-3 text-xs font-semibold text-muted hover:text-text"
        >
          {teams.every((t) => open[t.id]) ? 'Collapse all teams' : 'Expand all teams'}
        </button>
      </div>

      <div className="mt-3 grid items-start gap-3 md:grid-cols-2">
        {teams.map((f) => {
          const profile = FRANCHISE_BY_ID[f.id];
          const c = roleCounts(f.squad);
          const valid = isSquadValid(f) && currentReserve(f.squad.length) === 0;
          const expanded = !!open[f.id];
          return (
            <section key={f.id} className="glass overflow-hidden rounded-2xl transition-colors" style={{ borderColor: f.id === auction.userId ? f.primaryColor : undefined }}>
              <button
                className="relative flex min-h-18 w-full items-center gap-2 overflow-hidden p-2.5 text-left sm:gap-3 sm:p-3"
                onClick={() => setOpen((prev) => ({ ...prev, [f.id]: !prev[f.id] }))}
                aria-expanded={expanded}
              >
                {profile && (
                  <span aria-hidden className="pointer-events-none absolute inset-0">
                    <VenuePhoto venueSlug={profile.venueSlug} name={profile.venueName} className="h-full w-full opacity-22" />
                    <span className="absolute inset-0" style={{ background: `linear-gradient(100deg, rgba(8,13,26,.95) 28%, rgba(8,13,26,.76) 72%, ${f.primaryColor}45 100%)` }} />
                  </span>
                )}
                <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: f.primaryColor }} />
                <span className="relative pl-1 sm:hidden"><TeamChip id={f.id} size="md" decorative /></span>
                <span className="relative hidden pl-1 sm:block"><TeamChip id={f.id} size="lg" decorative /></span>
                <span className="relative min-w-0 flex-1">
                  <span className="display block truncate text-base font-bold leading-tight sm:text-lg">
                    {f.name}{f.id === auction.userId && <span className="ml-1.5 text-xs text-gold sm:ml-2 sm:text-sm">Your team</span>}
                  </span>
                  <span className="num block truncate text-[11px] text-muted sm:text-xs">
                    {f.squad.length} · {f.overseasCount}/{MAX_OVERSEAS} OS · W{c.WK} B{c.BAT} A{c.AR} Bo{c.BOWL}
                  </span>
                </span>
                <span className="relative shrink-0 text-right">
                  <span className="num block text-sm font-bold sm:text-base">₹{formatCr(f.purseRemaining)} Cr</span>
                  <span className={`block text-[11px] font-semibold sm:text-xs ${valid ? 'text-go' : 'text-stop'}`}>{valid ? '✓ OK' : '✕ Short'}</span>
                </span>
                <span aria-hidden className={`relative ml-0.5 text-lg text-muted transition-transform sm:ml-1 ${expanded ? 'rotate-90 text-gold' : ''}`}>›</span>
              </button>
              <AnimatePresence initial={false}>
                {expanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="border-t border-line p-3"><SquadAudit team={f} /></div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </div>

      <div
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink/90 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-3 backdrop-blur-xl sm:px-4 sm:pt-4"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-stretch gap-2 sm:flex-nowrap sm:gap-3">
          {confirmNew ? (
            <div className="order-3 flex w-full items-center gap-2 sm:order-1 sm:w-auto" role="group" aria-label="Start a new auction">
              <button onClick={reset} className="min-h-11 flex-1 rounded-xl border border-stop/60 px-4 text-sm font-semibold text-stop sm:min-h-14 sm:flex-none">Discard these squads</button>
              <button onClick={() => setConfirmNew(false)} className="min-h-11 flex-1 rounded-xl border border-line px-4 text-sm font-semibold sm:min-h-14 sm:flex-none">Keep them</button>
            </div>
          ) : (
            <button onClick={() => setConfirmNew(true)} className="order-3 min-h-11 w-full rounded-xl border border-line px-5 text-sm font-semibold sm:order-1 sm:min-h-14 sm:w-auto sm:text-base">New auction</button>
          )}
          <button onClick={() => startSeason('auto')} className="order-2 min-h-14 min-w-0 flex-1 rounded-xl border border-gold/60 bg-gold/10 px-3 py-1.5 text-gold">
            <span className="display block text-lg font-bold uppercase leading-tight sm:text-xl">Simulate the season</span>
            <span className="block text-[11px] font-medium leading-snug text-text sm:text-xs">All 74 matches played for you, straight to the champion.</span>
          </button>
          <button onClick={() => startSeason('manual')} className="cta-shimmer order-1 min-h-14 min-w-0 flex-1 rounded-xl bg-gold px-3 py-1.5 text-ink transition hover:brightness-110 sm:order-3">
            <span className="display block text-lg font-bold uppercase leading-tight sm:text-xl">Play the season</span>
            <span className="block text-[11px] font-medium leading-snug sm:text-xs">Match by match: your XI, your toss, your tactics, every ball.</span>
          </button>
        </div>
      </div>

      {credits && <Credits onClose={() => setCredits(false)} />}
    </main>
    </MotionConfig>
  );
}
