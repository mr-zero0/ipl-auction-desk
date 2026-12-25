'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { AwardCard, BestXI, ChampionBanner, Leaderboard } from '@/components/season/Awards';
import Bracket from '@/components/season/Bracket';
import { Manhattan, OverTable, WagonWheel, Worm, type ChartInnings } from '@/components/season/Charts';
import FixtureList from '@/components/season/FixtureList';
import { BallStrip, CommentaryFeed, Scoreboard } from '@/components/season/Live';
import MatchControls, { BowlerPicker, IntentControl } from '@/components/season/MatchControls';
import { NextMatchCard, PreMatchFacts } from '@/components/season/MatchPreview';
import Scorecard from '@/components/season/Scorecard';
import StandingsTable from '@/components/season/StandingsTable';
import TossCard, { type TossView } from '@/components/season/TossCard';
import type { InningsView, IntentOption, PlaySpeed } from '@/components/season/types';
import XIPicker from '@/components/season/XIPicker';
import {
  AWARDS, BEST_XI, BOWLER_OPTIONS, BRACKET_DONE, BRACKET_PARTIAL, CHAMPION_SQUAD, COMMENTARY, FIXTURES, INNINGS, LIVE, LIVE_INNINGS,
  RUN_LEADERS, STANDINGS, TOP_FOUR, USER_ID, WICKET_LEADERS, bestEleven, squadView,
} from './mock';

const INTENTS: IntentOption[] = [
  { id: 'auto', label: 'Auto', hint: 'The batters read the game themselves.' },
  { id: 'defend', label: 'Defend', hint: 'Protect wickets: fewer risks, fewer boundaries.' },
  { id: 'normal', label: 'Normal', hint: 'Play each ball on its merits.' },
  { id: 'attack', label: 'Attack', hint: 'Go hard: more boundaries, more wickets.' },
];

const chart = (innings: InningsView[]): ChartInnings[] =>
  innings.map((inn) => ({ teamId: inn.battingId, label: inn.label, balls: inn.score.balls, overs: inn.overs, fallOfWickets: inn.fallOfWickets }));

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="display mb-3 border-b border-line pb-1 text-xl font-semibold uppercase tracking-widest text-gold">{title}</h2>
      {children}
    </section>
  );
}

