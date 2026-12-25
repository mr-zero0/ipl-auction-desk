/**
 * The tournament around the match engine: fixtures, table, playoffs, records
 * and awards. Pure functions over plain JSON, so a season saves exactly as it
 * is and everything here can be tested without a browser.
 */
import type { WagonShot } from '@/components/stadium/types';
import type { PlayerProfiles } from '@/lib/profile-types';
import { hashString, makeRng, shuffle } from '@/lib/rng';
import type { Player, Role } from '@/lib/types';
import { inningsViews } from './adapt';
import { economyText, ordinal, oversText, strikeRateText } from './format';
import {
  FINAL_VENUE_ID, VENUES, VENUE_BY_ID, autoXI, battingOrder, createMatch, finishMatch, homeVenue, leagueBaseline, matchPoints,
  type CoinSide, type LeagueBaseline, type MatchSetup, type MatchState, type Side, type Stage, type TeamInput,
} from './match-api';
import type {
  AwardView, BestXIRow, FixtureView, FormMark, HeadToHead, InningsView, LeaderRow, PersonRef, ScoreLine, StandingRow, VenueFacts,
} from './types';

export const SEASON_VERSION = 1;
const LEAGUE_MATCHES_PER_TEAM = 14;
const QUALIFIERS = 4;
const INNINGS_BALLS = 120;

export interface SeasonTeam {
  id: string;
  name: string;
  code: string;
  squad: Player[];
}

export interface Fixture {
  id: string;
  /** 1 to 74 in playing order. */
  number: number;
  stage: Stage;
  /** Null for a playoff place that is not decided yet. */
  homeId: string | null;
  awayId: string | null;
  venueId: string;
  seed: number;
}

/** A finished match as the season keeps it: the full scorecard, no ball-by-ball log. */
export interface MatchRecord {
  winnerId: string;
  loserId: string;
  /** Scores were level after forty overs and a Super Over settled it. */
  tied: boolean;
  text: string;
  short: string;
  firstBatId: string;
  /** The two match innings (Super Overs are in `innings` only). */
  scores: Record<string, ScoreLine>;
  toss: string;
  potm: { id: string; name: string; teamId: string; line: string };
  innings: InningsView[];
}

/** One player's season so far. */
export interface PlayerLine {
  id: string;
  name: string;
  teamId: string;
  role: Role;
  overseas: boolean;
  matches: number;
  innings: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  outs: number;
  best: number;
  fifties: number;
  hundreds: number;
  spells: number;
  bowled: number;
  conceded: number;
  wickets: number;
  maidens: number;
  bestWickets: number;
  bestRuns: number;
  catches: number;
  stumpings: number;
  awards: number;
  /** Sum of the engine's match points: the MVP race. */
  points: number;
}

export interface Season {
  v: typeof SEASON_VERSION;
  seed: number;
  userId: string;
  teamIds: string[];
  fixtures: Fixture[];
  results: Record<string, MatchRecord>;
  stats: Record<string, PlayerLine>;
}

/** What a match needs besides the season itself: the squads, the real profiles and the league baseline. */
export interface SeasonContext {
  teams: SeasonTeam[];
  byId: Record<string, SeasonTeam>;
  profiles?: PlayerProfiles;
  baseline: LeagueBaseline;
}

export function seasonContext(teams: SeasonTeam[], profiles?: PlayerProfiles): SeasonContext {
  const lineups = teams.map((t) => battingOrder(autoXI(t.squad), profiles));
  return { teams, byId: Object.fromEntries(teams.map((t) => [t.id, t])), profiles, baseline: leagueBaseline(lineups, profiles) };
}

// ---------------------------------------------------------------- fixtures

const venueOf = (teamId: string): string => homeVenue(teamId)?.id ?? VENUES[hashString(teamId) % VENUES.length].id;

/**
 * 70 league pairings, 14 per team with seven at home: home and away against the
 * four sides in your own group, once against every side in the other group, and
 * a second game against your paired rival.
 */
