'use client';

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { TrackedBall, WagonShot } from '@/components/stadium/types';
import { commentaryLine, chipOf, trackedBall, wagonShot } from '@/components/season/adapt';
import {
  SEASON_VERSION, createSeason, involves, isComplete, matchSetup, nextFixture, recordMatch, seasonContext, simulateFixture,
  type Fixture, type Season, type SeasonContext, type SeasonTeam,
} from '@/components/season/league';
import {
  autoXI, battingOrder, chooseBowler, createMatch, currentInnings, decideToss, finishMatch, nextBall, playInnings,
  playOver, setIntent as applyIntent, validateXI, type BallEvent, type CoinSide, type EngineIntent, type MatchState, type TossDecision,
} from '@/components/season/match-api';
import type { BallChip, CommentaryLine, PlaySpeed } from '@/components/season/types';
import type { TossView } from '@/components/season/TossCard';
import playersGenerated from '@/data/players.generated.json';
import profilesJson from '@/data/profiles.json';
import { audio } from '@/lib/audio';
import type { PlayerProfiles } from '@/lib/profile-types';
import { slug } from '@/lib/slug';
import type { SeasonWorkerMessage, SeasonWorkerRequest } from '@/worker/season.worker';

export type SeasonMode = 'manual' | 'auto';
export type SeasonView = 'hub' | 'prematch' | 'live' | 'scorecard';

const SEASON_SAVE_KEY = 'ipl-season-save-v1';
const PROFILES = profilesJson as unknown as PlayerProfiles;
const MAX_COMMENTARY = 160;

const BAT_HAND_BY_KEY: Record<string, 'R' | 'L'> = (() => {
  const out: Record<string, 'R' | 'L'> = {};
  const fields = (playersGenerated as { fields: string[]; players: Array<Array<string | number>> }).fields;
  const nameIdx = fields.indexOf('name');
  const batIdx = fields.indexOf('batting');
  if (nameIdx < 0 || batIdx < 0) return out;
  for (const row of (playersGenerated as { players: Array<Array<string | number>> }).players) {
    const hand = row[batIdx];
    if (hand === 'R' || hand === 'L') out[slug(String(row[nameIdx]))] = hand;
  }
  return out;
})();

const isRightHanded = (key: string | undefined): boolean => (key ? BAT_HAND_BY_KEY[key] !== 'L' : true);

interface SavedSeason {
  v: typeof SEASON_VERSION;
  mode: SeasonMode;
  season: Season;
}

function persistSeason(season: Season | null, mode: SeasonMode) {
  try {
    if (season) {
      const payload: SavedSeason = { v: SEASON_VERSION, mode, season };
      localStorage.setItem(SEASON_SAVE_KEY, JSON.stringify(payload));
    } else {
      localStorage.removeItem(SEASON_SAVE_KEY);
    }
  } catch (err) {
    console.warn('Could not save the season', err);
  }
}

