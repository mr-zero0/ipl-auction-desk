'use client';

import PlayerPhoto from '@/components/media/PlayerPhoto';
import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import type { AwardView, BestXIRow, LeaderRow, PersonRef } from './types';

const TONE: Record<AwardView['tone'], string> = { orange: '#fb923c', purple: '#c084fc', gold: '#e8b84b' };

export function AwardCard({ award }: { award: AwardView }) {
  const team = FRANCHISE_BY_ID[award.player.teamId];
  return (
    <article className="glass flex items-center gap-3 overflow-hidden rounded-2xl p-3" style={{ borderTop: `3px solid ${TONE[award.tone]}` }}>
      <PlayerPhoto player={award.player} className="h-24 w-20 rounded-xl" />
      <div className="min-w-0">
        <p className="display flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-muted">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: TONE[award.tone] }} />
          {award.title}
        </p>
        <p className="display mt-0.5 truncate text-2xl font-bold leading-tight">{award.player.name}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
          <TeamCrest teamId={award.player.teamId} className="h-5 w-5" />
          <span className="truncate">{team?.name}</span>
        </p>
        <p className="num mt-1 text-base font-semibold">{award.line}</p>
      </div>
    </article>
  );
}

export function BestXI({ rows }: { rows: BestXIRow[] }) {
  if (rows.length === 0) return <p className="py-4 text-center text-sm text-muted">The team of the season is named after the final.</p>;
  return (
    <ol className="grid gap-1.5 sm:grid-cols-2">
      {rows.map((p, i) => (
        <li key={p.id} className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-2 py-1.5">
          <span className="num w-5 text-center text-sm font-bold text-muted">{i + 1}</span>
          <PlayerPhoto player={p} className="h-10 w-10 rounded-full" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{p.name}</span>
            <span className="flex items-center gap-1 text-xs text-muted"><TeamCrest teamId={p.teamId} className="h-4 w-4" />{FRANCHISE_BY_ID[p.teamId]?.code} · {p.role}</span>
          </span>
          <span className="num shrink-0 text-sm text-muted">{p.line}</span>
        </li>
      ))}
    </ol>
  );
}

/** Ranked list for the stats tab: most runs, most wickets, most valuable. */
export function Leaderboard({ title, tone, rows, unit, emptyText }: { title: string; tone: AwardView['tone']; rows: LeaderRow[] | undefined; unit: string; emptyText?: string }) {
  return (
    <section className="glass rounded-2xl p-3" style={{ borderTop: `3px solid ${TONE[tone]}` }}>
      <h3 className="display text-sm font-semibold uppercase tracking-widest text-muted">{title}</h3>
      {!rows && (
        <div className="mt-2 space-y-2" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-white/5 motion-reduce:animate-none" />)}
        </div>
      )}
      {rows && rows.length === 0 && <p className="py-6 text-center text-sm text-muted">{emptyText ?? 'Nobody on the board yet.'}</p>}
      {rows && rows.length > 0 && (
        <ol className="mt-2 space-y-1">
          {rows.map((p, i) => (
            <li key={p.id} className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${i === 0 ? 'bg-white/[0.08]' : ''}`}>
              <span className="num w-5 text-center text-sm font-bold text-muted">{i + 1}</span>
              <PlayerPhoto player={p} className={i === 0 ? 'h-12 w-12 rounded-full' : 'h-9 w-9 rounded-full'} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{p.name}</span>
                <span className="flex items-center gap-1 text-xs text-muted"><TeamCrest teamId={p.teamId} className="h-4 w-4" /><span className="truncate">{FRANCHISE_BY_ID[p.teamId]?.code} · {p.detail}</span></span>
              </span>
              <span className="num shrink-0 text-right">
                <span className={`font-bold ${i === 0 ? 'text-2xl' : 'text-lg'}`}>{p.value}</span>
                <span className="ml-1 text-xs text-muted">{unit}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

interface ChampionBannerProps {
  championId: string;
  runnerUpId: string;
  /** "won by 6 wickets with 4 balls left" style line from the final. */
  finalText: string;
  userId: string;
  squad: PersonRef[];
}

/** The trophy presentation: champions, how the final went, and the squad that did it. */
export function ChampionBanner({ championId, runnerUpId, finalText, userId, squad }: ChampionBannerProps) {
  const champion = FRANCHISE_BY_ID[championId];
  const runnerUp = FRANCHISE_BY_ID[runnerUpId];
  return (
    <section
      aria-label="Champions"
      className="overflow-hidden rounded-3xl border p-5 text-center sm:p-8"
      style={{ borderColor: champion?.primaryColor, background: `radial-gradient(120% 130% at 50% 0%, ${champion?.primaryColor ?? '#e8b84b'}66, rgba(6,10,19,0.2) 70%)` }}
    >
      <svg viewBox="0 0 64 64" className="mx-auto h-16 w-16" aria-hidden="true">
        <path d="M20 8h24v14c0 8-5 14-12 14S20 30 20 22z" fill="#e8b84b" />
        <path d="M20 12h-8c0 9 3 14 9 15M44 12h8c0 9-3 14-9 15" fill="none" stroke="#e8b84b" strokeWidth="3" strokeLinecap="round" />
        <path d="M29 36h6v8h-6zM22 44h20l3 10H19z" fill="#b8892b" />
        <path d="M25 12c0 6 1 11 4 14" fill="none" stroke="#fff3c9" strokeWidth="2" strokeLinecap="round" opacity=".8" />
      </svg>
      <p className="display mt-2 text-sm font-semibold uppercase tracking-[0.3em] text-gold">Champions</p>
      <h2 className="display mt-1 flex flex-wrap items-center justify-center gap-3 text-4xl font-bold leading-none sm:text-6xl">
        <TeamCrest teamId={championId} className="h-14 w-14 sm:h-20 sm:w-20" />
        {champion?.name}
      </h2>
      <p className="mt-3 text-base text-muted">{finalText}{runnerUp ? ` · runners-up: ${runnerUp.name}` : ''}</p>
      <p className="mt-1 text-base font-semibold">
        {championId === userId ? 'Your squad went all the way. That is how you run an auction.' : runnerUpId === userId ? 'So close: your side fell at the last step.' : ''}
      </p>
      {squad.length > 0 && (
        <ul className="mt-5 flex flex-wrap justify-center gap-x-3 gap-y-3" aria-label="Champion squad">
          {squad.map((p) => (
            <li key={p.id} className="w-16 text-center">
              <PlayerPhoto player={p} className="h-16 w-16 rounded-full ring-2 ring-white/20" />
              <span className="mt-1 block truncate text-[11px] leading-tight text-muted">{p.name.split(' ').slice(-1)[0]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