function leaguePairs(teamIds: string[]): Array<[string, string]> {
  const a = teamIds.slice(0, 5);
  const b = teamIds.slice(5, 10);
  const pairs: Array<[string, string]> = [];
  for (const group of [a, b]) {
    for (let i = 0; i < group.length; i++) {
      for (let j = 0; j < group.length; j++) if (i !== j) pairs.push([group[i], group[j]]);
    }
  }
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) pairs.push((i + j) % 2 === 0 ? [a[i], b[j]] : [b[j], a[i]]);
    // The return leg is hosted by whichever side would otherwise end with only six home games.
    pairs.push(i % 2 === 0 ? [b[i], a[i]] : [a[i], b[i]]);
  }
  return pairs;
}

/** Orders the pairings so the sides keep pace with each other and nobody plays twice running. */
function orderFixtures(pairs: Array<[string, string]>, teamIds: string[]): Array<[string, string]> {
  const played = new Map(teamIds.map((id) => [id, 0]));
  const pool = pairs.slice();
  const out: Array<[string, string]> = [];
  let last: string[] = [];
  while (pool.length) {
    let best = 0;
    let bestScore = Infinity;
    pool.forEach(([home, away], i) => {
      const h = played.get(home) ?? 0;
      const w = played.get(away) ?? 0;
      const score = Math.max(h, w) * 10 + h + w + (last.includes(home) || last.includes(away) ? 1000 : 0);
      if (score < bestScore) {
        best = i;
        bestScore = score;
      }
    });
    const [pair] = pool.splice(best, 1);
    played.set(pair[0], (played.get(pair[0]) ?? 0) + 1);
    played.set(pair[1], (played.get(pair[1]) ?? 0) + 1);
    last = pair;
    out.push(pair);
  }
  return out;
}

export function createSeason(teamIds: string[], userId: string, seed: number): Season {
  if (teamIds.length !== 10) throw new Error(`A season needs ten teams, got ${teamIds.length}`);
  const rng = makeRng(seed);
  const ids = shuffle(teamIds, rng);
  const league = orderFixtures(shuffle(leaguePairs(ids), rng), ids);
  const fixtures: Fixture[] = league.map(([homeId, awayId], i) => ({
    id: `m${i + 1}`, number: i + 1, stage: 'LEAGUE', homeId, awayId, venueId: venueOf(homeId), seed: hashString(`${seed}:${i + 1}`),
  }));
  // Qualifier 1 and the Eliminator share one ground; Qualifier 2 and the final are at the biggest one.
  const others = VENUES.filter((v) => v.id !== FINAL_VENUE_ID);
  const first = (others[Math.floor(rng() * others.length)] ?? VENUES[0]).id;
  const playoffs: Array<[string, Stage, string]> = [['q1', 'Q1', first], ['elim', 'ELIM', first], ['q2', 'Q2', FINAL_VENUE_ID], ['final', 'FINAL', FINAL_VENUE_ID]];
  playoffs.forEach(([id, stage, venueId], i) => {
    const number = league.length + i + 1;
    fixtures.push({ id, number, stage, homeId: null, awayId: null, venueId: VENUE_BY_ID[venueId] ? venueId : VENUES[0].id, seed: hashString(`${seed}:${number}`) });
  });
  return { v: SEASON_VERSION, seed, userId, teamIds: teamIds.slice(), fixtures, results: {}, stats: {} };
}

export const involves = (f: Fixture, teamId: string): boolean => f.homeId === teamId || f.awayId === teamId;

/** The next match to be played, or null when the season is over. */
export function nextFixture(season: Season): Fixture | null {
  return season.fixtures.find((f) => !season.results[f.id] && f.homeId !== null && f.awayId !== null) ?? null;
}

export function isComplete(season: Season): boolean {
  return season.fixtures.every((f) => season.results[f.id] !== undefined);
}

export function playedCount(season: Season): number {
  return season.fixtures.reduce((n, f) => n + (season.results[f.id] ? 1 : 0), 0);
}

/** How many matches would be simulated before the user's side is next due (0 when it is due now); null if it has none left. */
export function matchesBeforeUser(season: Season): number | null {
  let n = 0;
  for (const f of season.fixtures) {
    if (season.results[f.id]) continue;
    if (f.homeId === null || f.awayId === null) return null;
    if (involves(f, season.userId)) return n;
    n += 1;
  }
  return null;
}

