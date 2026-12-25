import type { PlayerProfiles } from '@/lib/profile-types';
import { hashString } from '@/lib/rng';
import type { Player } from '@/lib/types';
import { leagueBaseline } from './baseline';
import { MAX_OVERS_PER_BOWLER, feasible, nextBowler, type BowlerOption } from './bowling';
import { commentate, shortName } from './commentary';
import { rawPlayer, toMatchPlayer } from './model';
import {
  BASE, BYE_RUNS, CORRECTION, DEATH, DOT, EXTRAS, FOUR, KINDS, KIND_ORDER, LEGBYE_RUNS, NOBALL, NOBALL_BAT, ONE, PACE, RUNOUT_RUNS,
  RUNS_TO_COME, SIX, SPIN, THREE, TWO, WICKETS_DOWN, WIDE, WIDE_CORRECTION, WIDE_RUNS, WKT, phaseOfOver, pick,
} from './rates';
import { draw, drawNormal, mixSeed } from './rng';
import { trackBall } from './tracking';
import type {
  BallEvent, BatLine, BowlLine, CoinSide, Conditions, Decision, Dismissal, DismissalKind, EventTag, ExtraKind, InningsState, Intent,
  LeagueBaseline, MatchPlayer, MatchSetup, MatchState, ResultInfo, Side, TeamInput, TeamState, TossDecision, XIProblem,
} from './types';
import { VENUE_BY_ID, homeVenue, venueForSeed } from './venues';
import { autoXI, battingOrder, keeperIndex, validateXI } from './xi';

/**
 * Ball-by-ball T20 engine.
 *
 * The same `step` drives both ways of playing: `simulateMatch` runs it to the
 * end; `nextBall` / `playOver` / `playInnings` / `finishMatch` advance a saved
 * state. All randomness that can change the game comes from `state.rng`
 * (mulberry32, a plain number). Commentary and tracking use a separate stream
 * derived from the seed and the ball's serial number, so a match plays out
 * identically whether or not anyone asks for the story of each ball.
 */

// ---------------------------------------------------------------- tuning

/** Day-to-day variation of the surface around the venue's norm (log run factor). */
const PITCH_SD = 0.095;
const SPIN_SD = 0.04;
const DEW_SD = 0.025;
/** One unit of `pitch` is meant to move scoring by one log unit; boundaries carry most of it. */
const PITCH_FOUR = 1.15;
const PITCH_SIX = 1.5;
const PITCH_DOT = -0.45;
const PITCH_WICKET = -0.35;
/** Home advantage in log-odds of boundaries and wickets. */
const HOME_EDGE = 0.022;
const FORM_CAP = 2.2;
const INTENT_LEVEL: Record<Exclude<Intent, 'auto'>, number> = { defend: -0.8, normal: 0, attack: 0.8 };
/** Share of catches taken by the keeper, by bowling type. */
const KEEPER_CATCH = [0.22, 0.12];
const STUMPED_ON_WIDE = 0.015;
const RUN_OUT_ON_WIDE = 0.001;

/**
 * Instrumentation for measure(): when set, every delivery of the two match
 * innings is reported as (innings 0|1, phase, code, runs off the bat, total
 * runs). Codes 0-5 are the clean results dot, 1, 2, 3, 4, 6; then 6 bowler's
 * wicket, 7 run out, 8 bye, 9 leg-bye, 10 wide, 11 no-ball. It observes only:
 * a match plays out the same with or without it.
 */
export type BallTap = (innings: number, phase: number, code: number, batRuns: number, total: number) => void;
let tap: BallTap | null = null;
export function setBallTap(fn: BallTap | null): void {
  tap = fn;
}

export class LineupError extends Error {
  problems: XIProblem[];
  teamId: string;

  constructor(teamId: string, problems: XIProblem[]) {
    super(`Illegal playing XI for ${teamId}: ${problems.map((p) => p.message).join('; ')}`);
    this.name = 'LineupError';
    this.teamId = teamId;
    this.problems = problems;
  }
}

// ---------------------------------------------------------------- setup

/** The eleven a side will field, in batting order. Throws LineupError when a supplied XI breaks the rules. */
export function resolveLineup(team: TeamInput, profiles?: PlayerProfiles): Player[] {
  let xi: Player[];
  if (team.xi && team.xi.length) {
    const problems = validateXI(team.squad, team.xi);
    if (problems.length) throw new LineupError(team.id, problems);
    const byId = new Map(team.squad.map((p) => [p.id, p]));
    xi = team.xi.map((id) => byId.get(id) as Player);
  } else {
    xi = autoXI(team.squad);
    if (xi.length !== 11) throw new LineupError(team.id, validateXI(team.squad, xi.map((p) => p.id)));
  }
  const order = team.battingOrder;
  if (order && order.length === xi.length && new Set(order).size === xi.length && order.every((id) => xi.some((p) => p.id === id))) {
    const byId = new Map(xi.map((p) => [p.id, p]));
    return order.map((id) => byId.get(id) as Player);
  }
  return battingOrder(xi, profiles);
}

function buildTeam(input: TeamInput, xi: Player[], baseline: LeagueBaseline, profiles: PlayerProfiles | undefined, forms: number[], home: boolean): TeamState {
  return {
    id: input.id,
    name: input.name ?? input.id.toUpperCase(),
    code: input.code ?? input.id.toUpperCase(),
    xi: xi.map((p, i) => toMatchPlayer(rawPlayer(p, profiles), baseline, forms[i])),
    keeper: keeperIndex(xi),
    home,
  };
}

function emptyBat(position: number): BatLine {
  return { runs: 0, balls: 0, fours: 0, sixes: 0, position, out: null };
}

function emptyBowl(): BowlLine {
  return { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0, dots: 0, overs: 0, streak: 0 };
}

