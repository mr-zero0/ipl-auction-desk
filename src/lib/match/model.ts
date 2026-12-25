import type { BatSplit, BowlSplit, PlayerProfile, PlayerProfiles } from '@/lib/profile-types';
import { slug } from '@/lib/slug';
import type { Player } from '@/lib/types';
import {
  BASE, DEATH, DOT, FOUR, LEAGUE_BAT, LEAGUE_BOWL, NOBALL, ONE, OUTCOMES, PACE, PHASE_KEYS, RUNS, SIX, SPIN, THREE, TWO,
  TYPE_SPLIT, WIDE, WKT,
} from './rates';
import type { LeagueBaseline, MatchPlayer } from './types';

/**
 * Player model: turns a Player (0-100 ratings, role, bowling type, career
 * strike rate) and, when there is one, his real PlayerProfile into multipliers
 * on the league base rates.
 *
 * Ratings give the prior. The profile's real phase splits pull each multiplier
 * towards what the player actually does, with a weight of balls / (balls + K):
 * a handful of balls barely moves it, a few hundred all but replace the prior.
 */

/** A rating of at least this, or the BOWL / AR role, makes a player a bowling option. */
export const BOWLING_OPTION_MIN = 35;

/** Prior strength in balls for each profile-driven multiplier (bigger = trust the rating longer). */
const K_BAT = { dot: 50, four: 90, six: 110, out: 220 };
const K_BOWL = { dot: 60, four: 110, six: 140, wicket: 260, wide: 150, noBall: 400 };
const K_VS = { dot: 80, four: 150, six: 150, out: 300 };

/** Batting rating minus 75 below which a player is a tail-ender for the dismissal curve. */
const TAIL_FROM = -20;

/** Runs a wicket is worth to the fielding side in each phase, for ranking bowlers. */
const WICKET_VALUE = [6, 5, 3.5];

export function playerKey(p: Player): string {
  const key = (p as Player & { key?: unknown }).key;
  return typeof key === 'string' && key ? key : slug(p.name);
}