/** Every presentational piece of the season and match centre on mock data, in every state. */
export default function SeasonLab() {
  const squad = useMemo(() => squadView(USER_ID), []);
  const best = useMemo(() => bestEleven(USER_ID), []);
  const [xi, setXi] = useState(best);
  const [toss, setToss] = useState<TossView | null>(null);
  const [speed, setSpeed] = useState<PlaySpeed>(1);
  const [playing, setPlaying] = useState(false);
  const [intent, setIntent] = useState('auto');
  const [log, setLog] = useState('Nothing pressed yet.');

  const picked = xi.map((id) => squad.find((p) => p.id === id)).filter((p) => !!p);
  const counts = {
    overseas: picked.filter((p) => p.isOverseas).length,
    keepers: picked.filter((p) => p.role === 'WK').length,
    bowlers: picked.filter((p) => p.bowl >= 40).length,
  };
  const problems = [
    xi.length !== 11 ? `Pick eleven players (you have ${xi.length}).` : '',
    counts.overseas > 4 ? `At most 4 overseas players (you have ${counts.overseas}).` : '',
    counts.keepers < 1 ? 'Pick a wicketkeeper.' : '',
    counts.bowlers < 5 ? `Pick at least 5 bowling options (you have ${counts.bowlers}).` : '',
  ].filter(Boolean);

  const done = FIXTURES.filter((f) => f.status === 'done');
  const upcoming = FIXTURES.filter((f) => f.status === 'upcoming');
  const next = upcoming.find((f) => f.involvesUser) ?? upcoming[0];

  return (
    <main className="mx-auto max-w-6xl px-3 pb-24 pt-6 sm:px-6">
      <p className="display text-sm font-semibold uppercase tracking-[0.3em] text-gold">Lab · mock data</p>
      <h1 className="display text-4xl font-bold sm:text-5xl">Season and match centre parts</h1>
      <p className="mt-1 text-sm text-muted" role="status">Last action: {log}</p>

      <Block title="Next match and pre-match">
        <div className="grid gap-4 lg:grid-cols-2">
          <NextMatchCard
            fixture={next}
            venue={{
              name: next.venueName, slug: next.venueSlug, city: next.city, pitch: 'A true surface with short square boundaries: sides batting first average 189 here.',
              facts: [{ label: 'Avg first innings', value: '189' }, { label: 'Chasing sides win', value: '54%' }, { label: 'Wickets to pace', value: '68%' }, { label: 'Boundaries', value: '70 / 64 m' }],
            }}
          >
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setLog('Play match')} className="display min-h-12 flex-1 rounded-xl bg-gold px-4 text-lg font-bold uppercase tracking-wider text-ink">Play this match</button>
              <button type="button" onClick={() => setLog('Simulate match')} className="min-h-12 flex-1 rounded-xl border border-line px-4 font-semibold">Simulate it</button>
            </div>
          </NextMatchCard>
          <PreMatchFacts
            homeId={next.homeId ?? 'mi'} awayId={next.awayId ?? 'csk'}
            headToHead={{ played: 1, homeWins: 1, awayWins: 0, last: 'Mumbai Indians won by 22 runs' }}
            form={{ [next.homeId ?? 'mi']: ['W', 'L', 'W', 'W', 'T'], [next.awayId ?? 'csk']: ['L', 'L', 'W'] }}
            position={{ [next.homeId ?? 'mi']: 2, [next.awayId ?? 'csk']: 7 }}
          />
        </div>
      </Block>

      <Block title="Points table: full, compact, loading">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="glass rounded-2xl p-3"><StandingsTable rows={STANDINGS} userId={USER_ID} /></div>
          <div className="space-y-4">
            <div className="glass rounded-2xl p-3"><StandingsTable rows={STANDINGS} userId={USER_ID} compact /></div>
            <div className="glass rounded-2xl p-3"><StandingsTable rows={undefined} userId={USER_ID} /></div>
          </div>
        </div>
      </Block>

      <Block title="Fixtures and results: results, upcoming, empty, loading">
        <div className="grid gap-4 lg:grid-cols-2">
          <FixtureList fixtures={done.slice(-4).reverse()} userId={USER_ID} onOpen={(id) => setLog(`Open scorecard ${id}`)} />
          <div className="space-y-4">
            <FixtureList fixtures={upcoming.slice(0, 3)} userId={USER_ID} long />
            <FixtureList fixtures={[]} userId={USER_ID} emptyText="No results yet: the season starts with the first match." />
            <FixtureList fixtures={undefined} userId={USER_ID} />
          </div>
        </div>
      </Block>

      <Block title="Live: scoreboard, balls, commentary, controls">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <Scoreboard live={LIVE} />
            <MatchControls
              playing={playing} speed={speed}
              onTogglePlay={() => { setPlaying((p) => !p); setLog('Toggle auto-play'); }}
              onNextBall={() => setLog('Next ball')} onNextOver={() => setLog('Next over')} onSpeed={setSpeed}
              onFinishInnings={() => setLog('Sim innings')} onFinishMatch={() => setLog('Sim match')}
            />
            <IntentControl options={INTENTS} value={intent} onChange={setIntent} />
            <BowlerPicker over={13} options={BOWLER_OPTIONS} onPick={(id) => setLog(`Bowler ${id}`)} onAuto={() => setLog('Captain decides')} />
          </div>
          <div className="space-y-3">
            <div className="glass rounded-2xl p-3">
              <h3 className="display mb-2 text-sm font-semibold uppercase tracking-widest text-muted">Commentary</h3>
              <CommentaryFeed lines={COMMENTARY.slice(0, 30)} className="max-h-96" />
            </div>
            <CommentaryFeed lines={[]} />
            <BallStrip balls={[]} label="Empty over" slots={6} />
          </div>
        </div>
      </Block>

      <Block title="Playing eleven">
        <div className="glass rounded-2xl p-3 sm:p-4">
          <XIPicker squad={squad} xi={xi} problems={problems} counts={counts} onChange={setXi} onReset={() => setXi(best)} />
        </div>
      </Block>

      <Block title="Toss">
        <TossCard
          userTeamId={USER_ID} opponentId="csk" userCalls toss={toss} hint="Chasing sides have won 54% of matches at this ground."
          onFlip={(call) => setToss({ coin: 'heads', call: call ?? 'tails', userWon: (call ?? 'tails') === 'heads', decision: (call ?? 'tails') === 'heads' ? null : 'bat' })}
          onDecide={(decision) => setToss((t) => (t ? { ...t, decision } : t))}
          onStart={() => { setLog('Start the match'); setToss(null); }}
        />
      </Block>

      <Block title="Scorecard: complete, in progress, loading, empty">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="glass rounded-2xl p-3 sm:p-4"><Scorecard innings={INNINGS} initial={0} /></div>
          <div className="space-y-4">
            <div className="glass rounded-2xl p-3 sm:p-4"><Scorecard innings={LIVE_INNINGS} /></div>
            <Scorecard innings={[]} />
            <Scorecard innings={undefined} />
          </div>
        </div>
      </Block>

      <Block title="Worm, Manhattan, wagon wheel">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="glass rounded-2xl p-3 sm:p-4"><h3 className="display mb-2 text-lg font-semibold">Worm</h3><Worm innings={chart(INNINGS)} /></div>
          <div className="glass rounded-2xl p-3 sm:p-4"><h3 className="display mb-2 text-lg font-semibold">Manhattan</h3><Manhattan innings={chart(INNINGS)} /></div>
          <div className="glass rounded-2xl p-3 sm:p-4"><h3 className="display mb-2 text-lg font-semibold">Wagon wheel</h3><WagonWheel shots={INNINGS[0].wagon} title="Mumbai Indians wagon wheel" /></div>
          <div className="space-y-4">
            <OverTable innings={chart(INNINGS)} />
            <Worm innings={[]} />
            <WagonWheel shots={[]} />
          </div>
        </div>
      </Block>

      <Block title="Playoff bracket: league still on, under way, complete">
        <div className="space-y-6">
          <Bracket fixtures={{}} userId={USER_ID} topFour={TOP_FOUR} />
          <Bracket fixtures={BRACKET_PARTIAL} userId={USER_ID} />
          <Bracket fixtures={BRACKET_DONE} userId={USER_ID} onOpen={(id) => setLog(`Open scorecard ${id}`)} />
        </div>
      </Block>

      <Block title="Awards, leaders, champions">
        <div className="grid gap-3 md:grid-cols-3">{AWARDS.map((award) => <AwardCard key={award.title} award={award} />)}</div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Leaderboard title="Most runs" tone="orange" rows={RUN_LEADERS} unit="runs" />
          <Leaderboard title="Most wickets" tone="purple" rows={WICKET_LEADERS} unit="wkts" />
          <Leaderboard title="Most valuable" tone="gold" rows={[]} unit="pts" />
        </div>
        <div className="glass mt-4 rounded-2xl p-3"><h3 className="display mb-2 text-sm font-semibold uppercase tracking-widest text-muted">Team of the season</h3><BestXI rows={BEST_XI} /></div>
        <div className="mt-4">
          <ChampionBanner championId={BRACKET_DONE.FINAL.result?.winnerId ?? 'mi'} runnerUpId={TOP_FOUR[0]} finalText="Won the final by 4 wickets" userId={USER_ID} squad={CHAMPION_SQUAD} />
        </div>
      </Block>
    </main>
  );
}
