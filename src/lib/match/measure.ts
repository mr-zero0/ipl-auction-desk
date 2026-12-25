import type { PlayerProfiles } from '@/lib/profile-types';
import { leagueBaseline } from './baseline';
import { createMatch, finishMatch, resolveLineup, setBallTap } from './engine';
import { mixSeed } from './rng';
import { phaseOfOver } from './rates';
import type { InningsState, MatchState, TeamInput } from './types';

/**
 * Plays a seeded batch of matches and reports the same figures that
 * scripts/data/benchmarks.mjs extracts from the real ball-by-ball records, so
 * the two can be laid side by side. Used by the calibration tests, by the
 * tool that fits data/calibration.json and to print the comparison table.
 */

export interface MeasureOptions {
  /** Squads to draw fixtures from; every side meets every other home and away in rotation. */
  teams: TeamInput[];
  matches: number;
  seed: number;
  profiles?: PlayerProfiles;
  /** Count every delivery by innings and phase as well. */
  perBall?: boolean;
}

export interface BallRates {
  /** Legal balls and all deliveries counted. */
  balls: number;
  deliveries: number;
  /** Per legal ball: runs off the bat (index 0-6; index 5 unused), bowler-credited wicket, run out, bye, leg-bye. */
  bat: number[];
  wicket: number;
  runOut: number;
  bye: number;
  legBye: number;
  /** Per delivery. */
  wide: number;
  noBall: number;
  /** Runs per over. */
  runRate: number;
  /** Clean outcome frequencies per legal ball in engine order: dot, 1, 2, 3, 4, 6, bowler wicket. */
  clean: number[];
}

export interface InningsFigures {
  n: number;
  mean: number;
  sd: number;
  median: number;
  share200: number;
  share180: number;
  shareUnder150: number;
  allOutRate: number;
  wickets: number;
  wicketsSd: number;
  extras: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  powerplayRuns: number;
  powerplayWickets: number;
  middleRuns: number;
  middleWickets: number;
  deathRuns: number;
  deathWickets: number;
  ballsFaced: number;
}