function startInnings(st: MatchState, batting: Side, target: number | null, superOver: boolean): InningsState {
  const team = st.teams[batting];
  let order: number[];
  if (superOver) {
    // Three batters: the best hitters who have not been dismissed in an earlier Super Over.
    const barred = new Set(st.superOver[batting].out);
    order = team.xi.map((_, i) => i).filter((i) => !barred.has(i))
      .sort((a, b) => team.xi[b].hitting - team.xi[a].hitting || a - b).slice(0, 3);
  } else order = team.xi.map((_, i) => i);
  const inn: InningsState = {
    no: st.innings.length + 1,
    batting,
    bowling: (1 - batting) as Side,
    superOver,
    target,
    maxBalls: superOver ? 6 : 120,
    maxWickets: superOver ? 2 : 10,
    runs: 0, wickets: 0, balls: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0,
    order,
    striker: order[0],
    nonStriker: order[1],
    nextIn: 2,
    bowler: -1,
    lastBowler: -1,
    overBalls: 0, overRuns: 0, overConceded: 0, overWickets: 0, overExtras: false,
    freeHit: false,
    bat: team.xi.map(() => null),
    bowl: st.teams[1 - batting].xi.map(() => null),
    fow: [],
    partnerships: [{ wicket: 1, runs: 0, balls: 0, batters: [order[0], order[1]], contributions: [0, 0] }],
    overs: [],
    powerplay: { runs: 0, wickets: 0 },
    closed: false,
  };
  inn.bat[order[0]] = emptyBat(1);
  inn.bat[order[1]] = emptyBat(2);
  st.innings.push(inn);
  st.pick = -1;
  return inn;
}

/**
 * Sets up a match: picks the elevens, reads the conditions, draws each player's
 * form for the day and tosses the coin. If the user's side wins the toss and no
 * decision was supplied the state waits in status 'toss' for decideToss().
 */
export function createMatch(setup: MatchSetup): MatchState {
  const profiles = setup.profiles;
  const homeXI = resolveLineup(setup.home, profiles);
  const awayXI = resolveLineup(setup.away, profiles);
  const baseline = setup.baseline ?? leagueBaseline([homeXI, awayXI], profiles);
  const venue = (setup.venueId ? VENUE_BY_ID[setup.venueId] : undefined) ?? homeVenue(setup.home.id) ?? venueForSeed(setup.seed);
  const holder = { rng: setup.seed >>> 0 };

  const conditions: Conditions = {
    venueId: venue.id,
    pitch: venue.pitch + PITCH_SD * drawNormal(holder),
    spin: venue.spin + SPIN_SD * drawNormal(holder),
    dew: Math.max(0, venue.dew + DEW_SD * drawNormal(holder)),
    boundary: venue.boundary,
    homeEdge: HOME_EDGE,
  };
  const form = () => Math.max(-FORM_CAP, Math.min(FORM_CAP, drawNormal(holder)));
  const homeForms = homeXI.map(form);
  const awayForms = awayXI.map(form);
  const neutral = setup.neutral === true;
  const teams: [TeamState, TeamState] = [
    buildTeam(setup.home, homeXI, baseline, profiles, homeForms, !neutral && venue.team === setup.home.id),
    buildTeam(setup.away, awayXI, baseline, profiles, awayForms, !neutral && venue.team === setup.away.id),
  ];
  const userSide: Side | null = setup.userTeamId === setup.home.id ? 0 : setup.userTeamId === setup.away.id ? 1 : null;

  // The away captain calls. Draws are made whether or not the user supplies a call or a decision,
  // so those choices never shift the random stream of the match itself.
  const coin: CoinSide = draw(holder) < 0.5 ? 'heads' : 'tails';
  const drawnCall: CoinSide = draw(holder) < 0.5 ? 'heads' : 'tails';
  const call = userSide === 1 && setup.toss?.call ? setup.toss.call : drawnCall;
  const winner: Side = call === coin ? 1 : 0;
  // Captains field first where chasing works and when the dew is heavy.
  const fieldFirst = Math.max(0.15, Math.min(0.97, venue.fieldFirst + 3 * (conditions.dew - venue.dew)));
  const advice: TossDecision = draw(holder) < fieldFirst ? 'bowl' : 'bat';

  const st: MatchState = {
    version: 1,
    id: setup.id ?? `${setup.home.id}-v-${setup.away.id}-${setup.seed}`,
    stage: setup.stage ?? 'LEAGUE',
    seed: setup.seed,
    rng: holder.rng,
    rng0: holder.rng,
    detail: setup.detail ?? 'full',
    status: 'toss',
    teams,
    userSide,
    conditions,
    toss: { coin, call, calledBy: 1, winner, decision: null, advice },
    innings: [],
    seq: 0,
    intent: ['auto', 'auto'],
    pick: -1,
    decisions: [],
    recent: [],
    superOver: [{ out: [], bowler: -1 }, { out: [], bowler: -1 }],
    result: null,
  };
  if (winner !== userSide) decideToss(st, advice);
  else if (setup.toss?.decision) decideToss(st, setup.toss.decision);
  return st;
}

/** Records the toss decision and starts the first innings. With no argument the engine's own reading of the conditions is used. */
export function decideToss(st: MatchState, decision?: TossDecision): void {
  if (st.status !== 'toss') return;
  const chosen = decision ?? st.toss.advice;
  st.toss.decision = chosen;
  const first: Side = chosen === 'bat' ? st.toss.winner : ((1 - st.toss.winner) as Side);
  st.status = 'live';
  startInnings(st, first, null, false);
}

// ---------------------------------------------------------------- captaincy

/** The innings in progress (or about to start), or null before the toss decision and after the match. */
export function currentInnings(st: MatchState): InningsState | null {
  if (st.status !== 'live') return null;
  return st.innings[st.innings.length - 1] ?? null;
}

function bowlerOptions(st: MatchState, inn: InningsState): BowlerOption[] {
  const team = st.teams[inn.bowling];
  const cond = st.conditions;
  const options: BowlerOption[] = [];
  for (let i = 0; i < team.xi.length; i++) {
    if (i === team.keeper) continue;
    const p = team.xi[i];
    const line = inn.bowl[i];
    // Conditions: a turning pitch makes spin cheaper, dew in the chase makes it dearer.
    const tilt = p.type === 'PACE' ? 0.6 * cond.spin : -1.2 * cond.spin + (inn.target !== null ? 1.5 * cond.dew : 0);
    // Today's figures: a bowler being taken apart is used less, one among the wickets more.
    let today = 0;
    if (line && line.balls >= 6) {
      today = Math.max(-0.15, Math.min(0.3, (line.runs / line.balls - 1.5) * 0.25)) - 0.06 * Math.min(line.wickets, 3);
    }
    const shift = tilt + today;
    options.push({
      index: i,
      cost: [p.bowlCost[0] + shift, p.bowlCost[1] + shift, p.bowlCost[2] + shift],
      quota: MAX_OVERS_PER_BOWLER - (line ? line.overs : 0),
      frontline: p.canBowl,
    });
  }
  return options;
}

