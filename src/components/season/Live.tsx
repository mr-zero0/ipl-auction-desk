'use client';

import PlayerPhoto from '@/components/media/PlayerPhoto';
import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { economyText, oversText, runRate, strikeRateText } from './format';
import type { BallChip, BallKind, CommentaryLine, LiveView } from './types';

const CHIP: Record<BallKind, string> = {
  dot: 'bg-white/10 text-muted',
  run: 'bg-white/20 text-text',
  four: 'bg-[#338ced] text-white',
  six: 'bg-gold text-ink',
  wicket: 'bg-stop text-ink',
  extra: 'border border-white/30 text-muted',
};

/** Balls as the scorer writes them: the over in progress, or the last six. */
export function BallStrip({ balls, label, slots = 0 }: { balls: BallChip[]; label: string; slots?: number }) {
  const blanks = Math.max(0, slots - balls.length);
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label={label}>
      {balls.map((ball) => (
        <li
          key={ball.id} title={ball.title}
          className={`num flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-sm font-bold ${CHIP[ball.kind]}`}
        >
          <span aria-hidden>{ball.label}</span>
          <span className="sr-only">{ball.title}</span>
        </li>
      ))}
      {Array.from({ length: blanks }, (_, i) => (
        <li key={`blank-${i}`} aria-hidden className="h-8 w-8 rounded-full border border-dashed border-white/15" />
      ))}
      {balls.length === 0 && blanks === 0 && <li className="text-xs text-muted">No balls yet</li>}
    </ol>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-widest text-muted">{label}</p>
      <p className="num truncate text-lg font-semibold leading-tight">{value}</p>
    </div>
  );
}