export interface Measured {
  matches: number;
  first: InningsFigures;
  second: InningsFigures;
  results: {
    chaseSuccess: number;
    tieRate: number;
    chaseByTarget: Record<string, { n: number; success: number }>;
    marginRunsMean: number;
    ballsLeftWhenChasedMean: number;
    inningsRateCorrelation: number;
    homeWinShare: number;
  };
  toss: { fieldFirstShare: number; tossWinnerWinShare: number };
  individual: {
    highestScoreMean: number;
    highestScoreMedian: number;
    share50: number;
    share75: number;
    share100: number;
    fiftiesPerInnings: number;
    hundredsPerInnings: number;
    thirtyPlusPerInnings: number;
    duckRate: number;
    openingStandMean: number;
  };
  bowling: {
    spells: number;
    spellEconomyMean: number;
    spellEconomySd: number;
    shareUnder6: number;
    shareOver10: number;
    shareOver12: number;
    /** Share of four-over spells with 0, 1, 2, 3, 4, 5+ wickets. */
    spellWickets: number[];
    bowlersUsed: number;
    maidensPerInnings: number;
    /** Share of overs bowled by pace in the powerplay, the middle and at the death, then overall. */
    paceOverShare: number[];
    paceWicketShare: number;
  };
  /** Per legal ball over both innings. */
  overall: { four: number; six: number; boundary: number; wicket: number; runOut: number; runRate: number };
  dismissals: Record<string, number>;
  /** [innings 0|1][phase] and [2][phase] for both innings together; only with perBall. */
  perBall: BallRates[][] | null;
  venues: Record<string, { matches: number; firstInningsMean: number; chaseSuccess: number; boundaryRate: number; paceWicketShare: number }>;
  teams: Record<string, { played: number; won: number }>;
  msPerMatch: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
function median(xs: number[]): number {
  if (!xs.length) return 0;
  const sorted = xs.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
const share = (xs: number[], test: (x: number) => boolean) => (xs.length ? xs.filter(test).length / xs.length : 0);
function correlation(xs: number[], ys: number[]): number {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

interface InningsAcc {
  runs: number[];
  wickets: number[];
  balls: number[];
  allOut: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  phaseRuns: number[];
  phaseWickets: number[];
}
const newInningsAcc = (): InningsAcc => ({
  runs: [], wickets: [], balls: [], allOut: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0, phaseRuns: [0, 0, 0], phaseWickets: [0, 0, 0],
});

function addInnings(acc: InningsAcc, inn: InningsState): void {
  acc.runs.push(inn.runs);
  acc.wickets.push(inn.wickets);
  acc.balls.push(inn.balls);
  if (inn.wickets >= 10) acc.allOut += 1;
  acc.wides += inn.wides;
  acc.noBalls += inn.noBalls;
  acc.byes += inn.byes;
  acc.legByes += inn.legByes;
  inn.overs.forEach((o, over) => {
    const phase = phaseOfOver(over);
    acc.phaseRuns[phase] += o.runs;
    acc.phaseWickets[phase] += o.wickets;
  });
}

function finishInnings(acc: InningsAcc): InningsFigures {
  const n = acc.runs.length || 1;
  return {
    n: acc.runs.length,
    mean: mean(acc.runs),
    sd: sd(acc.runs),
    median: median(acc.runs),
    share200: share(acc.runs, (x) => x >= 200),
    share180: share(acc.runs, (x) => x >= 180),
    shareUnder150: share(acc.runs, (x) => x < 150),
    allOutRate: acc.allOut / n,
    wickets: mean(acc.wickets),
    wicketsSd: sd(acc.wickets),
    extras: (acc.wides + acc.noBalls + acc.byes + acc.legByes) / n,
    wides: acc.wides / n,
    noBalls: acc.noBalls / n,
    byes: acc.byes / n,
    legByes: acc.legByes / n,
    powerplayRuns: acc.phaseRuns[0] / n,
    powerplayWickets: acc.phaseWickets[0] / n,
    middleRuns: acc.phaseRuns[1] / n,
    middleWickets: acc.phaseWickets[1] / n,
    deathRuns: acc.phaseRuns[2] / n,
    deathWickets: acc.phaseWickets[2] / n,
    ballsFaced: mean(acc.balls),
  };
}

interface BallAcc {
  balls: number;
  deliveries: number;
  runs: number;
  bat: number[];
  clean: number[];
  wicket: number;
  runOut: number;
  bye: number;
  legBye: number;
  wide: number;
  noBall: number;
}
const newBallAcc = (): BallAcc => ({
  balls: 0, deliveries: 0, runs: 0, bat: [0, 0, 0, 0, 0, 0, 0], clean: [0, 0, 0, 0, 0, 0, 0], wicket: 0, runOut: 0, bye: 0, legBye: 0, wide: 0, noBall: 0,
});

/** See BallTap in engine.ts for the codes. */
function addBall(acc: BallAcc, code: number, batRuns: number, total: number): void {
  acc.deliveries += 1;
  acc.runs += total;
  if (code === 10) {
    acc.wide += 1;
    return;
  }
  if (code === 11) {
    acc.noBall += 1;
    return;
  }
  acc.balls += 1;
  acc.bat[batRuns] += 1;
  if (code <= 6) {
    acc.clean[code] += 1;
    if (code === 6) acc.wicket += 1;
  } else if (code === 7) acc.runOut += 1;
  else if (code === 8) acc.bye += 1;
  else acc.legBye += 1;
}

function finishBalls(acc: BallAcc): BallRates {
  const b = acc.balls || 1;
  const d = acc.deliveries || 1;
  return {
    balls: acc.balls,
    deliveries: acc.deliveries,
    bat: acc.bat.map((x) => x / b),
    wicket: acc.wicket / b,
    runOut: acc.runOut / b,
    bye: acc.bye / b,
    legBye: acc.legBye / b,
    wide: acc.wide / d,
    noBall: acc.noBall / d,
    runRate: (acc.runs * 6) / b,
    clean: acc.clean.map((x) => x / b),
  };
}

const TARGET_BANDS: Array<[string, number]> = [['<=150', 150], ['151-170', 170], ['171-190', 190], ['191-210', 210], ['211+', Infinity]];

export function measure(options: MeasureOptions): Measured {
  const { teams, matches, seed, profiles } = options;
  const lineups = teams.map((t) => resolveLineup(t, profiles));
  const baseline = leagueBaseline(lineups, profiles);
  const fixed: TeamInput[] = teams.map((t, i) => ({ ...t, xi: lineups[i].map((p) => p.id), battingOrder: lineups[i].map((p) => p.id) }));
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < teams.length; i++) for (let j = 0; j < teams.length; j++) if (i !== j) pairs.push([i, j]);
  // A stride coprime with the number of pairings spreads a small batch over all sides and grounds.
  const stride = pairs.length > 37 && pairs.length % 37 !== 0 ? 37 : 1;

  const first = newInningsAcc();
  const second = newInningsAcc();
  const balls: BallAcc[][] = [0, 1, 2].map(() => [newBallAcc(), newBallAcc(), newBallAcc()]);
  let ties = 0;
  let chaseWins = 0;
  let decided = 0;
  const bands: Record<string, { n: number; won: number }> = {};
  const marginRuns: number[] = [];
  const ballsLeft: number[] = [];
  const rates1: number[] = [];
  const rates2: number[] = [];
  let homeGames = 0;
  let homeWins = 0;
  let fieldFirst = 0;
  let tossWinnerWins = 0;
  const topScores: number[] = [];
  let fifties = 0;
  let hundreds = 0;
  let thirtyPlus = 0;
  let ducks = 0;
  let batted = 0;
  const openingStands: number[] = [];
  const spells: number[] = [];
  const spellWickets = [0, 0, 0, 0, 0, 0];
  const bowlersUsed: number[] = [];
  let maidens = 0;
  const paceOvers = [0, 0, 0];
  const allOvers = [0, 0, 0];
  let paceWickets = 0;
  let spinWickets = 0;
  let legal = 0;
  let fours = 0;
  let sixes = 0;
  let bowlerWickets = 0;
  let allWickets = 0;
  let totalRuns = 0;
  const kinds: Record<string, number> = {};
  const venues: Record<string, { matches: number; runs: number; chases: number; won: number; balls: number; boundaries: number; pace: number; spin: number }> = {};
  const table: Record<string, { played: number; won: number }> = {};
  for (const t of teams) table[t.id] = { played: 0, won: 0 };

  if (options.perBall) {
    setBallTap((innings, phase, code, batRuns, total) => {
      addBall(balls[innings][phase], code, batRuns, total);
      addBall(balls[2][phase], code, batRuns, total);
    });
  }
  const started = performance.now();
  try {
  for (let m = 0; m < matches; m++) {
    const [h, a] = pairs[(m * stride) % pairs.length];
    const st: MatchState = createMatch({ seed: mixSeed(seed, m), home: fixed[h], away: fixed[a], baseline, profiles, detail: 'summary' });
    finishMatch(st);
    const result = st.result;
    if (!result) continue;
    const inn1 = st.innings[0];
    const inn2 = st.innings[1];
    addInnings(first, inn1);
    addInnings(second, inn2);
    rates1.push(inn1.runs / inn1.balls);
    rates2.push(inn2.runs / Math.max(1, inn2.balls));

    const venue = (venues[st.conditions.venueId] ??= { matches: 0, runs: 0, chases: 0, won: 0, balls: 0, boundaries: 0, pace: 0, spin: 0 });
    venue.matches += 1;
    venue.runs += inn1.runs;
    table[st.teams[0].id].played += 1;
    table[st.teams[1].id].played += 1;
    table[result.winnerId].won += 1;
    if (st.teams[0].home) {
      homeGames += 1;
      if (result.winner === 0) homeWins += 1;
    }
    if (st.toss.decision === 'bowl') fieldFirst += 1;
    if (result.winner === st.toss.winner) tossWinnerWins += 1;
    if (result.tied) ties += 1;
    else {
      decided += 1;
      const chased = result.winner === inn2.batting;
      const target = inn1.runs + 1;
      const label = (TARGET_BANDS.find(([, top]) => target <= top) as [string, number])[0];
      const band = (bands[label] ??= { n: 0, won: 0 });
      band.n += 1;
      venue.chases += 1;
      if (chased) {
        chaseWins += 1;
        band.won += 1;
        venue.won += 1;
        ballsLeft.push(result.ballsLeft ?? 0);
      } else marginRuns.push(result.byRuns ?? 0);
    }

    for (const inn of [inn1, inn2]) {
      const bowling = st.teams[inn.bowling];
      let top = 0;
      for (const line of inn.bat) {
        if (!line) continue;
        batted += 1;
        if (line.runs > top) top = line.runs;
        if (line.runs >= 100) hundreds += 1;
        else if (line.runs >= 50) fifties += 1;
        if (line.runs >= 30) thirtyPlus += 1;
        if (line.runs === 0 && line.out) ducks += 1;
        fours += line.fours;
        sixes += line.sixes;
        venue.boundaries += line.fours + line.sixes;
        if (line.out) {
          kinds[line.out.kind] = (kinds[line.out.kind] ?? 0) + 1;
          allWickets += 1;
        }
      }
      topScores.push(top);
      if (inn.fow.length) openingStands.push(inn.fow[0].runs);
      let used = 0;
      inn.bowl.forEach((line, i) => {
        if (!line || line.balls + line.wides + line.noBalls === 0) return;
        used += 1;
        maidens += line.maidens;
        bowlerWickets += line.wickets;
        const pace = bowling.xi[i].type === 'PACE';
        if (pace) {
          paceWickets += line.wickets;
          venue.pace += line.wickets;
        } else {
          spinWickets += line.wickets;
          venue.spin += line.wickets;
        }
        if (line.balls === 24) {
          spells.push(line.runs / 4);
          spellWickets[Math.min(5, line.wickets)] += 1;
        }
      });
      bowlersUsed.push(used);
      inn.overs.forEach((o, over) => {
        const phase = phaseOfOver(over);
        allOvers[phase] += 1;
        if (bowling.xi[o.bowler].type === 'PACE') paceOvers[phase] += 1;
      });
      legal += inn.balls;
      venue.balls += inn.balls;
      totalRuns += inn.runs;
    }
  }
  } finally {
    setBallTap(null);
  }
  const elapsed = performance.now() - started;

  const innings = topScores.length || 1;
  const spellCount = spells.length || 1;
  const overs = allOvers[0] + allOvers[1] + allOvers[2];
  return {
    matches,
    first: finishInnings(first),
    second: finishInnings(second),
    results: {
      chaseSuccess: decided ? chaseWins / decided : 0,
      tieRate: matches ? ties / matches : 0,
      chaseByTarget: Object.fromEntries(TARGET_BANDS.map(([label]) => [label, { n: bands[label]?.n ?? 0, success: bands[label]?.n ? bands[label].won / bands[label].n : 0 }])),
      marginRunsMean: mean(marginRuns),
      ballsLeftWhenChasedMean: mean(ballsLeft),
      inningsRateCorrelation: correlation(rates1, rates2),
      homeWinShare: homeGames ? homeWins / homeGames : 0,
    },
    toss: { fieldFirstShare: matches ? fieldFirst / matches : 0, tossWinnerWinShare: matches ? tossWinnerWins / matches : 0 },
    individual: {
      highestScoreMean: mean(topScores),
      highestScoreMedian: median(topScores),
      share50: share(topScores, (x) => x >= 50),
      share75: share(topScores, (x) => x >= 75),
      share100: share(topScores, (x) => x >= 100),
      fiftiesPerInnings: fifties / innings,
      hundredsPerInnings: hundreds / innings,
      thirtyPlusPerInnings: thirtyPlus / innings,
      duckRate: batted ? ducks / batted : 0,
      openingStandMean: mean(openingStands),
    },
    bowling: {
      spells: spells.length,
      spellEconomyMean: mean(spells),
      spellEconomySd: sd(spells),
      shareUnder6: share(spells, (x) => x < 6),
      shareOver10: share(spells, (x) => x > 10),
      shareOver12: share(spells, (x) => x > 12),
      spellWickets: spellWickets.map((x) => x / spellCount),
      bowlersUsed: mean(bowlersUsed),
      maidensPerInnings: maidens / innings,
      paceOverShare: [0, 1, 2].map((p) => (allOvers[p] ? paceOvers[p] / allOvers[p] : 0))
        .concat(overs ? (paceOvers[0] + paceOvers[1] + paceOvers[2]) / overs : 0),
      paceWicketShare: paceWickets + spinWickets ? paceWickets / (paceWickets + spinWickets) : 0,
    },
    overall: {
      four: legal ? fours / legal : 0,
      six: legal ? sixes / legal : 0,
      boundary: legal ? (fours + sixes) / legal : 0,
      wicket: legal ? bowlerWickets / legal : 0,
      runOut: legal ? (allWickets - bowlerWickets) / legal : 0,
      runRate: legal ? (totalRuns * 6) / legal : 0,
    },
    dismissals: Object.fromEntries(Object.entries(kinds).map(([k, n]) => [k, n / (allWickets || 1)])),
    perBall: options.perBall ? balls.map((row) => row.map(finishBalls)) : null,
    venues: Object.fromEntries(Object.entries(venues).map(([id, v]) => [id, {
      matches: v.matches,
      firstInningsMean: v.matches ? v.runs / v.matches : 0,
      chaseSuccess: v.chases ? v.won / v.chases : 0,
      boundaryRate: v.balls ? v.boundaries / v.balls : 0,
      paceWicketShare: v.pace + v.spin ? v.pace / (v.pace + v.spin) : 0,
    }])),
    teams: table,
    msPerMatch: matches ? elapsed / matches : 0,
  };
}