function superOverBowler(st: MatchState, inn: InningsState): number {
  const team = st.teams[inn.bowling];
  const barred = st.superOver[inn.bowling].bowler;
  let best = -1;
  for (let i = 0; i < team.xi.length; i++) {
    if (i === team.keeper || i === barred) continue;
    if (best < 0 || team.xi[i].bowlCost[DEATH] < team.xi[best].bowlCost[DEATH]) best = i;
  }
  return best;
}

function isEligible(st: MatchState, inn: InningsState, index: number): boolean {
  const team = st.teams[inn.bowling];
  if (index < 0 || index >= team.xi.length || index === team.keeper) return false;
  if (inn.superOver) return index !== st.superOver[inn.bowling].bowler;
  if (index === inn.lastBowler) return false;
  const options = bowlerOptions(st, inn);
  const at = options.findIndex((o) => o.index === index);
  if (at < 0 || options[at].quota <= 0) return false;
  const quotas = options.map((o) => o.quota);
  quotas[at] -= 1;
  return feasible(quotas, at, 20 - Math.floor(inn.balls / 6) - 1);
}

/** The bowler the engine would give the next over to. Pure: reading it changes nothing. */
function plannedBowler(st: MatchState, inn: InningsState): number {
  if (inn.superOver) return superOverBowler(st, inn);
  const over = Math.floor(inn.balls / 6);
  const options = bowlerOptions(st, inn);
  const planned = nextBowler(options, over, inn.lastBowler);
  if (planned >= 0) return planned;
  // No complete plan exists (it cannot happen with a legal XI): bowl whoever is allowed.
  const fallback = options.filter((o) => o.quota > 0 && o.index !== inn.lastBowler).sort((a, b) => a.cost[1] - b.cost[1])[0];
  return fallback ? fallback.index : options[0].index;
}

export interface BowlerChoice {
  playerId: string;
  name: string;
  type: MatchPlayer['type'];
  bowl: number;
  /** "2.0" */
  overs: string;
  runs: number;
  wickets: number;
  oversLeft: number;
  /** True for the bowler the engine would pick. */
  recommended: boolean;
}

/**
 * Who may bowl the over that is about to start. Empty while an over is in
 * progress, before the toss decision and after the match.
 */
export function eligibleBowlers(st: MatchState): BowlerChoice[] {
  const inn = currentInnings(st);
  if (!inn || inn.bowler >= 0) return [];
  const team = st.teams[inn.bowling];
  const planned = plannedBowler(st, inn);
  const out: BowlerChoice[] = [];
  team.xi.forEach((p, i) => {
    if (!isEligible(st, inn, i)) return;
    const line = inn.bowl[i];
    const balls = line ? line.balls : 0;
    out.push({
      playerId: p.id,
      name: p.name,
      type: p.type,
      bowl: p.bowl,
      overs: `${Math.floor(balls / 6)}.${balls % 6}`,
      runs: line ? line.runs : 0,
      wickets: line ? line.wickets : 0,
      oversLeft: inn.superOver ? 1 : MAX_OVERS_PER_BOWLER - (line ? line.overs : 0),
      recommended: i === planned,
    });
  });
  return out;
}

/** The bowler the engine will use for the next over unless chooseBowler() overrides it. */
export function suggestedBowler(st: MatchState): BowlerChoice | null {
  return eligibleBowlers(st).find((b) => b.recommended) ?? null;
}

/**
 * The user's choice of bowler for the over about to start. Returns false (and
 * changes nothing) when it is not the start of an over, the user's side is not
 * bowling, or the player is not eligible.
 */
export function chooseBowler(st: MatchState, playerId: string): boolean {
  const inn = currentInnings(st);
  if (!inn || inn.bowler >= 0 || st.userSide === null || st.userSide !== inn.bowling) return false;
  const index = st.teams[inn.bowling].xi.findIndex((p) => p.id === playerId);
  if (!isEligible(st, inn, index)) return false;
  st.pick = index;
  recordDecision(st, { seq: st.seq, kind: 'bowler', side: inn.bowling, value: playerId });
  return true;
}

/** Sets the batting intent of a side (default: the user's). It stays until changed; 'auto' hands it back to the engine. */
export function setIntent(st: MatchState, intent: Intent, side: Side | null = st.userSide): boolean {
  if (side === null || st.status === 'complete') return false;
  if (st.intent[side] === intent) return true;
  st.intent[side] = intent;
  recordDecision(st, { seq: st.seq, kind: 'intent', side, value: intent });
  return true;
}

function recordDecision(st: MatchState, d: Decision): void {
  // A later choice for the same ball replaces an earlier one.
  const last = st.decisions[st.decisions.length - 1];
  if (last && last.seq === d.seq && last.kind === d.kind && last.side === d.side) st.decisions.pop();
  st.decisions.push(d);
}

/**
 * How hard the batting side goes when left to itself: 0 is normal for the phase,
 * +1 all-out attack, -1 shut up shop. First innings: wickets in hand against
 * what sides usually have left at this point. Chase: the runs still needed
 * against what a side batting normally would expect to make from here.
 */
export function autoAggression(inn: InningsState): number {
  const ballsLeft = inn.maxBalls - inn.balls;
  if (inn.superOver) {
    if (inn.target === null) return 0.9;
    const perBall = (inn.target - inn.runs) / Math.max(1, ballsLeft);
    return perBall > 2.5 ? 1.3 : perBall > 1.5 ? 0.9 : 0.3;
  }
  const inHand = 10 - inn.wickets;
  if (inn.target === null) {
    const over = Math.min(19, Math.floor(inn.balls / 6));
    const next = Math.min(19, over + 1);
    const expected = WICKETS_DOWN[over] + (WICKETS_DOWN[next] - WICKETS_DOWN[over]) * ((inn.balls % 6) / 6);
    let a = 0.16 * (expected - inn.wickets);
    if (over < 6 && inn.wickets >= 3) a -= 0.15;
    if (ballsLeft <= 24) a += 0.05 * (inHand - 4);
    if (ballsLeft <= 6) a += 0.15;
    return a < -0.7 ? -0.7 : a > 0.7 ? 0.7 : a;
  }
  const need = inn.target - inn.runs;
  const wicketFactor = Math.max(0.4, Math.min(1, 0.55 + (0.45 * inHand) / (1.6 + ballsLeft / 18)));
  const x = need / (RUNS_TO_COME[ballsLeft] * wicketFactor);
  let a = 0;
  if (x > 1.04) a = Math.min(1.5, (x - 1.04) * 2.4) * (0.45 + 0.55 * (1 - ballsLeft / 120));
  else if (x < 0.92) a = Math.max(-0.6, (x - 0.92) * 1.6);
  if (ballsLeft <= 6) {
    const perBall = need / ballsLeft;
    if (perBall > 3) a = Math.max(a, 1.2);
    else if (perBall <= 1) a = Math.min(a, -0.3);
  }
  return a;
}

