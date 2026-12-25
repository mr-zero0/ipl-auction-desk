'use client';

import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { oversText } from './format';
import { STAGE_LABEL, type FixtureView, type ScoreLine } from './types';

export function fixtureTitle(f: Pick<FixtureView, 'stage' | 'number'>): string {
  return f.stage === 'LEAGUE' ? `Match ${f.number}` : STAGE_LABEL[f.stage];
}

/** One side of a fixture: crest, name and, once it has batted, its score. */
export function TeamLine({ teamId, hint, score, dim = false, long = false }: { teamId: string | null; hint?: string; score?: ScoreLine; dim?: boolean; long?: boolean }) {
  const team = teamId ? FRANCHISE_BY_ID[teamId] : undefined;
  return (
    <span className={`flex items-center gap-2 ${dim ? 'opacity-55' : ''}`}>
      {team && teamId ? (
        <TeamCrest teamId={teamId} className="h-7 w-7" />
      ) : (
        <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-dashed border-line text-xs text-muted">?</span>
      )}
      <span className="display min-w-0 flex-1 truncate text-lg font-semibold leading-tight">
        {team ? (long ? team.name : team.code) : <span className="text-base font-medium text-muted">{hint ?? 'To be decided'}</span>}
      </span>
      {score && (
        <span className="num shrink-0 text-lg font-semibold">
          {score.runs}/{score.wickets} <span className="text-sm font-normal text-muted">({oversText(score.balls)})</span>
        </span>
      )}
    </span>
  );
}

function Row({ fixture, userId, onOpen, long }: { fixture: FixtureView; userId: string; onOpen?: (id: string) => void; long: boolean }) {
  const { result } = fixture;
  const mine = fixture.involvesUser;
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-widest text-muted">
        <span className="flex items-center gap-2">
          <span className={fixture.stage === 'LEAGUE' ? '' : 'font-semibold text-gold'}>{fixtureTitle(fixture)}</span>
          {mine && <span className="rounded bg-gold px-1 text-[10px] font-bold tracking-wider text-ink">You</span>}
          {fixture.status === 'live' && <span className="rounded bg-stop px-1 text-[10px] font-bold tracking-wider text-ink">Live</span>}
        </span>
        <span className="truncate normal-case tracking-normal">{fixture.city || fixture.venueName}</span>
      </span>
      <span className="mt-1.5 block space-y-1">
        <TeamLine teamId={fixture.homeId} hint={fixture.homeHint} long={long} score={result && fixture.homeId ? result.scores[fixture.homeId] : undefined} dim={!!result?.winnerId && result.winnerId !== fixture.homeId} />
        <TeamLine teamId={fixture.awayId} hint={fixture.awayHint} long={long} score={result && fixture.awayId ? result.scores[fixture.awayId] : undefined} dim={!!result?.winnerId && result.winnerId !== fixture.awayId} />
      </span>
      {result && (
        <span className="mt-1.5 flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate">{result.text}</span>
          {onOpen && <span aria-hidden className="shrink-0 text-xs font-semibold text-gold">Scorecard →</span>}
        </span>
      )}
    </>
  );
  const frame = 'block w-full rounded-xl border bg-white/[0.04] p-3 text-left';
  const style = { borderColor: mine ? `${FRANCHISE_BY_ID[userId]?.primaryColor ?? '#e8b84b'}aa` : 'rgba(255,255,255,0.08)' };
  if (result && onOpen) {
    return (
      <button type="button" onClick={() => onOpen(fixture.id)} className={`${frame} transition-colors hover:bg-white/[0.08]`} style={style} aria-label={`${fixtureTitle(fixture)}: ${result.text}. Open the scorecard.`}>
        {body}
      </button>
    );
  }
  return <div className={frame} style={style}>{body}</div>;
}

interface FixtureListProps {
  /** Undefined while loading. */
  fixtures: FixtureView[] | undefined;
  userId: string;
  onOpen?: (fixtureId: string) => void;
  emptyText?: string;
  /** Full team names instead of codes: for wide, single-column lists. */
  long?: boolean;
  columns?: boolean;
}

export default function FixtureList({ fixtures, userId, onOpen, emptyText = 'Nothing to show here yet.', long = false, columns = false }: FixtureListProps) {
  if (!fixtures) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading fixtures">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-white/5 motion-reduce:animate-none" />)}
      </div>
    );
  }
  if (fixtures.length === 0) return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{emptyText}</p>;
  return (
    <ul className={columns ? 'grid gap-2 sm:grid-cols-2' : 'space-y-2'}>
      {fixtures.map((f) => <li key={f.id}><Row fixture={f} userId={userId} onOpen={onOpen} long={long} /></li>)}
    </ul>
  );
}