// ---------------------------------------------------------------- table

interface Tally extends StandingRow {
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
}

/** An all-out side is charged the full 20 overs, as the official net-run-rate rule requires. */
const nrrBalls = (s: ScoreLine) => (s.wickets >= 10 ? INNINGS_BALLS : s.balls);

/** The league table after every league match numbered `upTo` or lower. */
export function standings(season: Season, upTo = Infinity): StandingRow[] {
  const table = new Map<string, Tally>(season.teamIds.map((teamId) => [teamId, {
    teamId, played: 0, won: 0, lost: 0, tied: 0, points: 0, nrr: 0, form: [], runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0,
  }]));
  for (const f of season.fixtures) {
    const r = season.results[f.id];
    if (!r || f.stage !== 'LEAGUE' || f.number > upTo) continue;
    for (const [id, other] of [[r.winnerId, r.loserId], [r.loserId, r.winnerId]]) {
      const row = table.get(id);
      const own = r.scores[id];
      const opp = r.scores[other];
      if (!row || !own || !opp) continue;
      const won = id === r.winnerId;
      row.played += 1;
      if (won) {
        row.won += 1;
        row.points += 2;
      } else row.lost += 1;
      row.form.push(won ? 'W' : 'L');
      row.runsFor += own.runs;
      row.ballsFaced += nrrBalls(own);
      row.runsAgainst += opp.runs;
      row.ballsBowled += nrrBalls(opp);
    }
  }
  const order = new Map(season.teamIds.map((id, i) => [id, i]));
  return [...table.values()]
    .map((row) => {
      const nrr = row.ballsFaced && row.ballsBowled ? (row.runsFor / row.ballsFaced - row.runsAgainst / row.ballsBowled) * 6 : 0;
      return { teamId: row.teamId, played: row.played, won: row.won, lost: row.lost, tied: row.tied, points: row.points, nrr, form: row.form };
    })
    .sort((x, y) => y.points - x.points || y.nrr - x.nrr || y.won - x.won || (order.get(x.teamId) ?? 0) - (order.get(y.teamId) ?? 0));
}

const stageFixture = (season: Season, stage: Stage) => season.fixtures.find((f) => f.stage === stage);

/** Fills in the playoff places as soon as the results that decide them are in. */
function settlePlayoffs(season: Season): void {
  if (season.fixtures.some((f) => f.stage === 'LEAGUE' && !season.results[f.id])) return;
  const q1 = stageFixture(season, 'Q1');
  const elim = stageFixture(season, 'ELIM');
  const q2 = stageFixture(season, 'Q2');
  const final = stageFixture(season, 'FINAL');
  if (!q1 || !elim || !q2 || !final) return;
  if (q1.homeId === null) {
    const top = standings(season).slice(0, QUALIFIERS).map((row) => row.teamId);
    [q1.homeId, q1.awayId, elim.homeId, elim.awayId] = top;
  }
  const r1 = season.results[q1.id];
  const re = season.results[elim.id];
  if (r1 && re && q2.homeId === null) {
    q2.homeId = r1.loserId;
    q2.awayId = re.winnerId;
  }
  const r2 = season.results[q2.id];
  if (r1 && r2 && final.homeId === null) {
    final.homeId = r1.winnerId;
    final.awayId = r2.winnerId;
  }
}

// ---------------------------------------------------------------- playing

export interface SetupOptions {
  /** True when a person plays this match for the user's side: enables the toss, tactics and bowling choices. */
  user?: boolean;
  /** The user's eleven in batting order. */
  xi?: string[];
  /** The user's call when their side is away. */
  call?: CoinSide;
  detail?: 'full' | 'summary';
}