// ---------------------------------------------------------------- one ball

const oversText = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

function dismissalText(d: Dismissal, fielding: TeamState): string {
  const bowler = d.bowler >= 0 ? shortName(fielding.xi[d.bowler].name) : '';
  const fielder = d.fielder >= 0 ? `${d.fielder === fielding.keeper ? '†' : ''}${shortName(fielding.xi[d.fielder].name)}` : '';
  switch (d.kind) {
    case 'bowled': return `b ${bowler}`;
    case 'lbw': return `lbw b ${bowler}`;
    case 'caught': return `c ${fielder} b ${bowler}`;
    case 'caught and bowled': return `c & b ${bowler}`;
    case 'stumped': return `st ${fielder} b ${bowler}`;
    case 'hit wicket': return `hit wicket b ${bowler}`;
    default: return fielder ? `run out (${fielder})` : 'run out';
  }
}

export { dismissalText, oversText };

function closeOver(inn: InningsState, tags: EventTag[] | null): void {
  const line = inn.bowl[inn.bowler] as BowlLine;
  if (inn.overBalls === 6 && inn.overConceded === 0) {
    line.maidens += 1;
    if (tags) tags.push('MAIDEN');
  }
  inn.overs.push({ runs: inn.overRuns, wickets: inn.overWickets, bowler: inn.bowler });
  inn.lastBowler = inn.bowler;
  inn.bowler = -1;
  inn.overBalls = 0;
  inn.overRuns = 0;
  inn.overConceded = 0;
  inn.overWickets = 0;
  inn.overExtras = false;
}

/** Anyone in the fielding XI except the bowler and the keeper, chosen by `u` in [0, 1). */
function outfielder(team: TeamState, bowler: number, u: number): number {
  const n = team.xi.length - 2;
  let k = Math.min(n - 1, Math.floor(u * n));
  for (let i = 0; i < team.xi.length; i++) {
    if (i === bowler || i === team.keeper) continue;
    if (k === 0) return i;
    k -= 1;
  }
  return bowler;
}

/**
 * Bowls one delivery and updates the state. Returns the event when `emit` is
 * true, otherwise null. The caller guarantees the match is live.
 */
