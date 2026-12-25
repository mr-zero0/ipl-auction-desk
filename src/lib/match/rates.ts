import benchmarks from './data/benchmarks.json';
import calibration from './data/calibration.json';

/**
 * Base rates of the ball model, read from data/benchmarks.json (real IPL
 * ball-by-ball records, built by scripts/data/benchmarks.mjs).
 *
 * A legal ball has ten possible results. Seven are "clean" outcomes that
 * player skill, intent and conditions bend: dot, 1, 2, 3, 4, 6 and a
 * bowler-credited wicket. Three happen at a fixed base rate: run out, bye and
 * leg-bye. Wides and no-balls are decided before all of that, per delivery.
 */

export const DOT = 0;
export const ONE = 1;
export const TWO = 2;
export const THREE = 3;
export const FOUR = 4;
export const SIX = 5;
export const WKT = 6;
/** Bowling multipliers carry two more slots after the seven outcomes. */
export const WIDE = 7;
export const NOBALL = 8;
export const OUTCOMES = 7;
/** Runs off the bat for each clean outcome index. */
export const RUNS = [0, 1, 2, 3, 4, 6, 0];

export const PP = 0;
export const MID = 1;
export const DEATH = 2;
export const PHASE_KEYS = ['pp', 'mid', 'death'] as const;
export const PACE = 0;
export const SPIN = 1;

export function phaseOfOver(over: number): number {
  return over < 6 ? PP : over < 15 ? MID : DEATH;
}

type PhaseKey = (typeof PHASE_KEYS)[number];
type BatKey = '0' | '1' | '2' | '3' | '4' | '6';
const BAT_KEYS: BatKey[] = ['0', '1', '2', '3', '4', '6'];

const all = benchmarks.phases.all;
const byInnings = [benchmarks.phases['1'], benchmarks.phases['2']];
const byType = [benchmarks.bowlerType.pace, benchmarks.bowlerType.spin];
const safeRatio = (a: number, b: number) => (b > 0 ? a / b : 1);

export interface Extras {
  wide: number;
  noBall: number;
  bye: number;
  legBye: number;
  runOut: number;
}

function buildBase() {
  const base: number[][][][] = [];
  const extras: Extras[][][] = [];
  const runOutOne = benchmarks.overall.runOutRuns['1'];
  const runOutTwo = benchmarks.overall.runOutRuns['2'];
  for (let inn = 0; inn < 2; inn++) {
    base.push([]);
    extras.push([]);
    for (let type = 0; type < 2; type++) {
      base[inn].push([]);
      extras[inn].push([]);
      for (let p = 0; p < 3; p++) {
        const key: PhaseKey = PHASE_KEYS[p];
        const league = all[key];
        const mine = byInnings[inn][key];
        const typed = byType[type][key];
        const scaled = (k: BatKey) => typed.bat[k] * safeRatio(mine.bat[k], league.bat[k]);
        const wicket = typed.wicket * safeRatio(mine.wicket, league.wicket);
        const runOut = mine.runOut;
        const one = scaled('1') - runOut * runOutOne;
        const two = scaled('2') - runOut * runOutTwo;
        const three = scaled('3');
        const four = scaled('4');
        const six = scaled('6');
        const dot = 1 - (one + two + three + four + six + wicket + runOut + mine.bye + mine.legBye);
        base[inn][type].push([dot, one, two, three, four, six, wicket]);
        extras[inn][type].push({
          wide: typed.wide * safeRatio(mine.wide, league.wide),
          noBall: typed.noBall * safeRatio(mine.noBall, league.noBall),
          bye: mine.bye,
          legBye: mine.legBye,
          runOut,
        });
      }
    }
  }
  return { base, extras };
}

const built = buildBase();
/** BASE[innings 0|1][type PACE|SPIN][phase] -> probabilities of the seven clean outcomes on a legal ball. */
export const BASE: number[][][][] = built.base;
/** EXTRAS[innings][type][phase] */
export const EXTRAS: Extras[][][] = built.extras;

/** League per-ball rates used to turn a player's real splits into multipliers. */
export const LEAGUE_BAT = PHASE_KEYS.map((key) => ({
  dot: all[key].bat['0'],
  four: all[key].bat['4'],
  six: all[key].bat['6'],
  out: all[key].wicket + all[key].runOut,
}));
/** LEAGUE_BOWL[type][phase] */
export const LEAGUE_BOWL = byType.map((t) => PHASE_KEYS.map((key) => ({
  dot: t[key].bat['0'],
  four: t[key].bat['4'],
  six: t[key].bat['6'],
  wicket: t[key].wicket,
  wide: t[key].wide,
  noBall: t[key].noBall,
})));
/** How batters fare against each type relative to all bowling: TYPE_SPLIT[type] -> {dot, four, six, wicket}. */
export const TYPE_SPLIT = byType.map((t) => ({
  dot: safeRatio(t.all.bat['0'], benchmarks.overall.bat['0']),
  four: safeRatio(t.all.bat['4'], benchmarks.overall.bat['4']),
  six: safeRatio(t.all.bat['6'], benchmarks.overall.bat['6']),
  wicket: safeRatio(t.all.wicket, benchmarks.overall.wicket),
}));