export function matchSetup(season: Season, fixture: Fixture, ctx: SeasonContext, options: SetupOptions = {}): MatchSetup {
  const side = (teamId: string | null): TeamInput => {
    const team = teamId ? ctx.byId[teamId] : undefined;
    if (!team) throw new Error(`Fixture ${fixture.id} has no side for ${teamId ?? 'an undecided place'}`);
    const picked = options.user && team.id === season.userId && options.xi?.length ? options.xi : undefined;
    return { id: team.id, name: team.name, code: team.code, squad: team.squad, xi: picked, battingOrder: picked };
  };
  return {
    id: fixture.id,
    seed: fixture.seed,
    stage: fixture.stage,
    home: side(fixture.homeId),
    away: side(fixture.awayId),
    venueId: fixture.venueId,
    neutral: fixture.stage !== 'LEAGUE',
    userTeamId: options.user ? season.userId : null,
    toss: options.call ? { call: options.call } : undefined,
    profiles: ctx.profiles,
    baseline: ctx.baseline,
    detail: options.detail ?? 'summary',
  };
}

/** Plays a fixture start to finish with both captains on autopilot. */
export function simulateFixture(season: Season, fixture: Fixture, ctx: SeasonContext): MatchState {
  const st = createMatch(matchSetup(season, fixture, ctx));
  finishMatch(st);
  return st;
}

function emptyLine(p: MatchState['teams'][number]['xi'][number], teamId: string): PlayerLine {
  return {
    id: p.id, name: p.name, teamId, role: p.role, overseas: p.overseas,
    matches: 0, innings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0, best: 0, fifties: 0, hundreds: 0,
    spells: 0, bowled: 0, conceded: 0, wickets: 0, maidens: 0, bestWickets: 0, bestRuns: 0,
    catches: 0, stumpings: 0, awards: 0, points: 0,
  };
}

/** Why `tossText` reads "field": that is what the captains say, and the scorecard follows them. */
export function tossText(st: MatchState): string {
  const winner = st.teams[st.toss.winner];
  if (!st.toss.decision) return `${winner.name} won the toss`;
  return `${winner.name} won the toss and chose to ${st.toss.decision === 'bat' ? 'bat' : 'field'} first`;
}

/**
 * Enters a finished match in the season: the result and scorecard, every
 * player's figures, and any playoff place it decides. `wagon` (by innings
 * number - 1) is kept only for matches somebody watched.
 */
export function recordMatch(season: Season, fixtureId: string, st: MatchState, wagon: WagonShot[][] = []): MatchRecord {
  const result = st.result;
  const [first, second] = st.innings;
  if (!result || !first || !second) throw new Error(`Match ${fixtureId} is not finished`);
  const record: MatchRecord = {
    winnerId: result.winnerId,
    loserId: result.loserId,
    tied: result.tied,
    text: result.text,
    short: result.short,
    firstBatId: st.teams[first.batting].id,
    scores: {
      [st.teams[first.batting].id]: { runs: first.runs, wickets: first.wickets, balls: first.balls },
      [st.teams[second.batting].id]: { runs: second.runs, wickets: second.wickets, balls: second.balls },
    },
    toss: tossText(st),
    potm: { id: result.playerOfTheMatch.playerId, name: result.playerOfTheMatch.name, teamId: result.playerOfTheMatch.teamId, line: result.playerOfTheMatch.line },
    innings: inningsViews(st, wagon),
  };
  season.results[fixtureId] = record;

  // Records come from the two match innings; a Super Over decides the game but not the averages.
  for (const side of [0, 1] as Side[]) {
    const team = st.teams[side];
    team.xi.forEach((p, index) => {
      const line = season.stats[p.id] ?? (season.stats[p.id] = emptyLine(p, team.id));
      line.matches += 1;
      for (const inn of [first, second]) {
        if (inn.batting === side) {
          const b = inn.bat[index];
          if (!b) continue;
          line.innings += 1;
          line.runs += b.runs;
          line.balls += b.balls;
          line.fours += b.fours;
          line.sixes += b.sixes;
          if (b.out) line.outs += 1;
          if (b.runs > line.best) line.best = b.runs;
          if (b.runs >= 100) line.hundreds += 1;
          else if (b.runs >= 50) line.fifties += 1;
        } else {
          const w = inn.bowl[index];
          if (w && w.balls + w.wides + w.noBalls > 0) {
            if (line.spells === 0 || w.wickets > line.bestWickets || (w.wickets === line.bestWickets && w.runs < line.bestRuns)) {
              line.bestWickets = w.wickets;
              line.bestRuns = w.runs;
            }
            line.spells += 1;
            line.bowled += w.balls;
            line.conceded += w.runs;
            line.wickets += w.wickets;
            line.maidens += w.maidens;
          }
          for (const b of inn.bat) {
            if (!b || !b.out || b.out.fielder !== index) continue;
            if (b.out.kind === 'stumped') line.stumpings += 1;
            else if (b.out.kind === 'caught' || b.out.kind === 'caught and bowled') line.catches += 1;
          }
        }
      }
      line.points += matchPoints(st, side, index).points;
      if (p.id === record.potm.id) line.awards += 1;
    });
  }
  settlePlayoffs(season);
  return record;
}