/** Broadcast scoreboard for the innings in progress. */
export function Scoreboard({ live }: { live: LiveView }) {
  const batting = FRANCHISE_BY_ID[live.battingId];
  const bowling = FRANCHISE_BY_ID[live.bowlingId];
  const { score, target } = live;
  const ballsLeft = Math.max(0, live.maxBalls - score.balls);
  const need = target !== undefined ? Math.max(0, target - score.runs) : null;
  const required = need !== null && ballsLeft > 0 ? (need / ballsLeft) * 6 : null;
  const projected = target === undefined && score.balls >= 6 ? Math.round((score.runs / score.balls) * live.maxBalls) : null;

  return (
    <section aria-label="Scoreboard" className="lower-third @container overflow-hidden rounded-2xl">
      <div className="flex items-center gap-3 px-3 py-2.5" style={{ borderLeft: `4px solid ${batting?.primaryColor ?? '#e8b84b'}` }}>
        <TeamCrest teamId={live.battingId} className="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <p className="text-[10px] uppercase tracking-widest text-muted">{live.inningsLabel} · {batting?.code} batting v {bowling?.code}</p>
          <p className="num flex items-baseline gap-2 leading-none" aria-live="off">
            <span className="text-4xl font-bold sm:text-5xl">{score.runs}/{score.wickets}</span>
            <span className="text-base text-muted">{oversText(score.balls)} / {live.maxBalls / 6} ov</span>
          </p>
        </div>
        {live.freeHit && <span className="display rounded bg-warn px-2 py-0.5 text-sm font-bold uppercase tracking-wider text-ink">Free hit</span>}
      </div>

      <div className="grid grid-cols-3 gap-3 border-t border-line px-3 py-2 sm:grid-cols-4">
        <Stat label="Run rate" value={runRate(score.runs, score.balls).toFixed(2)} />
        {need !== null ? (
          <>
            <Stat label="Need" value={need === 0 ? 'Done' : `${need} off ${ballsLeft}`} />
            <Stat label="Required" value={required !== null ? required.toFixed(2) : '–'} />
            <div className="hidden sm:block"><Stat label="Target" value={String(target)} /></div>
          </>
        ) : (
          <>
            <Stat label="Projected" value={projected !== null ? String(projected) : '–'} />
            <Stat label="Balls left" value={String(ballsLeft)} />
            <div className="hidden sm:block"><Stat label="Overs left" value={oversText(ballsLeft)} /></div>
          </>
        )}
      </div>

      <div className="grid gap-x-4 border-t border-line px-3 py-2 @xl:grid-cols-2">
        <ul className="space-y-1">
          {live.batters.map((b) => (
            <li key={b.id} className="flex items-center gap-2">
              <PlayerPhoto player={b} className="h-9 w-9 rounded-full" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {b.name}{b.onStrike && <span className="text-gold" aria-label="on strike"> *</span>}
              </span>
              <span className="num text-lg font-bold">{b.runs}</span>
              <span className="num w-9 text-sm text-muted">({b.balls})</span>
              <span className="num hidden w-24 text-right text-xs text-muted @sm:block @xl:hidden @3xl:block">{b.fours}x4 {b.sixes}x6 · {strikeRateText(b.runs, b.balls)}</span>
            </li>
          ))}
          {live.batters.length === 0 && <li className="py-2 text-sm text-muted">The batters are walking out.</li>}
        </ul>
        <div className="mt-2 border-t border-line pt-2 @xl:mt-0 @xl:border-l @xl:border-t-0 @xl:pl-4 @xl:pt-0">
          {live.bowler ? (
            <p className="flex items-center gap-2">
              <PlayerPhoto player={live.bowler} className="h-9 w-9 rounded-full" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{live.bowler.name}</span>
              <span className="num text-lg font-bold">{live.bowler.wickets}/{live.bowler.runs}</span>
              <span className="num text-sm text-muted">({oversText(live.bowler.balls)})</span>
              <span className="num hidden text-xs text-muted @sm:block @xl:hidden @3xl:block">econ {economyText(live.bowler.runs, live.bowler.balls)}</span>
            </p>
          ) : (
            <p className="py-2 text-sm text-muted">The captain is choosing the next bowler.</p>
          )}
          <p className="mt-1 text-xs text-muted">Partnership {live.partnership.runs} ({live.partnership.balls})</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-widest text-muted">This over</span>
          <BallStrip balls={live.thisOver} label="This over" slots={6} />
        </div>
        {live.lastSix.length > 0 && live.thisOver.length < 3 && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-widest text-muted">Last six</span>
            <BallStrip balls={live.lastSix} label="Last six balls" />
          </div>
        )}
      </div>
    </section>
  );
}

const HEADLINE: Partial<Record<BallKind, string>> = {
  four: 'bg-[#338ced] text-white',
  six: 'bg-gold text-ink',
  wicket: 'bg-stop text-ink',
  extra: 'bg-white/15 text-text',
};

/** Ball-by-ball commentary, newest first. */
export function CommentaryFeed({ lines, className = '' }: { lines: CommentaryLine[]; className?: string }) {
  if (lines.length === 0) {
    return <p className={`rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted ${className}`}>Commentary starts with the first ball.</p>;
  }
  return (
    <ol role="log" aria-label="Commentary, newest first" aria-live="polite" className={`scroll-thin space-y-1.5 overflow-y-auto pr-1 ${className}`}>
      {lines.map((line) => (
        <li key={line.id} className={`flex gap-2.5 rounded-lg px-2 py-1.5 text-sm ${line.kind === 'wicket' ? 'bg-stop/10' : line.kind === 'six' || line.kind === 'four' ? 'bg-white/[0.06]' : ''}`}>
          <span className="num w-9 shrink-0 pt-0.5 text-right text-sm font-semibold text-muted">{line.over}</span>
          <span className="min-w-0">
            {line.headline && (
              <span className={`display mr-1.5 inline-block rounded px-1.5 text-xs font-bold uppercase tracking-wider ${HEADLINE[line.kind] ?? 'bg-white/15 text-text'}`}>{line.headline}</span>
            )}
            {line.text}
          </span>
        </li>
      ))}
    </ol>
  );
}