export function readSavedSeason(): SavedSeason | null {
  try {
    const raw = localStorage.getItem(SEASON_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedSeason;
    if (!parsed || parsed.v !== SEASON_VERSION || !parsed.season?.fixtures?.length) return null;
    return { v: SEASON_VERSION, mode: parsed.mode === 'auto' ? 'auto' : 'manual', season: parsed.season };
  } catch {
    return null;
  }
}

export function hasSavedSeason(seed?: number): boolean {
  const saved = readSavedSeason();
  if (!saved) return false;
  return seed === undefined || saved.season.seed === seed;
}

export function clearSavedSeason() {
  persistSeason(null, 'manual');
}

function playBallAudio(event: BallEvent) {
  if (event.wicket) {
    const bowled = event.wicket.kind === 'bowled' || event.wicket.kind === 'hit wicket';
    if (bowled) audio.play('stumps', { gain: 0.9 });
    if (!audio.play('crowd-groan', { gain: 0.75 })) audio.play('crowd-cheer', { gain: 0.55 });
  } else if (event.runs.bat >= 6) {
    audio.play('bat-hit', { gain: 0.95 });
    audio.play('crowd-roar-big', { gain: 0.85 });
  } else if (event.runs.bat >= 4) {
    audio.play('bat-hit', { gain: 0.85 });
    audio.play('crowd-cheer', { gain: 0.7 });
  } else if (!event.extra && event.runs.bat > 0) {
    audio.play('bat-hit', { gain: 0.45 });
  }
}

function makeTossView(st: MatchState): TossView {
  const userWon = st.userSide !== null && st.toss.winner === st.userSide;
  const decision = st.toss.decision ? (st.toss.decision === 'bat' ? 'bat' : 'bowl') : null;
  return { coin: st.toss.coin, call: st.toss.call, userWon, decision };
}

function appendEvents(
  target: {
    activeFixtureId: string | null;
    activeMatch: MatchState | null;
    overChips: BallChip[];
    recentChips: BallChip[];
    commentary: CommentaryLine[];
    wagonByInnings: WagonShot[][];
    lastTrackedBall: TrackedBall | null;
    lastOverKey: string | null;
  },
  events: BallEvent[],
  playSound: boolean,
) {
  if (!events.length || !target.activeFixtureId || !target.activeMatch) return;
  const st = target.activeMatch;
  for (const e of events) {
    const overKey = `${e.innings}:${e.over}`;
    if (target.lastOverKey !== null && target.lastOverKey !== overKey) {
      target.overChips = [];
    }
    target.lastOverKey = overKey;
    const chip = chipOf(e);
    target.overChips.push(chip);
    target.recentChips.push(chip);
    if (target.recentChips.length > 18) target.recentChips = target.recentChips.slice(-18);
    target.commentary.unshift(commentaryLine(e));
    if (target.commentary.length > MAX_COMMENTARY) target.commentary.length = MAX_COMMENTARY;

    const inn = st.innings[e.innings - 1];
    const batter = inn ? st.teams[inn.batting].xi.find((p) => p.id === e.strikerId) : undefined;
    const rightHanded = isRightHanded(batter?.key);
    const shot = wagonShot(e, rightHanded);
    if (shot) {
      while (target.wagonByInnings.length < e.innings) target.wagonByInnings.push([]);
      target.wagonByInnings[e.innings - 1].push(shot);
    }
  }
  const latest = events[events.length - 1];
  const latestInn = st.innings[latest.innings - 1];
  const latestBat = latestInn ? st.teams[latestInn.batting].xi.find((p) => p.id === latest.strikerId) : undefined;
  const rh = isRightHanded(latestBat?.key);
  target.lastTrackedBall = trackedBall(target.activeFixtureId, latest, rh) ?? target.lastTrackedBall;
  if (playSound) playBallAudio(latest);
}

let cachedContext: { key: string; ctx: SeasonContext } | null = null;
function getContext(teams: SeasonTeam[]): SeasonContext {
  const key = teams.map((t) => `${t.id}:${t.squad.length}:${t.squad[0]?.id ?? ''}`).join('|');
  if (cachedContext?.key === key) return cachedContext.ctx;
  const ctx = seasonContext(teams, PROFILES);
  cachedContext = { key, ctx };
  return ctx;
}

let workerRef: Worker | null = null;
function stopWorker() {
  if (workerRef) {
    workerRef.terminate();
    workerRef = null;
  }
}

interface SeasonStore {
  season: Season | null;
  teams: SeasonTeam[];
  mode: SeasonMode;
  view: SeasonView;
  activeFixtureId: string | null;
  activeMatch: MatchState | null;
  pendingXI: string[];
  tossView: TossView | null;
  wagonByInnings: WagonShot[][];
  overChips: BallChip[];
  recentChips: BallChip[];
  commentary: CommentaryLine[];
  lastTrackedBall: TrackedBall | null;
  lastOverKey: string | null;
  selectedScorecardId: string | null;
  playing: boolean;
  speed: PlaySpeed;
  intent: EngineIntent;
  chooseBowlers: boolean;
  busy: boolean;
  progress: { played: number; total: number } | null;
  error: string | null;

  init: (teams: SeasonTeam[], userId: string, seed: number, mode: SeasonMode) => void;
  restore: (teams: SeasonTeam[], fallbackUserId: string, fallbackSeed: number, fallbackMode: SeasonMode) => boolean;
  clear: () => void;
  setMode: (mode: SeasonMode) => void;
  backToHub: () => void;
  openScorecard: (fixtureId: string) => void;
  simulateBatch: (stop: 'end' | 'user') => void;
  simulateOne: (fixtureId: string) => void;
  openMatch: (fixtureId: string) => void;
  setPendingXI: (xi: string[]) => void;
  resetXI: () => void;
  flipToss: (call: CoinSide | null) => void;
  decideUserToss: (decision: TossDecision) => void;
  startLiveMatch: () => void;
  stepBall: () => boolean;
  stepOver: () => void;
  finishCurrentInnings: () => void;
  finishCurrentMatch: () => void;
  setIntent: (intent: EngineIntent) => void;
  pickBowler: (bowlerId: string | 'auto') => void;
  setPlaying: (playing: boolean) => void;
  setSpeed: (speed: PlaySpeed) => void;
  setChooseBowlers: (on: boolean) => void;
  clearError: () => void;
}

function defaultXIFor(teams: SeasonTeam[], userId: string): string[] {
  const userTeam = teams.find((t) => t.id === userId);
  if (!userTeam) return [];
  return battingOrder(autoXI(userTeam.squad), PROFILES).map((p) => p.id);
}

function finalizeMatchIfComplete(s: SeasonStore) {
  if (!s.season || !s.activeFixtureId || !s.activeMatch) return;
  if (s.activeMatch.status !== 'complete') return;
  if (!s.season.results[s.activeFixtureId]) {
    recordMatch(s.season, s.activeFixtureId, s.activeMatch, s.wagonByInnings);
    persistSeason(s.season, s.mode);
  }
  s.playing = false;
  s.selectedScorecardId = s.activeFixtureId;
}

function resetLiveBuffers(s: SeasonStore) {
  s.wagonByInnings = [];
  s.overChips = [];
  s.recentChips = [];
  s.commentary = [];
  s.lastTrackedBall = null;
  s.lastOverKey = null;
  s.playing = false;
  s.intent = 'auto';
}

export const useSeason = create<SeasonStore>()(
  immer((set, get) => ({
    season: null,
    teams: [],
    mode: 'manual',
    view: 'hub',
    activeFixtureId: null,
    activeMatch: null,
    pendingXI: [],
    tossView: null,
    wagonByInnings: [],
    overChips: [],
    recentChips: [],
    commentary: [],
    lastTrackedBall: null,
    lastOverKey: null,
    selectedScorecardId: null,
    playing: false,
    speed: 1,
    intent: 'auto',
    chooseBowlers: false,
    busy: false,
    progress: null,
    error: null,

    init: (teams, userId, seed, mode) => {
      stopWorker();
      const season = createSeason(teams.map((t) => t.id), userId, seed);
      persistSeason(season, mode);
      set({
        season,
        teams,
        mode,
        view: 'hub',
        activeFixtureId: null,
        activeMatch: null,
        pendingXI: defaultXIFor(teams, userId),
        tossView: null,
        selectedScorecardId: null,
        busy: false,
        progress: null,
        error: null,
      });
      set((s) => resetLiveBuffers(s));
      if (mode === 'auto') get().simulateBatch('end');
    },

    restore: (teams, fallbackUserId, fallbackSeed, fallbackMode) => {
      stopWorker();
      const saved = readSavedSeason();
      if (saved && saved.season.seed === fallbackSeed) {
        set({
          season: saved.season,
          teams,
          mode: saved.mode,
          view: 'hub',
          activeFixtureId: null,
          activeMatch: null,
          pendingXI: defaultXIFor(teams, saved.season.userId),
          tossView: null,
          selectedScorecardId: null,
          busy: false,
          progress: null,
          error: null,
        });
        set((s) => resetLiveBuffers(s));
        if (saved.mode === 'auto' && !isComplete(saved.season)) {
          get().simulateBatch('end');
        }
        return true;
      }
      get().init(teams, fallbackUserId, fallbackSeed, fallbackMode);
      return false;
    },

    clear: () => {
      stopWorker();
      clearSavedSeason();
      set({
        season: null,
        teams: [],
        view: 'hub',
        activeFixtureId: null,
        activeMatch: null,
        pendingXI: [],
        tossView: null,
        selectedScorecardId: null,
        busy: false,
        progress: null,
        error: null,
      });
      set((s) => resetLiveBuffers(s));
    },

    setMode: (mode) => {
      set((s) => {
        s.mode = mode;
        if (s.season) persistSeason(s.season, mode);
      });
    },

    backToHub: () => {
      set({ view: 'hub', playing: false });
    },

    openScorecard: (fixtureId) => {
      set({ selectedScorecardId: fixtureId, view: 'scorecard', playing: false });
    },

    simulateBatch: (stop) => {
      const { season, teams, mode } = get();
      if (!season || !teams.length || isComplete(season)) return;
      stopWorker();
      const nextMode: SeasonMode = stop === 'end' ? 'auto' : mode;
      set({ busy: true, error: null, mode: nextMode, progress: { played: Object.keys(season.results).length, total: season.fixtures.length } });

      const fallbackRun = () => {
        try {
          const copy = JSON.parse(JSON.stringify(season)) as Season;
          const ctx = getContext(teams);
          for (;;) {
            const fixture = nextFixture(copy);
            if (!fixture || (stop === 'user' && involves(fixture, copy.userId))) break;
            recordMatch(copy, fixture.id, simulateFixture(copy, fixture, ctx));
          }
          persistSeason(copy, nextMode);
          set({ season: copy, busy: false, progress: null, view: 'hub' });
        } catch (err) {
          set({ busy: false, progress: null, error: err instanceof Error ? err.message : 'Simulation failed.' });
        }
      };

      if (typeof Worker === 'undefined') {
        fallbackRun();
        return;
      }

      try {
        const worker = new Worker(new URL('../worker/season.worker.ts', import.meta.url));
        workerRef = worker;
        worker.onmessage = (event: MessageEvent<SeasonWorkerMessage>) => {
          const msg = event.data;
          if (msg.type === 'progress') {
            set({ progress: { played: msg.played, total: msg.total } });
          } else if (msg.type === 'done') {
            workerRef = null;
            worker.terminate();
            persistSeason(msg.season, nextMode);
            set({ season: msg.season, busy: false, progress: null, view: 'hub' });
          } else {
            workerRef = null;
            worker.terminate();
            fallbackRun();
          }
        };
        worker.onerror = () => {
          workerRef = null;
          worker.terminate();
          fallbackRun();
        };
        const req: SeasonWorkerRequest = {
          season: JSON.parse(JSON.stringify(season)) as Season,
          teams: JSON.parse(JSON.stringify(teams)) as SeasonTeam[],
          stop,
        };
        worker.postMessage(req);
      } catch {
        fallbackRun();
      }
    },

    simulateOne: (fixtureId) => {
      const { season, teams } = get();
      if (!season || !teams.length) return;
      try {
        const ctx = getContext(teams);
        set((s) => {
          if (!s.season) return;
          const fixture = s.season.fixtures.find((f) => f.id === fixtureId);
          if (!fixture || s.season.results[fixture.id] || !fixture.homeId || !fixture.awayId) return;
          recordMatch(s.season, fixture.id, simulateFixture(s.season, fixture, ctx));
          persistSeason(s.season, s.mode);
          s.selectedScorecardId = fixture.id;
          s.activeFixtureId = null;
          s.activeMatch = null;
          s.tossView = null;
          s.playing = false;
        });
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Could not simulate this match.' });
      }
    },

    openMatch: (fixtureId) => {
      const { season, teams, pendingXI } = get();
      if (!season) return;
      const fixture: Fixture | undefined = season.fixtures.find((f) => f.id === fixtureId);
      if (!fixture || !fixture.homeId || !fixture.awayId) return;
      if (season.results[fixture.id]) {
        set({ selectedScorecardId: fixture.id, view: 'scorecard' });
        return;
      }
      const userTeam = teams.find((t) => t.id === season.userId);
      const valid = userTeam && validateXI(userTeam.squad, pendingXI).length === 0;
      const xi = valid ? pendingXI : defaultXIFor(teams, season.userId);
      set((s) => {
        s.activeFixtureId = fixture.id;
        s.activeMatch = null;
        s.tossView = null;
        s.pendingXI = xi;
        s.view = 'prematch';
        s.error = null;
        resetLiveBuffers(s);
      });
    },

    setPendingXI: (xi) => set({ pendingXI: xi }),

    resetXI: () => {
      const { teams, season } = get();
      if (!season) return;
      set({ pendingXI: defaultXIFor(teams, season.userId) });
    },

    flipToss: (call) => {
      const { season, teams, activeFixtureId, pendingXI } = get();
      if (!season || !activeFixtureId) return;
      const fixture = season.fixtures.find((f) => f.id === activeFixtureId);
      if (!fixture || !fixture.homeId || !fixture.awayId) return;
      try {
        const ctx = getContext(teams);
        const setup = matchSetup(season, fixture, ctx, {
          user: involves(fixture, season.userId),
          xi: pendingXI,
          call: call ?? undefined,
          detail: 'full',
        });
        const match = createMatch(setup);
        set((s) => {
          s.activeMatch = match;
          s.tossView = makeTossView(match);
          resetLiveBuffers(s);
        });
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Could not start the match.' });
      }
    },

    decideUserToss: (decision) => {
      set((s) => {
        if (!s.activeMatch) return;
        decideToss(s.activeMatch, decision);
        s.tossView = makeTossView(s.activeMatch);
      });
    },

    startLiveMatch: () => {
      set((s) => {
        if (!s.activeMatch) return;
        if (s.activeMatch.status === 'toss') decideToss(s.activeMatch);
        s.view = 'live';
      });
    },

    stepBall: () => {
      let bowled = false;
      set((s) => {
        if (!s.activeMatch || s.activeMatch.status !== 'live') return;
        const inn = currentInnings(s.activeMatch);
        if (s.chooseBowlers && inn && !inn.closed && inn.bowler < 0 && s.activeMatch.userSide !== null && inn.bowling === s.activeMatch.userSide) {
          s.playing = false;
          return;
        }
        const event = nextBall(s.activeMatch);
        if (event) {
          bowled = true;
          appendEvents(s, [event], true);
        }
        finalizeMatchIfComplete(s);
      });
      return bowled;
    },

    stepOver: () => {
      set((s) => {
        if (!s.activeMatch || s.activeMatch.status !== 'live') return;
        const events = playOver(s.activeMatch);
        appendEvents(s, events, true);
        finalizeMatchIfComplete(s);
      });
    },

    finishCurrentInnings: () => {
      set((s) => {
        if (!s.activeMatch || s.activeMatch.status !== 'live') return;
        const events = playInnings(s.activeMatch);
        appendEvents(s, events, false);
        finalizeMatchIfComplete(s);
      });
    },

    finishCurrentMatch: () => {
      set((s) => {
        if (!s.activeMatch) return;
        if (s.activeMatch.status === 'toss') decideToss(s.activeMatch);
        const events = finishMatch(s.activeMatch);
        appendEvents(s, events, false);
        finalizeMatchIfComplete(s);
      });
    },

    setIntent: (intent) => {
      set((s) => {
        s.intent = intent;
        if (s.activeMatch) applyIntent(s.activeMatch, intent);
      });
    },

    pickBowler: (bowlerId) => {
      set((s) => {
        if (!s.activeMatch) return;
        if (bowlerId !== 'auto') chooseBowler(s.activeMatch, bowlerId);
        // Bowl the first ball of the chosen over when manually stepping, or resume autoplay.
        const event = nextBall(s.activeMatch);
        if (event) appendEvents(s, [event], true);
        finalizeMatchIfComplete(s);
      });
    },

    setPlaying: (playing) => set({ playing }),
    setSpeed: (speed) => set({ speed }),
    setChooseBowlers: (on) => set({ chooseBowlers: on }),
    clearError: () => set({ error: null }),
  })),
);