/**
 * Simulates matches in order until the season ends or, with `stop: 'user'`,
 * until the user's side is due. Returns how many were played. The store does
 * the same thing a match at a time through the worker; this is the plain loop
 * for the worker's fallback and the tests.
 */
export function advance(season: Season, ctx: SeasonContext, stop: 'user' | 'end', onMatch?: (fixture: Fixture) => void): number {
  let n = 0;
  for (;;) {
    const fixture = nextFixture(season);
    if (!fixture || (stop === 'user' && involves(fixture, season.userId))) return n;
    recordMatch(season, fixture.id, simulateFixture(season, fixture, ctx));
    onMatch?.(fixture);
    n += 1;
  }
}

// ---------------------------------------------------------------- views

const PLAYOFF_HINTS: Record<Exclude<Stage, 'LEAGUE'>, [string, string]> = {
  Q1: ['1st in the table', '2nd in the table'],
  ELIM: ['3rd in the table', '4th in the table'],
  Q2: ['Loser of Qualifier 1', 'Winner of the Eliminator'],
  FINAL: ['Winner of Qualifier 1', 'Winner of Qualifier 2'],
};

export function fixtureView(season: Season, f: Fixture, liveId: string | null = null): FixtureView {
  const venue = VENUE_BY_ID[f.venueId];
  const r = season.results[f.id];
  const hints = f.stage === 'LEAGUE' ? undefined : PLAYOFF_HINTS[f.stage];
  return {
    id: f.id,
    number: f.number,
    stage: f.stage,
    homeId: f.homeId,
    awayId: f.awayId,
    homeHint: hints?.[0],
    awayHint: hints?.[1],
    venueName: venue?.name ?? 'Neutral venue',
    venueSlug: f.venueId,
    city: venue?.city ?? '',
    status: r ? 'done' : f.id === liveId ? 'live' : 'upcoming',
    involvesUser: involves(f, season.userId),
    result: r
      ? { winnerId: r.winnerId, text: r.text, firstBatId: r.firstBatId, scores: r.scores, superOver: r.tied, playerOfMatch: { ...r.potm } }
      : undefined,
  };
}

export function fixtureViews(season: Season, liveId: string | null = null): FixtureView[] {
  return season.fixtures.map((f) => fixtureView(season, f, liveId));
}

export function venueFacts(venueId: string): VenueFacts | undefined {
  const v = VENUE_BY_ID[venueId];
  if (!v) return undefined;
  const scoring = v.runFactor > 1.04 ? 'A high-scoring ground' : v.runFactor < 0.96 ? 'A ground where runs are hard work' : 'Scores here sit close to the league average';
  const help = v.spin > 0.03 ? 'spinners get more out of this pitch than most' : v.spin < -0.03 ? 'the quicks do most of the damage' : 'pace and spin share the wickets';
  const toss = v.chaseSuccess >= 0.55
    ? ' Chasing sides have the better record, so the toss usually means bowling first.'
    : v.chaseSuccess <= 0.45 ? ' Sides batting first win more often than not.' : '';
  return {
    name: v.name,
    slug: v.id,
    city: v.city,
    facts: [
      { label: 'Average first innings', value: String(Math.round(v.firstInningsAvg)) },
      { label: 'Chases won', value: `${Math.round(v.chaseSuccess * 100)}%` },
      { label: 'Wickets to spin', value: `${Math.round(v.spinWicketShare * 100)}%` },
      { label: 'Boundaries', value: `${v.boundary[0]} / ${v.boundary[1]} m` },
    ],
    pitch: `${scoring}; ${help}.${toss}`,
  };
}