export function canBowl(p: Pick<Player, 'role' | 'bowl'>): boolean {
  if (p.role === 'WK') return false;
  return p.role === 'BOWL' || p.role === 'AR' || p.bowl >= BOWLING_OPTION_MIN;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

/** Batting multipliers from ratings alone: [dot, 1, 2, 3, 4, 6, wicket]. */
export function battingPrior(p: Player): number[] {
  const d = clamp(p.bat - 75, -70, 25);
  // Among batters a rating point is worth about 1.25% on the chance of getting out. Below them the slope
  // flattens: real No. 9-11s are dismissed about one and a half times as often per ball, not twice or more.
  const out = -0.0125 * Math.max(d, TAIL_FROM) - 0.004 * Math.min(0, d - TAIL_FROM);
  const m = [-0.006 * d, 0.002 * d, 0.002 * d, 0, 0.0105 * d, 0.015 * d, out];
  // Style: a career strike rate well above what the rating implies marks a hitter
  // (more sixes, more risk, fewer singles); well below marks an accumulator.
  const sr = p.stats.strikeRate;
  if (sr > 0 && p.stats.runs > 0) {
    const confidence = Math.min(1, p.stats.runs / 400);
    const z = clamp((sr - (96 + 0.5 * p.bat)) / 28, -1.2, 1.2) * confidence;
    m[SIX] += 0.28 * z;
    m[FOUR] += 0.06 * z;
    m[WKT] += 0.14 * z;
    m[ONE] -= 0.09 * z;
    m[DOT] += 0.05 * z;
  }
  return m.map(Math.exp);
}

/** Bowling multipliers from ratings alone: [dot, 1, 2, 3, 4, 6, wicket, wide, no-ball]. */
export function bowlingPrior(p: Player): number[] {
  const e = clamp(p.bowl - 78, -60, 22);
  return [0.005 * e, 0, 0, 0, -0.0095 * e, -0.0115 * e, 0.01 * e, -0.004 * e, -0.004 * e].map(Math.exp);
}

const posterior = (count: number, balls: number, priorRate: number, k: number) => (count + k * priorRate) / (balls + k);

function blendBatting(prior: number[], phase: number, split: BatSplit | undefined): number[] {
  const m = prior.slice();
  if (!split || !(split.balls > 0)) return m;
  const league = LEAGUE_BAT[phase];
  m[DOT] = posterior(split.dots, split.balls, league.dot * prior[DOT], K_BAT.dot) / league.dot;
  m[FOUR] = posterior(split.fours, split.balls, league.four * prior[FOUR], K_BAT.four) / league.four;
  m[SIX] = posterior(split.sixes, split.balls, league.six * prior[SIX], K_BAT.six) / league.six;
  m[WKT] = posterior(split.outs, split.balls, league.out * prior[WKT], K_BAT.out) / league.out;
  return m;
}

function blendBowling(prior: number[], type: number, phase: number, split: BowlSplit | undefined): number[] {
  const m = prior.slice();
  if (!split || !(split.balls > 0)) return m;
  const league = LEAGUE_BOWL[type][phase];
  const deliveries = split.balls + split.wides + split.noballs;
  m[DOT] = posterior(split.dots, split.balls, league.dot * prior[DOT], K_BOWL.dot) / league.dot;
  m[FOUR] = posterior(split.fours, split.balls, league.four * prior[FOUR], K_BOWL.four) / league.four;
  m[SIX] = posterior(split.sixes, split.balls, league.six * prior[SIX], K_BOWL.six) / league.six;
  m[WKT] = posterior(split.wickets, split.balls, league.wicket * prior[WKT], K_BOWL.wicket) / league.wicket;
  m[WIDE] = posterior(split.wides, deliveries, league.wide * prior[WIDE], K_BOWL.wide) / league.wide;
  m[NOBALL] = posterior(split.noballs, deliveries, league.noBall * prior[NOBALL], K_BOWL.noBall) / league.noBall;
  return m;
}

/** How much better or worse than expected the batter does against pace and spin: [type][dot, four, six, wicket]. */
function versus(profile: PlayerProfile | undefined): number[][] {
  const neutral = [[1, 1, 1, 1], [1, 1, 1, 1]];
  const bat = profile?.bat;
  if (!bat) return neutral;
  let balls = 0;
  let dots = 0;
  let fours = 0;
  let sixes = 0;
  let outs = 0;
  for (const key of PHASE_KEYS) {
    const s = bat.phases[key];
    if (!s) continue;
    balls += s.balls;
    dots += s.dots;
    fours += s.fours;
    sixes += s.sixes;
    outs += s.outs;
  }
  if (balls < 30) return neutral;
  const own = { dot: dots / balls, four: fours / balls, six: sixes / balls, out: outs / balls };
  return [bat.vsPace, bat.vsSpin].map((split, type) => {
    if (!split || !(split.balls > 0)) return [1, 1, 1, 1];
    const t = TYPE_SPLIT[type];
    const rel = (count: number, expected: number, k: number) =>
      (expected > 0 ? clamp(posterior(count, split.balls, expected, k) / expected, 0.6, 1.6) : 1);
    return [
      rel(split.dots, own.dot * t.dot, K_VS.dot),
      rel(split.fours, own.four * t.four, K_VS.four),
      rel(split.sixes, own.six * t.six, K_VS.six),
      rel(split.outs, own.out * t.wicket, K_VS.out),
    ];
  });
}

/**
 * Batting position a profile slot stands for. Openers share slot 0 (positions 1
 * and 2, so 1.5); slot 1 is No. 3, slot 2 is No. 4 and so on down to No. 11.
 */
export function slotPosition(index: number): number {
  return index === 0 ? 1.5 : index + 2;
}

/** Mean batting position over a profile's innings, and how many innings that rests on. */
export function profilePosition(profile: PlayerProfile | undefined): { position: number; innings: number } {
  const positions = profile?.bat?.positions;
  let total = 0;
  let weighted = 0;
  if (positions) {
    positions.forEach((n, i) => {
      total += n;
      weighted += n * slotPosition(i);
    });
  }
  return { position: total > 0 ? weighted / total : 0, innings: total };
}

function preferredSlot(profile: PlayerProfile | undefined): number {
  const { position, innings } = profilePosition(profile);
  return innings >= 5 ? position : 0;
}

export interface RawPlayer {
  player: Player;
  key: string;
  /** [phase][7] and [phase][9], before centring on a league. */
  batM: number[][];
  bowlM: number[][];
  vs: number[][];
  slot: number;
}

export function rawPlayer(p: Player, profiles?: PlayerProfiles): RawPlayer {
  const key = playerKey(p);
  const profile = profiles?.[key];
  const batPrior = battingPrior(p);
  const bowlPrior = bowlingPrior(p);
  const type = p.bowlingType === 'PACE' ? PACE : SPIN;
  return {
    player: p,
    key,
    batM: PHASE_KEYS.map((phaseKey, phase) => blendBatting(batPrior, phase, profile?.bat?.phases?.[phaseKey])),
    bowlM: PHASE_KEYS.map((phaseKey, phase) => blendBowling(bowlPrior, type, phase, profile?.bowl?.phases?.[phaseKey])),
    vs: versus(profile),
    slot: preferredSlot(profile),
  };
}

/** Expected cost per ball of a bowler with these multipliers, against an average batter. */
export function bowlingCost(type: number, phase: number, bowlM: number[]): number {
  const base = BASE[0][type][phase];
  let total = 0;
  let runs = 0;
  let wicket = 0;
  for (let k = 0; k < OUTCOMES; k++) {
    const w = base[k] * bowlM[k];
    total += w;
    runs += w * RUNS[k];
    if (k === WKT) wicket = w;
  }
  return (runs - WICKET_VALUE[phase] * wicket) / total;
}

/** Expected runs per ball at the death against average pace bowling, less a charge for getting out. */
export function hittingPower(batM: number[]): number {
  const base = BASE[0][PACE][DEATH];
  let total = 0;
  let runs = 0;
  let wicket = 0;
  for (let k = 0; k < OUTCOMES; k++) {
    const w = base[k] * batM[k];
    total += w;
    runs += w * RUNS[k];
    if (k === WKT) wicket = w;
  }
  return (runs - 3 * wicket) / total;
}

export const NEUTRAL_BASELINE: LeagueBaseline = {
  bat: [0, 1, 2].map(() => new Array<number>(OUTCOMES).fill(1)),
  bowl: [0, 1, 2].map(() => new Array<number>(OUTCOMES + 2).fill(1)),
};

/** A raw player centred on a league baseline, ready for the ball model. `form` is drawn by the caller. */
export function toMatchPlayer(raw: RawPlayer, baseline: LeagueBaseline, form = 0): MatchPlayer {
  const p = raw.player;
  const type = p.bowlingType === 'PACE' ? PACE : SPIN;
  const batM = raw.batM.map((row, phase) => row.map((m, k) => m / baseline.bat[phase][k]));
  const bowlM = raw.bowlM.map((row, phase) => row.map((m, k) => m / baseline.bowl[phase][k]));
  return {
    id: p.id,
    name: p.name,
    key: raw.key,
    role: p.role,
    type: p.bowlingType ?? null,
    overseas: p.isOverseas,
    bat: p.bat,
    bowl: p.bowl,
    batM,
    bowlM,
    vs: raw.vs,
    form,
    bowlCost: bowlM.map((row, phase) => bowlingCost(type, phase, row)),
    hitting: hittingPower(batM[DEATH]),
    slot: raw.slot,
    canBowl: canBowl(p),
  };
}

export { DOT, FOUR, ONE, SIX, THREE, TWO, WKT };