function step(st: MatchState, emit: boolean): BallEvent | null {
  const inn = st.innings[st.innings.length - 1];
  const batTeam = st.teams[inn.batting];
  const bowlTeam = st.teams[inn.bowling];
  const tags: EventTag[] | null = emit ? [] : null;

  if (inn.bowler < 0) {
    const chosen = st.pick >= 0 && st.userSide === inn.bowling && isEligible(st, inn, st.pick) ? st.pick : plannedBowler(st, inn);
    inn.bowler = chosen;
    st.pick = -1;
    const line = inn.bowl[chosen] ?? (inn.bowl[chosen] = emptyBowl());
    line.overs += 1;
    if (inn.superOver) st.superOver[inn.bowling].bowler = chosen;
    if (tags && !inn.superOver && inn.balls === 114) tags.push('LAST_OVER');
  }

  const sIdx = inn.striker;
  const nIdx = inn.nonStriker;
  const bIdx = inn.bowler;
  const batter = batTeam.xi[sIdx];
  const bowler = bowlTeam.xi[bIdx];
  const batLine = inn.bat[sIdx] as BatLine;
  const bowlLine = inn.bowl[bIdx] as BowlLine;
  const part = inn.partnerships[inn.partnerships.length - 1];
  const overNo = Math.floor(inn.balls / 6);
  const ph = inn.superOver ? DEATH : phaseOfOver(overNo);
  const i2 = inn.target === null ? 0 : 1;
  const type = bowler.type === 'PACE' ? PACE : SPIN;
  const ex = EXTRAS[i2][type][ph];
  const cond = st.conditions;
  const setting = st.intent[inn.batting];
  const freeHit = inn.freeHit;
  let a = setting === 'auto' ? autoAggression(inn) : INTENT_LEVEL[setting];
  if (freeHit) a += 0.5;
  const seq = st.seq;
  st.seq += 1;
  const scoreBefore = inn.runs;
  const batBefore = batLine.runs;
  const partBefore = part.runs;

  let kind: 'legal' | 'wide' | 'noball' = 'legal';
  let batRuns = 0;
  let extraRuns = 0;
  let extraKind: ExtraKind | null = null;
  let wicketKind: DismissalKind | null = null;
  let outIdx = -1;
  let fielder = -1;
  let swap = false;
  /** Where the new batter goes after a wicket: true = the striker's end. */
  let newOnStrike = true;

  const bm = batter.batM[ph];
  const wm = bowler.bowlM[ph];
  const u = draw(st);
  const pWide = ex.wide * wm[WIDE] * WIDE_CORRECTION[i2][ph];
  const pNoBall = ex.noBall * wm[NOBALL];

  if (u < pWide) {
    kind = 'wide';
    extraKind = 'wide';
    extraRuns = pick(WIDE_RUNS, draw(st));
    inn.wides += extraRuns;
    bowlLine.wides += extraRuns;
    bowlLine.runs += extraRuns;
    inn.overConceded += extraRuns;
    inn.overExtras = true;
    if (extraRuns === 2) swap = true;
    const w = draw(st);
    if (type === SPIN && w < STUMPED_ON_WIDE && !freeHit) {
      wicketKind = 'stumped';
      outIdx = sIdx;
      fielder = bowlTeam.keeper;
    } else if (type === PACE && w < RUN_OUT_ON_WIDE) {
      wicketKind = 'run out';
      outIdx = nIdx;
      fielder = bowlTeam.keeper;
      newOnStrike = false;
    }
    if (tap && !inn.superOver) tap(i2, ph, 10, 0, extraRuns);
  } else if (u < pWide + pNoBall) {
    kind = 'noball';
    extraKind = 'noball';
    extraRuns = 1;
    inn.noBalls += 1;
    bowlLine.noBalls += 1;
    bowlLine.runs += 1;
    inn.overConceded += 1;
    inn.overExtras = true;
    // What the batter makes of it: the real distribution off no-balls, bent by his hitting.
    const w0 = NOBALL_BAT[0];
    const w1 = NOBALL_BAT[1];
    const w2 = NOBALL_BAT[2];
    const w3 = NOBALL_BAT[3];
    const w4 = NOBALL_BAT[4] * bm[FOUR];
    const w6 = NOBALL_BAT[5] * bm[SIX];
    let r = draw(st) * (w0 + w1 + w2 + w3 + w4 + w6);
    if ((r -= w6) < 0) batRuns = 6;
    else if ((r -= w4) < 0) batRuns = 4;
    else if ((r -= w3) < 0) batRuns = 3;
    else if ((r -= w2) < 0) batRuns = 2;
    else if ((r -= w1) < 0) batRuns = 1;
    batLine.balls += 1;
    inn.freeHit = true;
    if (batRuns === 1 || batRuns === 3) swap = true;
    if (tap && !inn.superOver) tap(i2, ph, 11, batRuns, batRuns + 1);
  } else {
    // A legal ball. Everything that bends the base rates is gathered in log space first.
    let l0 = 0;
    let l1 = 0;
    let l4 = 0;
    let l6 = 0;
    let lW = 0;
    if (a >= 0) {
      l4 += 0.3 * a;
      l6 += 0.55 * a;
      lW += 0.5 * a;
      l1 -= 0.22 * a;
      l0 += 0.04 * a;
    } else {
      l4 += 0.45 * a;
      l6 += 0.9 * a;
      lW += 0.55 * a;
      l1 -= 0.25 * a;
      l0 -= 0.1 * a;
    }
    // A new batter needs a few balls; one who is set scores more freely.
    const faced = batLine.balls;
    const raw = Math.exp(-faced / 7) * (ph === DEATH ? 0.5 : 1);
    l4 -= 0.22 * raw;
    l6 -= 0.38 * raw;
    lW += 0.22 * raw;
    l0 += 0.1 * raw;
    if (faced > 18) {
      const set = Math.min(1, (faced - 18) / 25);
      l4 += 0.07 * set;
      l6 += 0.12 * set;
    }
    // The surface, and who it suits.
    l4 += PITCH_FOUR * cond.pitch;
    l6 += PITCH_SIX * cond.pitch;
    l0 += PITCH_DOT * cond.pitch;
    lW += PITCH_WICKET * cond.pitch;
    if (type === SPIN) {
      l4 -= 1.2 * cond.spin;
      l6 -= 1.2 * cond.spin;
      lW += 0.6 * cond.spin;
    } else {
      l4 += 0.6 * cond.spin;
      l6 += 0.6 * cond.spin;
      lW -= 0.3 * cond.spin;
    }
    if (i2 === 1 && !inn.superOver) {
      const d = cond.dew * (type === SPIN ? 1.5 : 0.8);
      l4 += 0.9 * d;
      l6 += 1.1 * d;
      lW -= 0.7 * d;
      l0 -= 0.3 * d;
    }
    // Form on the day and the home crowd.
    const fb = batter.form;
    const fw = bowler.form;
    l4 += 0.07 * fb - 0.05 * fw;
    l6 += 0.09 * fb - 0.06 * fw;
    lW += -0.09 * fb + 0.08 * fw;
    l0 += -0.03 * fb + 0.04 * fw;
    const edge = batTeam.home ? cond.homeEdge : bowlTeam.home ? -cond.homeEdge : 0;
    l4 += edge;
    l6 += edge;
    lW -= edge;

    const base = BASE[i2][type][ph];
    const corr = CORRECTION[i2][ph];
    const vs = batter.vs[type];
    const w0 = base[DOT] * bm[DOT] * wm[DOT] * corr[DOT] * vs[0] * Math.exp(l0);
    const w1 = base[ONE] * bm[ONE] * wm[ONE] * corr[ONE] * Math.exp(l1);
    const w2 = base[TWO] * bm[TWO] * wm[TWO] * corr[TWO];
    const w3 = base[THREE] * bm[THREE] * wm[THREE] * corr[THREE];
    const w4 = base[FOUR] * bm[FOUR] * wm[FOUR] * corr[FOUR] * vs[1] * Math.exp(l4);
    const w6 = base[SIX] * bm[SIX] * wm[SIX] * corr[SIX] * vs[2] * Math.exp(l6);
    const wW = freeHit ? 0 : base[WKT] * bm[WKT] * wm[WKT] * corr[WKT] * vs[3] * Math.exp(lW);
    const wRO = ex.runOut * (a > 0 ? 1 + 0.5 * a : 1);
    const wB = ex.bye;
    const wL = ex.legBye;
    let r = draw(st) * (w0 + w1 + w2 + w3 + w4 + w6 + wW + wRO + wB + wL);

    inn.balls += 1;
    inn.overBalls += 1;
    batLine.balls += 1;
    bowlLine.balls += 1;
    part.balls += 1;
    inn.freeHit = false;

    if ((r -= wW) < 0) {
      const k = draw(st);
      const table = KINDS[type][ph];
      let ki = 0;
      while (ki < table.length - 1 && k >= table[ki]) ki += 1;
      wicketKind = KIND_ORDER[ki];
      outIdx = sIdx;
      if (wicketKind === 'caught') {
        const f = draw(st);
        const keeperShare = KEEPER_CATCH[type];
        fielder = f < keeperShare ? bowlTeam.keeper : outfielder(bowlTeam, bIdx, (f - keeperShare) / (1 - keeperShare));
      } else if (wicketKind === 'stumped') fielder = bowlTeam.keeper;
      else if (wicketKind === 'caught and bowled') fielder = bIdx;
    } else if ((r -= wRO) < 0) {
      wicketKind = 'run out';
      batRuns = pick(RUNOUT_RUNS, draw(st));
      // After the completed runs the batters attempt one more. The wicket is put down at one end;
      // the new batter arrives there, and whoever survives is at the other.
      const strikerAtKeeperEnd = batRuns % 2 === 0;
      const keeperEnd = draw(st) < 0.55;
      const crossed = draw(st) < 0.6;
      // Running towards the keeper's end is whoever stands at the bowler's end, and vice versa.
      const towards = keeperEnd ? (strikerAtKeeperEnd ? nIdx : sIdx) : (strikerAtKeeperEnd ? sIdx : nIdx);
      const leaving = towards === sIdx ? nIdx : sIdx;
      outIdx = crossed ? towards : leaving;
      newOnStrike = keeperEnd;
      const f = draw(st);
      fielder = f < 0.25 ? bowlTeam.keeper : outfielder(bowlTeam, -1, (f - 0.25) / 0.75);
    } else if ((r -= w6) < 0) batRuns = 6;
    else if ((r -= w4) < 0) batRuns = 4;
    else if ((r -= w3) < 0) batRuns = 3;
    else if ((r -= w2) < 0) batRuns = 2;
    else if ((r -= w1) < 0) batRuns = 1;
    else if ((r -= wB) < 0) {
      extraKind = 'bye';
      extraRuns = pick(BYE_RUNS, draw(st));
      inn.byes += extraRuns;
    } else if ((r -= wL) < 0) {
      extraKind = 'legbye';
      extraRuns = pick(LEGBYE_RUNS, draw(st));
      inn.legByes += extraRuns;
    }
    if (tap && !inn.superOver) {
      const code = wicketKind ? (wicketKind === 'run out' ? 7 : 6) : extraKind === 'bye' ? 8 : extraKind === 'legbye' ? 9 : batRuns === 6 ? 5 : batRuns;
      tap(i2, ph, code, batRuns, batRuns + extraRuns);
    }
    if (wicketKind !== 'run out' && ((batRuns + extraRuns) & 1) === 1 && batRuns < 4) swap = true;
    if (batRuns === 0 && (extraKind === null || extraKind === 'bye' || extraKind === 'legbye')) bowlLine.dots += 1;
    // Hat-trick watch: only wickets credited to the bowler keep a streak alive.
    if (wicketKind && wicketKind !== 'run out') {
      bowlLine.streak += 1;
      if (tags) {
        if (bowlLine.streak === 2) tags.push('ON_A_HAT_TRICK');
        else if (bowlLine.streak === 3) tags.push('HAT_TRICK');
      }
    } else bowlLine.streak = 0;
  }

  // Book the runs.
  const total = batRuns + extraRuns;
  if (batRuns) {
    batLine.runs += batRuns;
    bowlLine.runs += batRuns;
    inn.overConceded += batRuns;
    if (batRuns === 4) batLine.fours += 1;
    else if (batRuns === 6) batLine.sixes += 1;
    part.contributions[part.batters[0] === sIdx ? 0 : 1] += batRuns;
  }
  inn.runs += total;
  inn.overRuns += total;
  part.runs += total;
  if (!inn.superOver && overNo < 6) inn.powerplay.runs += total;

  // Book the wicket.
  let dismissal: Dismissal | null = null;
  let outLine: BatLine | null = null;
  if (wicketKind) {
    const credited = wicketKind !== 'run out';
    dismissal = { kind: wicketKind, bowler: credited ? bIdx : -1, fielder };
    outLine = inn.bat[outIdx] as BatLine;
    outLine.out = dismissal;
    if (credited) bowlLine.wickets += 1;
    inn.wickets += 1;
    inn.overWickets += 1;
    if (!inn.superOver && overNo < 6) inn.powerplay.wickets += 1;
    if (inn.superOver) st.superOver[inn.batting].out.push(outIdx);
    inn.fow.push({ wicket: inn.wickets, runs: inn.runs, balls: inn.balls, batter: outIdx });
    if (tags) {
      tags.push('WICKET');
      if (outLine.runs === 0) tags.push(outLine.balls <= 1 ? 'GOLDEN_DUCK' : 'DUCK');
    }
  }

  // Who faces next.
  const targetReached = inn.target !== null && inn.runs >= inn.target;
  const allOut = inn.wickets >= inn.maxWickets;
  if (wicketKind) {
    const survivor = outIdx === sIdx ? nIdx : sIdx;
    if (!allOut && !targetReached && inn.nextIn < inn.order.length) {
      const incoming = inn.order[inn.nextIn];
      inn.nextIn += 1;
      inn.bat[incoming] = emptyBat(inn.nextIn);
      if (wicketKind === 'run out') {
        inn.striker = newOnStrike ? incoming : survivor;
        inn.nonStriker = newOnStrike ? survivor : incoming;
      } else {
        // Bowled, lbw, caught, stumped, hit wicket: the new batter takes strike, whether or not the batters crossed.
        inn.striker = incoming;
        inn.nonStriker = survivor;
      }
      inn.partnerships.push({ wicket: inn.wickets + 1, runs: 0, balls: 0, batters: [inn.striker, inn.nonStriker], contributions: [0, 0] });
    } else if (wicketKind === 'run out') {
      inn.striker = survivor;
      inn.nonStriker = outIdx;
    }
  } else if (swap) {
    inn.striker = nIdx;
    inn.nonStriker = sIdx;
  }

  const oversDone = inn.balls >= inn.maxBalls;
  const inningsEnd = targetReached || allOut || oversDone;
  const overEnd = kind === 'legal' && inn.overBalls === 6;
  const overRuns = inn.overRuns;
  const overWickets = inn.overWickets;
  const ballInOver = kind === 'legal' ? inn.overBalls : inn.overBalls + 1;

  if (tags) {
    if (kind === 'wide') tags.push('WIDE');
    else if (kind === 'noball') tags.push('NO_BALL');
    if (freeHit) tags.push('FREE_HIT');
    if (batRuns === 4) tags.push('FOUR');
    else if (batRuns === 6) tags.push('SIX');
    else if (total === 0 && !wicketKind) tags.push('DOT');
    if (batBefore < 50 && batLine.runs >= 50 && batLine.runs < 100) tags.push('FIFTY');
    if (batBefore < 100 && batLine.runs >= 100) tags.push('HUNDRED');
    for (const [mark, tag] of [[50, 'TEAM_FIFTY'], [100, 'TEAM_HUNDRED'], [150, 'TEAM_150'], [200, 'TEAM_200'], [250, 'TEAM_250']] as Array<[number, EventTag]>) {
      if (scoreBefore < mark && inn.runs >= mark) tags.push(tag);
    }
    if (!wicketKind) {
      if (partBefore < 50 && part.runs >= 50 && part.runs < 100) tags.push('PARTNERSHIP_50');
      if (partBefore < 100 && part.runs >= 100) tags.push('PARTNERSHIP_100');
    }
    if (overEnd) {
      tags.push('OVER_END');
      if (!inn.superOver && inn.balls === 36) tags.push('POWERPLAY_END');
    }
    if (inn.superOver) tags.push('SUPER_OVER');
  }

  // End of over / innings bookkeeping.
  let bowlerFigures = '';
  if (emit) bowlerFigures = `${oversText(bowlLine.balls)}-${bowlLine.maidens + (overEnd && inn.overConceded === 0 ? 1 : 0)}-${bowlLine.runs}-${bowlLine.wickets}`;
  if (inningsEnd) {
    if (inn.overBalls > 0 || inn.overRuns > 0) closeOver(inn, overEnd ? tags : null);
    inn.closed = true;
  } else if (overEnd) {
    closeOver(inn, tags);
    const s = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = s;
  }
  if (inningsEnd) advance(st);
  const matchEnd = st.status === 'complete';

  if (!emit || !tags) return null;
  if (inningsEnd) tags.push('INNINGS_END');
  if (matchEnd) tags.push('MATCH_END');

  const cosmetic = { rng: mixSeed(st.seed, seq, 0x5eed) };
  const tracking = trackBall({
    rng: cosmetic,
    pace: type === PACE,
    bowlRating: bowler.bowl,
    turn: hashString(bowler.id) % 2 === 0 ? 1 : -1,
    phase: ph,
    kind,
    batRuns,
    extraKind,
    extraRuns,
    wicket: wicketKind,
    keeperCatch: wicketKind === 'caught' && fielder === bowlTeam.keeper,
    aggression: a,
    boundary: cond.boundary,
  });
  const chase = inn.target !== null
    ? {
      target: inn.target,
      need: Math.max(0, inn.target - inn.runs),
      ballsLeft: inn.maxBalls - inn.balls,
      requiredRate: inn.maxBalls > inn.balls ? Number((((inn.target - inn.runs) * 6) / (inn.maxBalls - inn.balls)).toFixed(2)) : 0,
    }
    : null;
  const outPlayer = outIdx >= 0 ? batTeam.xi[outIdx] : null;
  const wicket = dismissal && outPlayer && outLine
    ? {
      kind: dismissal.kind,
      playerOutId: outPlayer.id,
      playerOut: outPlayer.name,
      bowlerId: dismissal.bowler >= 0 ? bowler.id : null,
      fielderId: dismissal.fielder >= 0 ? bowlTeam.xi[dismissal.fielder].id : null,
      text: dismissalText(dismissal, bowlTeam),
      runs: outLine.runs,
      balls: outLine.balls,
    }
    : null;
  const next = st.innings[st.innings.length - 1];
  const score = { runs: inn.runs, wickets: inn.wickets, balls: inn.balls, overs: oversText(inn.balls) };
  const commentary = commentate({
    rng: cosmetic,
    recent: st.recent,
    bowler: shortName(bowler.name),
    striker: shortName(batter.name),
    kind,
    batRuns,
    extraKind,
    extraRuns,
    freeHit,
    nextIsFreeHit: inn.freeHit,
    wicket: wicket && outPlayer
      ? {
        kind: wicket.kind,
        out: shortName(outPlayer.name),
        fielder: dismissal && dismissal.fielder >= 0 ? shortName(bowlTeam.xi[dismissal.fielder].name) : null,
        runs: wicket.runs,
        balls: wicket.balls,
      }
      : null,
    track: tracking,
    tags,
    batter: { runs: batLine.runs, balls: batLine.balls, fours: batLine.fours, sixes: batLine.sixes },
    battingTeam: batTeam.code,
    bowlingTeam: bowlTeam.code,
    score,
    partnership: { runs: part.runs, balls: part.balls },
    chase: chase && !inningsEnd ? { need: chase.need, ballsLeft: chase.ballsLeft } : null,
    over: overEnd && !inningsEnd ? { number: overNo + 1, runs: overRuns, wickets: overWickets, bowlerFigures } : null,
    inningsEnd: inningsEnd && !matchEnd ? { target: next !== inn && next.target !== null ? next.target : null } : null,
    result: matchEnd && st.result ? st.result.text : null,
  });

  return {
    seq,
    innings: inn.no,
    superOver: inn.superOver,
    over: overNo,
    ball: ballInOver,
    label: `${overNo}.${ballInOver}`,
    battingTeamId: batTeam.id,
    bowlerId: bowler.id,
    bowler: bowler.name,
    strikerId: batter.id,
    striker: batter.name,
    nonStrikerId: batTeam.xi[nIdx].id,
    nonStriker: batTeam.xi[nIdx].name,
    legal: kind === 'legal',
    freeHit,
    runs: { bat: batRuns, extras: extraRuns, total },
    extra: extraKind ? { kind: extraKind, runs: extraRuns } : null,
    wicket,
    score,
    chase,
    intent: setting,
    commentary,
    tags,
    tracking,
    overEnd,
    inningsEnd,
    matchEnd,
  };
}