export function headToHead(season: Season, homeId: string, awayId: string): HeadToHead {
  const out: HeadToHead = { played: 0, homeWins: 0, awayWins: 0 };
  for (const f of season.fixtures) {
    const r = season.results[f.id];
    if (!r || !involves(f, homeId) || !involves(f, awayId)) continue;
    out.played += 1;
    if (r.winnerId === homeId) out.homeWins += 1;
    else out.awayWins += 1;
    out.last = r.text;
  }
  return out;
}

/** Every result of a side this season, oldest first, playoffs included. */
export function formOf(season: Season, teamId: string): FormMark[] {
  const marks: FormMark[] = [];
  for (const f of season.fixtures) {
    const r = season.results[f.id];
    if (r && involves(f, teamId)) marks.push(r.winnerId === teamId ? 'W' : 'L');
  }
  return marks;
}

const person = (line: PlayerLine): PersonRef => ({ id: line.id, name: line.name, teamId: line.teamId });
const battingDetail = (l: PlayerLine) => `SR ${strikeRateText(l.runs, l.balls)} · ${l.innings} inns · best ${l.best}`;
const bowlingDetail = (l: PlayerLine) => `Econ ${economyText(l.conceded, l.bowled)} · best ${l.bestWickets}/${l.bestRuns}`;
const allRoundDetail = (l: PlayerLine) => [l.runs > 0 ? `${l.runs} runs` : '', l.wickets > 0 ? `${l.wickets} wkts` : '', l.catches + l.stumpings > 0 ? `${l.catches + l.stumpings} dismissals` : ''].filter(Boolean).join(' · ');

export type LeaderKind = 'runs' | 'wickets' | 'points';

const RANKERS: Record<LeaderKind, (a: PlayerLine, b: PlayerLine) => number> = {
  runs: (a, b) => b.runs - a.runs || a.balls - b.balls,
  wickets: (a, b) => b.wickets - a.wickets || a.conceded * b.bowled - b.conceded * a.bowled || a.conceded - b.conceded,
  points: (a, b) => b.points - a.points,
};

function ranked(season: Season, kind: LeaderKind, teamId?: string): PlayerLine[] {
  const lines = Object.values(season.stats).filter((l) => (teamId ? l.teamId === teamId : true));
  return lines.filter((l) => (kind === 'runs' ? l.runs > 0 : kind === 'wickets' ? l.wickets > 0 : l.matches > 0)).sort((a, b) => RANKERS[kind](a, b) || (a.id < b.id ? -1 : 1));
}

export function leaders(season: Season, kind: LeaderKind, limit = 5, teamId?: string): LeaderRow[] {
  return ranked(season, kind, teamId).slice(0, limit).map((l) => ({
    ...person(l),
    value: kind === 'runs' ? l.runs : kind === 'wickets' ? l.wickets : Math.round(l.points),
    detail: kind === 'runs' ? battingDetail(l) : kind === 'wickets' ? bowlingDetail(l) : allRoundDetail(l),
  }));
}

/** Orange Cap, Purple Cap and the most valuable player, for as much of the season as has been played. */
export function awards(season: Season): AwardView[] {
  const out: AwardView[] = [];
  const [orange] = ranked(season, 'runs');
  const [purple] = ranked(season, 'wickets');
  const [mvp] = ranked(season, 'points');
  if (orange) out.push({ title: 'Orange Cap', tone: 'orange', player: person(orange), line: `${orange.runs} runs · ${battingDetail(orange)}` });
  if (purple) out.push({ title: 'Purple Cap', tone: 'purple', player: person(purple), line: `${purple.wickets} wickets · ${bowlingDetail(purple)}` });
  if (mvp) out.push({ title: 'Most valuable player', tone: 'gold', player: person(mvp), line: `${Math.round(mvp.points)} points · ${allRoundDetail(mvp)}` });
  return out;
}

const XI_QUOTA: Record<Role, number> = { BAT: 4, WK: 1, AR: 2, BOWL: 4 };
const ROLE_ORDER: Record<Role, number> = { BAT: 0, WK: 1, AR: 2, BOWL: 3 };
const MAX_OVERSEAS = 4;

