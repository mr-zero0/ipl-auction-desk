'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AwardCard, BestXI, ChampionBanner, Leaderboard } from '@/components/season/Awards';
import Bracket from '@/components/season/Bracket';
import { Manhattan, OverTable, WagonWheel, Worm, type ChartInnings } from '@/components/season/Charts';
import FixtureList, { fixtureTitle } from '@/components/season/FixtureList';
import {
  awards, bestXI, championOf, fixtureView, fixtureViews, formOf, headToHead, isComplete, leaders, matchesBeforeUser,
  nextFixture, playedCount, squadRefs, standings, teamSummary, venueFacts, type SeasonTeam,
} from '@/components/season/league';
import { bowlerOptions, inningsViews, liveView, xiProblemText } from '@/components/season/adapt';
import { CommentaryFeed, Scoreboard } from '@/components/season/Live';
import MatchControls, { BowlerPicker, IntentControl } from '@/components/season/MatchControls';
import { NextMatchCard, PreMatchFacts } from '@/components/season/MatchPreview';
import { currentInnings, eligibleBowlers, isInningsBreak, validateXI } from '@/components/season/match-api';
import Scorecard from '@/components/season/Scorecard';
import StandingsTable from '@/components/season/StandingsTable';
import TossCard from '@/components/season/TossCard';
import type { FixtureView, InningsView, IntentOption, PlaySpeed, SquadPlayerView } from '@/components/season/types';
import XIPicker from '@/components/season/XIPicker';
import type { StadiumView } from '@/components/stadium/types';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { assetFile, useManifest } from '@/lib/assets';
import { audio } from '@/lib/audio';
import { playerKey } from '@/lib/slug';
import { useGame } from '@/store/game';
import { useSeason } from '@/store/season';

const Stadium3D = dynamic(() => import('@/components/stadium/Stadium3D'), {
  ssr: false,
  loading: () => (
    <div className="flex aspect-[4/3] max-h-[54dvh] w-full items-center justify-center rounded-2xl bg-[#0b1322] text-sm text-muted sm:aspect-video">
      Loading 3D ground…
    </div>
  ),
});
const Credits = dynamic(() => import('@/components/Credits'), { ssr: false });

const INTENTS: IntentOption[] = [
  { id: 'auto', label: 'Auto', hint: 'The batters read the game themselves.' },
  { id: 'defend', label: 'Defend', hint: 'Protect wickets: fewer risks, fewer boundaries.' },
  { id: 'normal', label: 'Normal', hint: 'Play each ball on its merits.' },
  { id: 'attack', label: 'Attack', hint: 'Go hard: more boundaries, more wickets.' },
];

const BALL_DELAY_MS: Record<string, number> = { 1: 1400, 2: 650, 4: 240, max: 55 };
const MATCH_SAMPLES = ['stadium-ambience', 'crowd-cheer', 'crowd-roar-big', 'crowd-groan', 'bat-hit', 'stumps'];

type HubTab = 'overview' | 'fixtures' | 'table' | 'stats' | 'playoffs';

class StadiumBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex aspect-[4/3] w-full items-center justify-center rounded-2xl border border-line bg-[#0b1322] px-6 text-center text-sm text-muted sm:aspect-video">
          The 3D ground could not be opened on this device. Match commentary and scorecards continue normally.
        </div>
      );
    }
    return this.props.children;
  }
}

const toChart = (innings: InningsView[]): ChartInnings[] =>
  innings.map((inn) => ({ teamId: inn.battingId, label: inn.label, balls: inn.score.balls, overs: inn.overs, fallOfWickets: inn.fallOfWickets }));

function useMatchAudio(active: boolean, muted: boolean) {
  useEffect(() => {
    audio.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    if (!active) return;
    void audio.preload(MATCH_SAMPLES);
    audio.loop('stadium-ambience', true, { gain: 0.35 });
    return () => {
      audio.loop('stadium-ambience', false);
    };
  }, [active]);
}