// ---------------------------------------------------------------- between innings

function ordinal(n: number): string {
  return ['first', 'second', 'third', 'fourth', 'fifth'][n - 1] ?? `${n}th`;
}

/** Called when an innings closes: starts the next one, or a Super Over, or settles the match. */
function advance(st: MatchState): void {
  const n = st.innings.length;
  const last = st.innings[n - 1];
  if (n % 2 === 1) {
    // First of a pair: the other side replies. In a Super Over the roles of the pair are already set.
    startInnings(st, last.bowling, last.runs + 1, last.superOver);
    return;
  }
  const first = st.innings[n - 2];
  if (last.runs === first.runs) {
    // Level: a Super Over, started by the side that batted second in the pair just played.
    startInnings(st, last.batting, null, true);
    return;
  }
  const main1 = st.innings[0];
  const main2 = st.innings[1];
  const tied = main1.runs === main2.runs;
  const winner: Side = last.runs > first.runs ? last.batting : first.batting;
  const winnerTeam = st.teams[winner];
  const loserTeam = st.teams[1 - winner];
  let text: string;
  let short: string;
  let byRuns: number | null = null;
  let byWickets: number | null = null;
  let ballsLeft: number | null = null;
  const superOvers = (n - 2) / 2;
  if (tied) {
    const which = superOvers > 1 ? `the ${ordinal(superOvers)} Super Over` : 'the Super Over';
    text = `Match tied, ${winnerTeam.name} won ${which}`;
    short = `Tied (${winnerTeam.code} won ${superOvers > 1 ? `Super Over ${superOvers}` : 'Super Over'})`;
  } else if (main2.runs > main1.runs) {
    byWickets = 10 - main2.wickets;
    ballsLeft = 120 - main2.balls;
    const wickets = `${byWickets} wicket${byWickets === 1 ? '' : 's'}`;
    text = `${winnerTeam.name} won by ${wickets}${ballsLeft > 0 ? ` with ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'} left` : ' off the last ball'}`;
    short = `${winnerTeam.code} won by ${byWickets} wkt${byWickets === 1 ? '' : 's'}`;
  } else {
    byRuns = main1.runs - main2.runs;
    text = `${winnerTeam.name} won by ${byRuns} run${byRuns === 1 ? '' : 's'}`;
    short = `${winnerTeam.code} won by ${byRuns} run${byRuns === 1 ? '' : 's'}`;
  }
  st.status = 'complete';
  st.result = {
    winner,
    winnerId: winnerTeam.id,
    loserId: loserTeam.id,
    tied,
    superOvers,
    byRuns,
    byWickets,
    ballsLeft,
    text,
    short,
    playerOfTheMatch: playerOfTheMatch(st, winner),
  };
}