/** Team of the tournament: the top performers by match points in a balanced, legal eleven. */
export function bestXI(season: Season): BestXIRow[] {
  const pool = ranked(season, 'points');
  const quota = { ...XI_QUOTA };
  const xi: PlayerLine[] = [];
  let overseas = 0;
  const take = (strict: boolean) => {
    for (const l of pool) {
      if (xi.length >= 11) return;
      if (xi.includes(l) || (l.overseas && overseas >= MAX_OVERSEAS)) continue;
      if (strict && quota[l.role] <= 0) continue;
      quota[l.role] -= 1;
      if (l.overseas) overseas += 1;
      xi.push(l);
    }
  };
  take(true);
  // A league short of a role (say, few all-rounders had a game) still names eleven.
  take(false);
  return xi
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.points - a.points)
    .map((l) => ({ ...person(l), role: l.role, line: allRoundDetail(l) || `${l.matches} matches` }));
}

export function championOf(season: Season): { championId: string; runnerUpId: string; text: string } | null {
  const final = stageFixture(season, 'FINAL');
  const r = final ? season.results[final.id] : undefined;
  return r ? { championId: r.winnerId, runnerUpId: r.loserId, text: r.text } : null;
}

export interface TeamSummary {
  teamId: string;
  position: number;
  played: number;
  won: number;
  lost: number;
  points: number;
  nrr: number;
  /** "Champions", "Lost the final", "Finished 6th and missed the playoffs". */
  outcome: string;
  topScorer?: LeaderRow;
  topWicketTaker?: LeaderRow;
  /** "214/5 (20.0) v CSK". */
  highest?: string;
}

export function teamSummary(season: Season, teamId: string, codeOf: (id: string) => string = (id) => id.toUpperCase()): TeamSummary {
  const table = standings(season);
  const position = table.findIndex((row) => row.teamId === teamId) + 1;
  const row = table[position - 1];
  let outcome = `Finished ${ordinal(position)} in the league`;
  const leagueDone = !season.fixtures.some((f) => f.stage === 'LEAGUE' && !season.results[f.id]);
  if (leagueDone) {
    outcome = position > QUALIFIERS ? `Finished ${ordinal(position)} and missed the playoffs` : `Qualified in ${ordinal(position)} place`;
    const exits: Array<[Stage, string]> = [['ELIM', 'Knocked out in the Eliminator'], ['Q2', 'Knocked out in Qualifier 2'], ['FINAL', 'Runners-up: lost the final']];
    for (const [stage, text] of exits) {
      const f = stageFixture(season, stage);
      const r = f ? season.results[f.id] : undefined;
      if (r && r.loserId === teamId) outcome = text;
      if (r && stage === 'FINAL' && r.winnerId === teamId) outcome = 'Champions';
    }
  }
  let highest: string | undefined;
  let top = -1;
  for (const f of season.fixtures) {
    const r = season.results[f.id];
    const own = r?.scores[teamId];
    if (!r || !own || own.runs <= top) continue;
    top = own.runs;
    highest = `${own.runs}/${own.wickets} (${oversText(own.balls)}) v ${codeOf(f.homeId === teamId ? f.awayId ?? '' : f.homeId ?? '')}`;
  }
  return {
    teamId,
    position,
    played: row?.played ?? 0,
    won: row?.won ?? 0,
    lost: row?.lost ?? 0,
    points: row?.points ?? 0,
    nrr: row?.nrr ?? 0,
    outcome,
    topScorer: leaders(season, 'runs', 1, teamId)[0],
    topWicketTaker: leaders(season, 'wickets', 1, teamId)[0],
    highest,
  };
}

/** Squad of a side with each player's season line, best performers first. */
export function squadRefs(season: Season, team: SeasonTeam): PersonRef[] {
  return team.squad
    .slice()
    .sort((a, b) => (season.stats[b.id]?.points ?? -1) - (season.stats[a.id]?.points ?? -1) || b.bat + b.bowl - a.bat - a.bowl)
    .map((p) => ({ id: p.id, name: p.name, teamId: team.id }));
}

export { LEAGUE_MATCHES_PER_TEAM, QUALIFIERS };