function MatchCentre({ teams }: { teams: SeasonTeam[] }) {
  const {
    season, view, activeFixtureId, activeMatch, pendingXI, tossView, wagonByInnings, overChips, recentChips, commentary,
    lastTrackedBall, playing, speed, intent, chooseBowlers,
    setPendingXI, resetXI, flipToss, decideUserToss, startLiveMatch, stepBall, stepOver, finishCurrentInnings,
    finishCurrentMatch, setIntent, pickBowler, setPlaying, setSpeed, setChooseBowlers, backToHub,
  } = useSeason();
  const muted = useGame((s) => s.muted);
  const toggleMuted = useGame((s) => s.toggleMuted);
  const [stadiumView, setStadiumView] = useState<StadiumView>('broadcast');
  const [night, setNight] = useState(true);
  const [showWagon, setShowWagon] = useState(false);
  const [liveTab, setLiveTab] = useState<'feed' | 'card' | 'charts'>('feed');

  useMatchAudio(view === 'live' && activeMatch?.status === 'live', muted);

  useEffect(() => {
    if (view !== 'live' || !playing || !activeMatch || activeMatch.status !== 'live') return;
    const delay = BALL_DELAY_MS[String(speed)] ?? 1000;
    const timer = setInterval(() => {
      const ok = stepBall();
      if (!ok) setPlaying(false);
    }, delay);
    return () => clearInterval(timer);
  }, [view, playing, speed, activeMatch, stepBall, setPlaying]);

  if (!season || !activeFixtureId) return null;
  const fixture = season.fixtures.find((f) => f.id === activeFixtureId);
  if (!fixture || !fixture.homeId || !fixture.awayId) return null;
  const fv = fixtureView(season, fixture, activeMatch?.status === 'live' ? fixture.id : null);
  const vFacts = venueFacts(fixture.venueId);
  const userTeam = teams.find((t) => t.id === season.userId);
  const isUserMatch = fixture.homeId === season.userId || fixture.awayId === season.userId;
  const opponentId = fixture.homeId === season.userId ? fixture.awayId : fixture.homeId;
  const userCalls = fixture.awayId === season.userId;

  if (view === 'prematch') {
    const squad: SquadPlayerView[] = (userTeam?.squad ?? []).map((p) => {
      const line = season.stats[p.id];
      const parts = [line?.runs ? `${line.runs} runs` : '', line?.wickets ? `${line.wickets} wkts` : ''].filter(Boolean);
      return {
        id: p.id, name: p.name, key: playerKey(p), role: p.role, bowlingType: p.bowlingType, isOverseas: p.isOverseas,
        bat: p.bat, bowl: p.bowl, note: parts.join(' · ') || undefined,
      };
    });
    const problems = userTeam ? xiProblemText(validateXI(userTeam.squad, pendingXI)) : [];
    const picked = pendingXI.map((id) => squad.find((p) => p.id === id)).filter((p): p is SquadPlayerView => !!p);
    const counts = {
      overseas: picked.filter((p) => p.isOverseas).length,
      keepers: picked.filter((p) => p.role === 'WK').length,
      bowlers: picked.filter((p) => p.bowl >= 40).length,
    };
    const table = standings(season);
    const pos = Object.fromEntries(table.map((r, i) => [r.teamId, i + 1]));
    const hint = vFacts ? `${vFacts.pitch}` : undefined;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button onClick={backToHub} className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-white/5">← Back to hub</button>
          <p className="display text-sm font-semibold uppercase tracking-[0.25em] text-gold">{fixtureTitle(fv)}</p>
        </div>

        <NextMatchCard fixture={fv} venue={vFacts} eyebrow="Pre-match" />

        <PreMatchFacts
          homeId={fixture.homeId}
          awayId={fixture.awayId}
          headToHead={headToHead(season, fixture.homeId, fixture.awayId)}
          form={{ [fixture.homeId]: formOf(season, fixture.homeId), [fixture.awayId]: formOf(season, fixture.awayId) }}
          position={pos}
        />

        {isUserMatch && !tossView && (
          <div className="glass rounded-2xl p-3 sm:p-4">
            <XIPicker squad={squad} xi={pendingXI} problems={problems} counts={counts} onChange={setPendingXI} onReset={resetXI} />
          </div>
        )}

        {isUserMatch && problems.length === 0 && (
          <TossCard
            userTeamId={season.userId}
            opponentId={opponentId}
            userCalls={userCalls}
            toss={tossView}
            hint={hint}
            onFlip={flipToss}
            onDecide={decideUserToss}
            onStart={startLiveMatch}
          />
        )}

        {!isUserMatch && (
          <div className="glass flex flex-wrap items-center justify-center gap-3 rounded-2xl p-5">
            <button onClick={() => { flipToss(null); startLiveMatch(); }} className="display min-h-12 rounded-xl bg-gold px-6 text-lg font-bold uppercase text-ink">Watch live ball by ball</button>
            <button onClick={() => useSeason.getState().simulateOne(fixture.id)} className="min-h-12 rounded-xl border border-line px-6 font-semibold">Quick simulate</button>
          </div>
        )}
      </div>
    );
  }

  if (!activeMatch) return null;
  const live = liveView(activeMatch, { over: overChips, recent: recentChips });
  const inn = currentInnings(activeMatch);
  const inningsList = inningsViews(activeMatch, wagonByInnings);
  const needsBowler =
    activeMatch.status === 'live' && chooseBowlers && !!inn && !inn.closed && inn.bowler < 0 &&
    activeMatch.userSide !== null && inn.bowling === activeMatch.userSide;
  const isUserBatting = activeMatch.userSide !== null && !!inn && inn.batting === activeMatch.userSide;
  const breakNow = isInningsBreak(activeMatch);
  const done = activeMatch.status === 'complete';
  const activeWagon = inn ? wagonByInnings[inn.no - 1] ?? [] : wagonByInnings[0] ?? [];
  const ballSpeed = speed === 'max' ? 4 : speed;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={backToHub} className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-white/5">← Season hub</button>
        <div className="flex items-center gap-2">
          <span className="display text-sm font-semibold uppercase tracking-widest text-gold">{fixtureTitle(fv)}</span>
          <button onClick={toggleMuted} className="min-h-10 rounded-xl border border-line px-3 text-xs font-semibold" aria-pressed={muted}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
        </div>
      </div>

      {done && activeMatch.result && (
        <section className="glass rounded-2xl border border-gold/50 p-4 text-center">
          <p className="display text-xs font-semibold uppercase tracking-[0.25em] text-gold">Match complete</p>
          <h2 className="display mt-1 text-3xl font-bold">{activeMatch.result.text}</h2>
          <p className="mt-1 text-sm text-muted">Player of the match: {activeMatch.result.playerOfTheMatch.name} ({activeMatch.result.playerOfTheMatch.line})</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button onClick={backToHub} className="display min-h-12 rounded-xl bg-gold px-6 text-lg font-bold uppercase text-ink">Continue season</button>
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="stage relative overflow-hidden rounded-2xl">
            <StadiumBoundary>
              <Stadium3D
                className="aspect-[4/3] max-h-[52dvh] w-full sm:aspect-video"
                venueSlug={fixture.venueId}
                ball={done ? null : lastTrackedBall}
                speed={ballSpeed}
                view={stadiumView}
                night={night}
                wagon={showWagon ? activeWagon : undefined}
              />
            </StadiumBoundary>
            <div className="absolute inset-x-2 top-2 flex flex-nowrap justify-end gap-1 overflow-x-auto sm:gap-1.5">
              {(['broadcast', 'side', 'top'] as StadiumView[]).map((v) => (
                <button
                  key={v}
                  onClick={() => setStadiumView(v)}
                  className={`min-h-8 shrink-0 rounded-lg border px-2 text-[11px] font-semibold backdrop-blur-md sm:px-2.5 sm:text-xs ${stadiumView === v ? 'border-gold bg-gold text-ink' : 'border-white/20 bg-black/55 text-text'}`}
                >
                  {v}
                </button>
              ))}
              <button onClick={() => setNight((n) => !n)} className="min-h-8 shrink-0 rounded-lg border border-white/20 bg-black/55 px-2 text-[11px] font-semibold backdrop-blur-md sm:px-2.5 sm:text-xs">
                {night ? 'Night' : 'Day'}
              </button>
              <button onClick={() => setShowWagon((w) => !w)} className={`min-h-8 shrink-0 rounded-lg border px-2 text-[11px] font-semibold backdrop-blur-md sm:px-2.5 sm:text-xs ${showWagon ? 'border-gold bg-gold text-ink' : 'border-white/20 bg-black/55 text-text'}`}>
                Wagon
              </button>
            </div>
          </div>

          {live && <Scoreboard live={live} />}

          {!done && (
            <div className="glass space-y-3 rounded-2xl p-3">
              {breakNow && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-gold/15 px-3 py-2 text-sm">
                  <span>Innings complete. Ready for the chase?</span>
                  <button onClick={() => stepBall()} className="display min-h-10 rounded-lg bg-gold px-4 font-bold uppercase text-ink">Start next innings</button>
                </div>
              )}
              <MatchControls
                playing={playing}
                speed={speed}
                disabled={needsBowler}
                onTogglePlay={() => setPlaying(!playing)}
                onNextBall={() => { audio.unlock(); stepBall(); }}
                onNextOver={() => { audio.unlock(); stepOver(); }}
                onSpeed={(sp: PlaySpeed) => setSpeed(sp)}
                onFinishInnings={finishCurrentInnings}
                onFinishMatch={finishCurrentMatch}
              />
              {isUserBatting && <IntentControl options={INTENTS} value={intent} onChange={(v) => setIntent(v as typeof intent)} />}
              {activeMatch.userSide !== null && (
                <label className="flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" checked={chooseBowlers} onChange={(e) => setChooseBowlers(e.target.checked)} className="h-4 w-4 accent-[#e8b84b]" />
                  Choose the bowler myself at the start of each over
                </label>
              )}
            </div>
          )}

          {needsBowler && inn && (
            <BowlerPicker
              over={inn.overs.length + 1}
              options={bowlerOptions(eligibleBowlers(activeMatch))}
              onPick={(id) => pickBowler(id)}
              onAuto={() => pickBowler('auto')}
            />
          )}
        </div>

        <aside className="glass flex min-h-0 flex-col rounded-2xl p-3">
          <div className="mb-3 flex gap-1 rounded-xl border border-line p-0.5" role="tablist">
            {([['feed', 'Commentary'], ['card', 'Scorecard'], ['charts', 'Charts']] as const).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={liveTab === id}
                onClick={() => setLiveTab(id)}
                className={`display min-h-10 flex-1 rounded-[10px] text-sm font-semibold uppercase ${liveTab === id ? 'bg-white/20 text-text' : 'text-muted hover:bg-white/5'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {liveTab === 'feed' && <CommentaryFeed lines={commentary} className="max-h-[70dvh]" />}
          {liveTab === 'card' && <div className="scroll-thin max-h-[70dvh] overflow-y-auto"><Scorecard innings={inningsList} /></div>}
          {liveTab === 'charts' && (
            <div className="scroll-thin max-h-[70dvh] space-y-4 overflow-y-auto">
              <div><h3 className="display mb-1 text-sm font-semibold uppercase text-muted">Worm</h3><Worm innings={toChart(inningsList)} /></div>
              <div><h3 className="display mb-1 text-sm font-semibold uppercase text-muted">Manhattan</h3><Manhattan innings={toChart(inningsList)} /></div>
              <div><h3 className="display mb-1 text-sm font-semibold uppercase text-muted">Wagon wheel</h3><WagonWheel shots={activeWagon} /></div>
              <OverTable innings={toChart(inningsList)} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Hub({ teams, onCredits }: { teams: SeasonTeam[]; onCredits: () => void }) {
  const iplLogo = assetFile(useManifest(), 'logos', 'ipl', 'img');
  const {
    season, view, selectedScorecardId, busy, progress, error,
    simulateBatch, simulateOne, openMatch, openScorecard, backToHub, clearError,
  } = useSeason();
  const reset = useGame((s) => s.reset);
  const goTo = useGame((s) => s.goTo);
  const [tab, setTab] = useState<HubTab>('overview');
  const [fixtureFilter, setFixtureFilter] = useState<'all' | 'mine' | 'done' | 'upcoming'>('all');

  const table = useMemo(() => (season ? standings(season) : []), [season]);
  const allFixtures = useMemo(() => (season ? fixtureViews(season) : []), [season]);
  const playoffMap = useMemo(() => {
    const out: Partial<Record<'Q1' | 'ELIM' | 'Q2' | 'FINAL', FixtureView>> = {};
    for (const f of allFixtures) if (f.stage !== 'LEAGUE') out[f.stage] = f;
    return out;
  }, [allFixtures]);

  if (!season) return null;
  const done = isComplete(season);
  const next = nextFixture(season);
  const nextView = next ? fixtureView(season, next) : null;
  const nextVenue = next ? venueFacts(next.venueId) : undefined;
  const beforeUser = matchesBeforeUser(season);
  const champion = championOf(season);
  const seasonAwards = awards(season);
  const topFour = table.slice(0, 4).map((r) => r.teamId);
  const played = playedCount(season);
  const total = season.fixtures.length;
  const userSummary = teamSummary(season, season.userId, (id) => FRANCHISE_BY_ID[id]?.code ?? id.toUpperCase());

  if (view === 'scorecard' && selectedScorecardId) {
    const f = season.fixtures.find((x) => x.id === selectedScorecardId);
    const r = season.results[selectedScorecardId];
    if (f && r) {
      const fv = fixtureView(season, f);
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button onClick={backToHub} className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-white/5">← Back to season hub</button>
            <span className="display text-sm font-semibold uppercase tracking-widest text-gold">{fixtureTitle(fv)}</span>
          </div>
          <section className="glass rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted">{fv.venueName}{fv.city ? `, ${fv.city}` : ''}</p>
            <h2 className="display mt-1 text-3xl font-bold">{r.text}</h2>
            <p className="mt-1 text-sm text-muted">{r.toss} · Player of the match: {r.potm.name} ({r.potm.line})</p>
          </section>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className="glass rounded-2xl p-3 sm:p-4"><Scorecard innings={r.innings} /></div>
            <div className="space-y-4">
              <div className="glass rounded-2xl p-3 sm:p-4"><h3 className="display mb-2 text-lg font-semibold">Worm</h3><Worm innings={toChart(r.innings)} /></div>
              <div className="glass rounded-2xl p-3 sm:p-4"><h3 className="display mb-2 text-lg font-semibold">Manhattan</h3><Manhattan innings={toChart(r.innings)} /></div>
              <div className="glass rounded-2xl p-3 sm:p-4"><OverTable innings={toChart(r.innings)} /></div>
              {r.innings.some((i) => i.wagon.length > 0) && (
                <div className="glass rounded-2xl p-3 sm:p-4">
                  <h3 className="display mb-2 text-lg font-semibold">Wagon wheel</h3>
                  <WagonWheel shots={r.innings[0].wagon} />
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }
  }

  const filteredFixtures = allFixtures.filter((f) => {
    if (fixtureFilter === 'mine') return f.involvesUser;
    if (fixtureFilter === 'done') return f.status === 'done';
    if (fixtureFilter === 'upcoming') return f.status === 'upcoming';
    return true;
  });

  const tabs: Array<[HubTab, string]> = [
    ['overview', 'Overview'],
    ['fixtures', 'Fixtures'],
    ['table', 'Points table'],
    ['stats', 'Stats & awards'],
    ['playoffs', 'Playoffs'],
  ];

  return (
    <div className="space-y-5 pb-28">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {iplLogo && (
              // eslint-disable-next-line @next/next/no-img-element -- local vector competition emblem
              <img src={iplLogo} alt="Indian Premier League" className="h-5 w-auto rounded bg-white/95 px-1.5 py-0.5 object-contain" />
            )}
            <p className="display text-sm font-semibold uppercase tracking-[0.3em] text-gold">
              {done ? 'Season complete' : `Match ${played} of ${total}`} · {FRANCHISE_BY_ID[season.userId]?.name}
            </p>
          </div>
          <h1 className="display text-4xl font-bold leading-none sm:text-6xl">
            {done && champion ? `${FRANCHISE_BY_ID[champion.championId]?.name} are champions` : 'The season'}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => goTo('squads')} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-white/5">Squads</button>
          <button onClick={onCredits} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-white/5">Credits</button>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-stop/50 bg-stop/10 px-4 py-3 text-sm">
          <span>{error}</span>
          <button onClick={clearError} className="min-h-9 rounded-lg border border-line px-3 font-semibold">Dismiss</button>
        </div>
      )}

      {busy && (
        <div role="status" className="glass flex items-center gap-3 rounded-2xl p-4">
          <div className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-white/20 border-t-gold" aria-hidden />
          <p className="text-sm">
            Simulating matches ball by ball{progress ? `… ${progress.played} / ${progress.total}` : '…'}
          </p>
        </div>
      )}

      <nav aria-label="Season sections" className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-white/[0.03] p-1">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-current={tab === id ? 'page' : undefined}
            className={`display min-h-11 shrink-0 rounded-xl px-4 text-base font-semibold uppercase tracking-wide ${tab === id ? 'bg-gold text-ink' : 'text-muted hover:bg-white/5 hover:text-text'}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <div className="space-y-5">
          {done && champion && (
            <ChampionBanner
              championId={champion.championId}
              runnerUpId={champion.runnerUpId}
              finalText={champion.text}
              userId={season.userId}
              squad={squadRefs(season, teams.find((t) => t.id === champion.championId) ?? teams[0])}
            />
          )}

          {done && (
            <section className="glass rounded-2xl p-4">
              <p className="display text-xs font-semibold uppercase tracking-widest text-gold">Your campaign</p>
              <p className="display mt-1 text-2xl font-bold">{userSummary.outcome}</p>
              <p className="mt-1 text-sm text-muted">
                {userSummary.won} won, {userSummary.lost} lost · NRR {userSummary.nrr >= 0 ? '+' : ''}{userSummary.nrr.toFixed(3)}
                {userSummary.highest ? ` · Highest ${userSummary.highest}` : ''}
              </p>
            </section>
          )}

          {!done && next && nextView && (
            <NextMatchCard fixture={nextView} venue={nextVenue}>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy}
                  onClick={() => openMatch(next.id)}
                  className="display min-h-12 flex-1 rounded-xl bg-gold px-4 text-lg font-bold uppercase tracking-wider text-ink disabled:opacity-50"
                >
                  {nextView.involvesUser ? 'Play this match' : 'Watch this match'}
                </button>
                <button
                  disabled={busy}
                  onClick={() => simulateOne(next.id)}
                  className="min-h-12 flex-1 rounded-xl border border-line px-4 font-semibold hover:bg-white/5 disabled:opacity-50"
                >
                  Simulate match
                </button>
                {beforeUser !== null && beforeUser > 0 && (
                  <button
                    disabled={busy}
                    onClick={() => simulateBatch('user')}
                    className="min-h-12 rounded-xl border border-gold/60 bg-gold/10 px-4 text-sm font-semibold text-gold disabled:opacity-50"
                  >
                    Sim to my next ({beforeUser})
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => simulateBatch('end')}
                  className="min-h-12 rounded-xl border border-line px-4 text-sm font-semibold text-muted hover:text-text disabled:opacity-50"
                >
                  Simulate rest
                </button>
              </div>
            </NextMatchCard>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section className="glass rounded-2xl p-3">
              <h2 className="display mb-2 text-sm font-semibold uppercase tracking-widest text-muted">Points table</h2>
              <StandingsTable rows={table} userId={season.userId} compact />
            </section>
            <section className="space-y-2">
              <h2 className="display text-sm font-semibold uppercase tracking-widest text-muted">Recent results</h2>
              <FixtureList
                fixtures={allFixtures.filter((f) => f.status === 'done').slice(-4).reverse()}
                userId={season.userId}
                onOpen={openScorecard}
                emptyText="No matches played yet. Play or simulate the opener above."
              />
            </section>
          </div>

          {seasonAwards.length > 0 && (
            <section className="grid gap-3 md:grid-cols-3">
              {seasonAwards.map((a) => <AwardCard key={a.title} award={a} />)}
            </section>
          )}
        </div>
      )}

      {tab === 'fixtures' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {([['all', 'All'], ['mine', 'My team'], ['upcoming', 'Upcoming'], ['done', 'Results']] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setFixtureFilter(id)}
                className={`min-h-10 rounded-xl border px-3 text-sm font-semibold ${fixtureFilter === id ? 'border-gold bg-gold text-ink' : 'border-line hover:bg-white/5'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <FixtureList
            fixtures={filteredFixtures}
            userId={season.userId}
            long
            onOpen={openScorecard}
            emptyText="No fixtures match this filter."
          />
        </div>
      )}

      {tab === 'table' && (
        <section className="glass rounded-2xl p-3 sm:p-4">
          <StandingsTable rows={table} userId={season.userId} />
        </section>
      )}

      {tab === 'stats' && (
        <div className="space-y-4">
          {seasonAwards.length > 0 && (
            <section className="grid gap-3 md:grid-cols-3">
              {seasonAwards.map((a) => <AwardCard key={a.title} award={a} />)}
            </section>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            <Leaderboard title="Most runs" tone="orange" rows={leaders(season, 'runs', 8)} unit="runs" />
            <Leaderboard title="Most wickets" tone="purple" rows={leaders(season, 'wickets', 8)} unit="wkts" />
            <Leaderboard title="Most valuable" tone="gold" rows={leaders(season, 'points', 8)} unit="pts" />
          </div>
          <section className="glass rounded-2xl p-3 sm:p-4">
            <h2 className="display mb-2 text-sm font-semibold uppercase tracking-widest text-muted">Team of the season</h2>
            <BestXI rows={done ? bestXI(season) : []} />
          </section>
        </div>
      )}

      {tab === 'playoffs' && (
        <div className="space-y-4">
          <Bracket fixtures={playoffMap} userId={season.userId} topFour={topFour} onOpen={openScorecard} />
          {!done && next && next.stage !== 'LEAGUE' && next.homeId && next.awayId && (
            <div className="flex justify-center">
              <button onClick={() => openMatch(next.id)} className="display min-h-12 rounded-xl bg-gold px-6 text-lg font-bold uppercase text-ink">
                Play {fixtureTitle(fixtureView(season, next))}
              </button>
            </div>
          )}
        </div>
      )}

      <div
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink/90 p-3 backdrop-blur-xl"
        style={{
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <p className="hidden flex-1 text-sm text-muted sm:block">
            {done ? 'Season complete. Your full scorecard archive and awards are above.' : `Progress saved automatically (${played}/${total} played).`}
          </p>
          {!done && (
            <button disabled={busy} onClick={() => simulateBatch('end')} className="min-h-12 flex-1 rounded-xl border border-gold/60 bg-gold/10 px-4 font-semibold text-gold disabled:opacity-50 sm:flex-none">
              Simulate rest
            </button>
          )}
          <button onClick={reset} className={`display min-h-12 flex-1 rounded-xl px-6 text-lg font-bold uppercase sm:flex-none ${done ? 'bg-gold text-ink' : 'border border-line text-text'}`}>
            New auction
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SeasonScreen() {
  const auction = useGame((s) => s.auction);
  const seasonMode = useGame((s) => s.seasonMode) ?? 'manual';
  const reset = useGame((s) => s.reset);
  const season = useSeason((s) => s.season);
  const view = useSeason((s) => s.view);
  const restore = useSeason((s) => s.restore);
  const [credits, setCredits] = useState(false);

  const teams = useMemo<SeasonTeam[]>(() => {
    if (!auction) return [];
    return auction.franchises.map((f) => ({
      id: f.id,
      name: FRANCHISE_BY_ID[f.id]?.name ?? f.id,
      code: FRANCHISE_BY_ID[f.id]?.code ?? f.id.toUpperCase(),
      squad: f.squad,
    }));
  }, [auction]);

  useEffect(() => {
    if (!auction || teams.length === 0) return;
    if (season && season.seed === auction.seed) return;
    restore(teams, auction.userId, auction.seed, seasonMode);
  }, [auction, teams, season, seasonMode, restore]);

  if (!auction) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="display text-3xl font-bold">No season in progress</h1>
        <p className="text-sm text-muted">Finish an auction first so the ten squads are locked in.</p>
        <button onClick={reset} className="display min-h-12 rounded-xl bg-gold px-6 text-lg font-bold uppercase text-ink">Back to the start</button>
      </main>
    );
  }

  if (!season || season.seed !== auction.seed) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-gold" aria-hidden />
        <p className="display text-2xl font-semibold">Preparing the 74-match schedule…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[1440px] overflow-x-clip px-3 pt-4 sm:px-6 sm:pt-6">
      {view === 'prematch' || view === 'live' ? (
        <MatchCentre teams={teams} />
      ) : (
        <Hub teams={teams} onCredits={() => setCredits(true)} />
      )}
      {credits && <Credits onClose={() => setCredits(false)} />}
    </main>
  );
}