type Cumulative = Array<[number, number]>;
function cumulative(shares: Record<string, number>, keys?: string[]): Cumulative {
  const entries = (keys ?? Object.keys(shares)).map((k) => [Number(k), (shares as Record<string, number | undefined>)[k] ?? 0] as [number, number]);
  const total = entries.reduce((s, e) => s + e[1], 0) || 1;
  let run = 0;
  return entries.map(([value, share]) => {
    run += share / total;
    return [value, run] as [number, number];
  });
}

export function pick(table: Cumulative, u: number): number {
  for (let i = 0; i < table.length; i++) if (u < table[i][1]) return table[i][0];
  return table[table.length - 1][0];
}

export const WIDE_RUNS = cumulative(benchmarks.overall.wideRuns);
export const BYE_RUNS = cumulative(benchmarks.overall.byeRuns);
export const LEGBYE_RUNS = cumulative(benchmarks.overall.legByeRuns);
export const RUNOUT_RUNS = cumulative(benchmarks.overall.runOutRuns);
/** Batter runs off a no-ball as outcome indices (dot..six). */
export const NOBALL_BAT = BAT_KEYS.map((k) => benchmarks.overall.noBallBat[k]);
/** Chance that a wide brings a stumping (spin) or a run out. */
export const WICKET_ON_WIDE = benchmarks.overall.wicketOnWide;

export const KIND_ORDER = ['caught', 'bowled', 'lbw', 'caught and bowled', 'stumped', 'hit wicket'] as const;
/** KINDS[type][phase] -> cumulative shares over KIND_ORDER for a bowler-credited wicket. */
export const KINDS: number[][][] = byType.map((t) => PHASE_KEYS.map((key) => {
  const shares = t[key].dismissals as Record<string, number | undefined>;
  const raw = KIND_ORDER.map((k) => shares[k] ?? 0);
  const total = raw.reduce((s, x) => s + x, 0) || 1;
  let run = 0;
  return raw.map((x) => (run += x / total));
}));

/** Per over (0-19): wickets normally down at its start, and the first-innings score by then. */
export const WICKETS_DOWN = benchmarks.overs.map((o) => o.wicketsDown);
export const PAR_SCORE = benchmarks.overs.map((o) => o.firstInningsScore);
/** Real scoring rate per ball in each over of a chase: the yardstick for "is the required rate comfortable". */
export const CHASE_RATE = benchmarks.overs.map((o) => o.second / 6);
/** RUNS_TO_COME[ballsLeft] for a chasing side batting normally, 0..120. */
export const RUNS_TO_COME: number[] = (() => {
  const out = new Array<number>(121).fill(0);
  for (let left = 1; left <= 120; left++) {
    const over = Math.floor((120 - left) / 6);
    out[left] = out[left - 1] + CHASE_RATE[over];
  }
  return out;
})();

/** POSITION_SHARE[phase][position 0-10]: who faces the balls in each phase of a real innings. */
export const POSITION_SHARE = PHASE_KEYS.map((key) => benchmarks.battingPosition.map((p) => p.phaseShare[key]));

export const LEAGUE = {
  firstInningsMean: benchmarks.league.firstInningsMean,
  chaseSuccess: benchmarks.league.chaseSuccess,
  fieldFirstShare: benchmarks.toss.fieldFirstShare,
  paceWicketShare: benchmarks.bowlerType.paceWicketShare,
  boundaryRate: benchmarks.league.boundaryRate,
  paceEconomy: benchmarks.bowlerType.pace.all.economy,
  spinEconomy: benchmarks.bowlerType.spin.all.economy,
};

/**
 * How strongly captains prefer pace to spin in each over, as the log-odds of the
 * real share of that over bowled by pace: about +2.4 for the first over, -0.8
 * just after the powerplay, +2.6 for the twentieth.
 */
export const PACE_PREFERENCE: number[] = benchmarks.bowlerType.byOver.map((o) => {
  const share = Math.min(0.97, Math.max(0.03, o.paceShare));
  return Math.log(share / (1 - share));
});

/**
 * The fitted part of the ball model (data/calibration.json), refitted with
 * `MATCH_FIT=1 npx vitest run src/lib/match/fit.test.ts` after any change to it.
 *
 * CORRECTION[innings][phase][outcome] makes a league of typical sides reproduce
 * the benchmark frequency of each result once intent, settling-in and pressure
 * have pushed the raw rates around. OVER_RUNS[innings][over] and
 * OVER_WICKETS[innings][over] give each over its place in the innings: a quiet
 * first over, the lull after the powerplay, the charge at the death.
 */
export const CORRECTION: number[][][] = calibration.correction;
export const WIDE_CORRECTION: number[][] = calibration.wide;
export const OVER_RUNS: number[][] = calibration.overRuns;
export const OVER_WICKETS: number[][] = calibration.overWickets;

export { benchmarks };
