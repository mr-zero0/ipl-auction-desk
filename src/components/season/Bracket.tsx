'use client';

import { FRANCHISE_BY_ID } from '@/data/franchises';
import { TeamLine } from './FixtureList';
import { STAGE_LABEL, type FixtureView, type StageId } from './types';

type PlayoffStage = Exclude<StageId, 'LEAGUE'>;

const NOTE: Record<PlayoffStage, string> = {
  Q1: 'Winner goes to the Final, loser to Qualifier 2',
  ELIM: 'Winner goes to Qualifier 2, loser is out',
  Q2: 'Winner goes to the Final',
  FINAL: 'Winner lifts the trophy',
};

const HINT: Record<PlayoffStage, [string, string]> = {
  Q1: ['1st in the table', '2nd in the table'],
  ELIM: ['3rd in the table', '4th in the table'],
  Q2: ['Loser of Qualifier 1', 'Winner of the Eliminator'],
  FINAL: ['Winner of Qualifier 1', 'Winner of Qualifier 2'],
};

function Tie({ stage, fixture, userId, onOpen, provisional }: { stage: PlayoffStage; fixture?: FixtureView; userId: string; onOpen?: (id: string) => void; provisional?: [string | null, string | null] }) {
  const result = fixture?.result;
  const homeId = fixture?.homeId ?? null;
  const awayId = fixture?.awayId ?? null;
  const mine = !!fixture?.involvesUser;
  const hint = (i: 0 | 1) => {
    const likely = provisional?.[i];
    return likely && !fixture ? `${HINT[stage][i]} (now ${FRANCHISE_BY_ID[likely]?.code ?? likely})` : HINT[stage][i];
  };
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className={`display text-base font-semibold uppercase tracking-widest ${stage === 'FINAL' ? 'text-gold' : 'text-muted'}`}>{STAGE_LABEL[stage]}</span>
        {fixture?.status === 'live' && <span className="rounded bg-stop px-1 text-[10px] font-bold uppercase tracking-wider text-ink">Live</span>}
        {mine && <span className="rounded bg-gold px-1 text-[10px] font-bold uppercase tracking-wider text-ink">You</span>}
      </span>
      <span className="mt-2 block space-y-1.5">
        <TeamLine teamId={homeId} hint={fixture?.homeHint ?? hint(0)} long score={result && homeId ? result.scores[homeId] : undefined} dim={!!result?.winnerId && result.winnerId !== homeId} />
        <TeamLine teamId={awayId} hint={fixture?.awayHint ?? hint(1)} long score={result && awayId ? result.scores[awayId] : undefined} dim={!!result?.winnerId && result.winnerId !== awayId} />
      </span>
      <span className="mt-2 block text-xs text-muted">{result ? result.text : NOTE[stage]}</span>
      {fixture && !result && fixture.venueName && <span className="block text-xs text-muted">{fixture.venueName}</span>}
    </>
  );
  const frame = `block w-full rounded-2xl border p-3 text-left ${stage === 'FINAL' ? 'glass' : 'bg-white/[0.04]'}`;
  const style = { borderColor: mine ? `${FRANCHISE_BY_ID[userId]?.primaryColor ?? '#e8b84b'}aa` : stage === 'FINAL' ? 'rgba(232,184,75,0.5)' : 'rgba(255,255,255,0.1)' };
  if (fixture && result && onOpen) {
    return (
      <button type="button" onClick={() => onOpen(fixture.id)} className={`${frame} transition-colors hover:bg-white/[0.08]`} style={style} aria-label={`${STAGE_LABEL[stage]}: ${result.text}. Open the scorecard.`}>
        {body}
      </button>
    );
  }
  return <div className={frame} style={style}>{body}</div>;
}

interface BracketProps {
  fixtures: Partial<Record<PlayoffStage, FixtureView>>;
  userId: string;
  /** Current top four, shown as the likely line-up while the league is still on. */
  topFour?: string[];
  onOpen?: (fixtureId: string) => void;
}

/** The four playoff ties in the order they are played, left to right on a wide screen. */
export default function Bracket({ fixtures, userId, topFour, onOpen }: BracketProps) {
  const seed = (i: number) => topFour?.[i] ?? null;
  return (
    <div className="grid gap-3 md:grid-cols-3 md:items-center">
      <div className="space-y-3">
        <Tie stage="Q1" fixture={fixtures.Q1} userId={userId} onOpen={onOpen} provisional={[seed(0), seed(1)]} />
        <Tie stage="ELIM" fixture={fixtures.ELIM} userId={userId} onOpen={onOpen} provisional={[seed(2), seed(3)]} />
      </div>
      <Tie stage="Q2" fixture={fixtures.Q2} userId={userId} onOpen={onOpen} />
      <Tie stage="FINAL" fixture={fixtures.FINAL} userId={userId} onOpen={onOpen} />
    </div>
  );
}