/** Match points for one player from the two match innings (Super Overs do not count towards records). */
export function matchPoints(st: MatchState, side: Side, index: number): { points: number; line: string } {
  let points = 0;
  const bits: string[] = [];
  for (const inn of st.innings.slice(0, 2)) {
    if (inn.batting === side) {
      const b = inn.bat[index];
      if (b && (b.balls > 0 || b.out)) {
        const sr = b.balls >= 6 ? Math.max(0.6, Math.min(1.5, b.runs / b.balls / 1.5)) : 1;
        points += b.runs * (0.6 + 0.4 * sr) + (b.runs >= 100 ? 20 : b.runs >= 50 ? 8 : 0);
        if (b.runs >= 15) bits.push(`${b.runs}${b.out ? '' : '*'} (${b.balls})`);
      }
    } else {
      const w = inn.bowl[index];
      if (w && w.balls > 0) {
        const economy = (w.runs * 6) / w.balls;
        points += w.wickets * 22 + (w.wickets >= 3 ? 8 : 0) + w.maidens * 10;
        if (w.balls >= 12) points += Math.max(-10, (9 - economy) * (w.balls / 6) * 2);
        if (w.wickets > 0 || economy < 7) bits.push(`${w.wickets}/${w.runs}`);
      }
      for (const line of inn.bat) {
        if (line && line.out && line.out.fielder === index && line.out.kind !== 'caught and bowled') points += 6;
      }
    }
  }
  return { points, line: bits.join(' & ') };
}

function playerOfTheMatch(st: MatchState, winner: Side): ResultInfo['playerOfTheMatch'] {
  let best = { side: winner, index: 0, points: -Infinity, line: '' };
  for (const side of [0, 1] as Side[]) {
    st.teams[side].xi.forEach((_, index) => {
      const { points, line } = matchPoints(st, side, index);
      // The award almost always goes to the winning side.
      const weighted = side === winner ? points * 1.25 : points;
      if (weighted > best.points) best = { side, index, points: weighted, line };
    });
  }
  const p = st.teams[best.side].xi[best.index];
  return { playerId: p.id, name: p.name, teamId: st.teams[best.side].id, line: best.line, points: Math.round(best.points) };
}

// ---------------------------------------------------------------- public stepping API

/** Bowls the next ball and returns its event, or null when the match is over or waiting for the toss decision. */
export function nextBall(st: MatchState): BallEvent | null {
  if (st.status !== 'live') return null;
  return step(st, true);
}

function run(st: MatchState, until: (inn: InningsState, start: InningsState) => boolean): BallEvent[] {
  const events: BallEvent[] = [];
  if (st.status === 'toss') decideToss(st);
  if (st.status !== 'live') return events;
  const emit = st.detail === 'full';
  const start = st.innings[st.innings.length - 1];
  for (;;) {
    const event = step(st, emit);
    if (event) events.push(event);
    if (st.status !== 'live') break;
    if (until(st.innings[st.innings.length - 1], start)) break;
  }
  return events;
}

/** Plays to the end of the current over (or the innings, if it ends first). Events are returned in 'full' detail only. */
export function playOver(st: MatchState): BallEvent[] {
  return run(st, (inn, start) => inn !== start || inn.overBalls === 0 && inn.bowler < 0);
}

/** Plays to the end of the current innings. */
export function playInnings(st: MatchState): BallEvent[] {
  return run(st, (inn, start) => inn !== start);
}

/** Plays the match out, Super Overs included. */
export function finishMatch(st: MatchState): BallEvent[] {
  return run(st, () => false);
}

/** Instant play: a whole match from a setup. `detail: 'summary'` skips the per-ball events. */
export function simulateMatch(setup: MatchSetup): { state: MatchState; events: BallEvent[] } {
  const state = createMatch(setup);
  const events = finishMatch(state);
  return { state, events };
}

/** True between innings: one has closed and the next has not had a ball bowled. */
export function isInningsBreak(st: MatchState): boolean {
  const inn = currentInnings(st);
  return !!inn && st.innings.length > 1 && inn.balls === 0 && inn.bowler < 0 && inn.runs === 0;
}

/**
 * Replays a match from its toss, re-applying the user's recorded decisions at
 * the balls they were made, and returns every event up to where `st` stands.
 * Lets a reloaded match rebuild its ball-by-ball feed, and a finished one be
 * watched again, without storing the events.
 */
export function replay(st: MatchState): { state: MatchState; events: BallEvent[] } {
  const copy: MatchState = {
    ...st,
    rng: st.rng0,
    status: 'toss',
    teams: JSON.parse(JSON.stringify(st.teams)) as [TeamState, TeamState],
    toss: { ...st.toss, decision: null },
    innings: [],
    seq: 0,
    intent: ['auto', 'auto'],
    pick: -1,
    decisions: [],
    recent: [],
    superOver: [{ out: [], bowler: -1 }, { out: [], bowler: -1 }],
    result: null,
    detail: 'full',
  };
  const events: BallEvent[] = [];
  if (st.toss.decision === null) return { state: copy, events };
  decideToss(copy, st.toss.decision);
  let next = 0;
  while (copy.status === 'live' && copy.seq < st.seq) {
    while (next < st.decisions.length && st.decisions[next].seq <= copy.seq) {
      const d = st.decisions[next];
      next += 1;
      if (d.kind === 'intent') setIntent(copy, d.value as Intent, d.side);
      else {
        const inn = currentInnings(copy);
        if (inn && inn.bowler < 0) {
          copy.pick = copy.teams[d.side].xi.findIndex((p) => p.id === d.value);
          copy.decisions.push(d);
        }
      }
    }
    const event = step(copy, true);
    if (event) events.push(event);
  }
  return { state: copy, events };
}
