import { overall } from '@/data/players';
import { makeRng, shuffle, type Rng } from './rng';
import { MAX_OVERSEAS_XI } from './rules';
import type { InningsScore, MatchResult, Player, PlayerSeason, SeasonResult, TableRow } from './types';

export interface SimTeam {
  id: string;
  squad: Player[];
}

type Pitch = MatchResult['pitch'];
type Stage = MatchResult['stage'];

const BALLS_PER_INNINGS = 120;
const MAX_OVERS_PER_BOWLER = 4;

/** Best legal XI: one keeper, at most four overseas, at least five bowling options, batters in skill order. */
export function pickPlayingXI(squad: Player[]): Player[] {
  const xi: Player[] = [];
  let overseas = 0;
  const taken = new Set<string>();
  const add = (p: Player | undefined): boolean => {
    if (!p || taken.has(p.id) || xi.length >= 11) return false;
    if (p.isOverseas && overseas >= MAX_OVERSEAS_XI) return false;
    xi.push(p);
    taken.add(p.id);
    if (p.isOverseas) overseas++;
    return true;
  };
  const addBest = (pool: Player[], count: number) => {
    let added = 0;
    for (const p of pool) {
      if (added >= count) break;
      if (add(p)) added++;
    }
  };
  const by = (key: (p: Player) => number) => (a: Player, b: Player) => key(b) - key(a);
  const bowlers = squad.filter((p) => p.role === 'BOWL').sort(by((p) => p.bowl));

  addBest(squad.filter((p) => p.role === 'WK').sort(by((p) => p.bat)), 1);
  addBest(bowlers.filter((p) => p.bowlingType === 'SPIN'), 1);
  addBest(bowlers.filter((p) => p.bowlingType === 'PACE'), 1);
  addBest(bowlers, 2);
  addBest(squad.filter((p) => p.role === 'AR').sort(by(overall)), 2);
  // Guarantee at least 5 genuine bowling options before filling extra batters or backup keepers.
  const bowlingOptions = squad.filter((p) => p.bowl >= 35).sort(by((p) => p.bowl));
  while (xi.filter((p) => p.bowl >= 35).length < 5) {
    const next = bowlingOptions.find((p) => !taken.has(p.id) && (!p.isOverseas || overseas < MAX_OVERSEAS_XI));
    if (!next) break;
    add(next);
  }
  addBest(squad.filter((p) => p.role !== 'BOWL').sort(by((p) => p.bat)), 11);
  addBest(squad.slice().sort(by(overall)), 11);

  return xi.sort(by((p) => p.bat));
}

interface Line {
  runs: number;
  balls: number;
  wickets: number;
  conceded: number;
  bowled: number;
}

type Scorebook = Map<string, Line>;

function line(book: Scorebook, id: string): Line {
  let l = book.get(id);
  if (!l) {
    l = { runs: 0, balls: 0, wickets: 0, conceded: 0, bowled: 0 };
    book.set(id, l);
  }
  return l;
}

interface Conditions {
  pitch: Pitch;
  battingBonus: number;
  chasing: boolean;
}

type Outcome = 0 | 1 | 2 | 3 | 4 | 6 | 'W' | 'X';

/**
 * One delivery. Base T20 outcome rates are bent by the batter-vs-bowler skill gap,
 * the batter's strike rate, the phase of the innings, the pitch and chase pressure.
 */
function ballOutcome(batter: Player, bowler: Player, over: number, c: Conditions, requiredRate: number, rng: Rng): Outcome {
  let bowl = bowler.bowl;
  if (c.pitch === 'SPIN') bowl += bowler.bowlingType === 'SPIN' ? 6 : -2;
  const gap = Math.min(0.5, Math.max(-0.7, (batter.bat + c.battingBonus - bowl) / 100));
  const sr = batter.stats.strikeRate;
  const intent = sr > 0 ? Math.min(1.3, Math.max(0.75, sr / 140)) : 0.8;
  const economy = bowler.stats.economy > 0 ? Math.min(1.12, Math.max(0.88, bowler.stats.economy / 8.3)) : 1;

  let four = 0.12 * (1 + 1.2 * gap) * intent * economy;
  let six = 0.062 * (1 + 1.2 * gap) * intent ** 1.5 * economy;
  let wicket = 0.046 * (1 - 0.8 * gap) * (0.85 + 0.15 * intent);
  let single = 0.37;
  const two = 0.06;
  const three = 0.005;
  const extra = 0.035;

  if (over < 6) {
    four *= 1.25;
    wicket *= 0.9;
  } else if (over < 15) {
    single *= 1.1;
    four *= 0.85;
    six *= 0.9;
  } else {
    four *= 1.2;
    six *= 1.6;
    wicket *= 1.3;
  }
  if (c.chasing && requiredRate > 11) {
    four *= 1.15;
    six *= 1.15;
    wicket *= 1.15;
  }

  let roll = rng();
  const table: Array<[Outcome, number]> = [['W', wicket], ['X', extra], [6, six], [4, four], [3, three], [2, two], [1, single]];
  for (const [outcome, p] of table) {
    roll -= p;
    if (roll < 0) return outcome;
  }
  return 0;
}

function chooseBowler(options: Player[], oversBowled: Map<string, number>, previous: string | null, over: number, rng: Rng): Player {
  let best: Player | null = null;
  let bestScore = -Infinity;
  for (const p of options) {
    const bowled = oversBowled.get(p.id) ?? 0;
    if (p.id === previous || bowled >= MAX_OVERS_PER_BOWLER) continue;
    // Favour whoever has the most overs left so the attack never paints itself into a corner,
    // and hold the best quicks back for the powerplay and the death.
    const keyOver = over < 6 || over >= 16;
    const score = (MAX_OVERS_PER_BOWLER - bowled) * 10 + p.bowl * (keyOver && p.bowlingType === 'PACE' ? 0.25 : 0.1) + rng() * 6;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best ?? options.find((p) => p.id !== previous) ?? options[0];
}

function simulateInnings(
  batting: Player[], bowling: Player[], target: number | null, c: Conditions, book: Scorebook, rng: Rng,
): { runs: number; wickets: number; balls: number } {
  const options = bowling.filter((p) => p.bowl >= 35).sort((a, b) => b.bowl - a.bowl).slice(0, 6);
  const attack = options.length >= 2 ? options : bowling.slice().sort((a, b) => b.bowl - a.bowl).slice(0, 5);
  const oversBowled = new Map<string, number>();
  let runs = 0;
  let wickets = 0;
  let balls = 0;
  let striker = 0;
  let nonStriker = 1;
  let next = 2;
  let previous: string | null = null;

  for (let over = 0; over < 20; over++) {
    const bowler = chooseBowler(attack, oversBowled, previous, over, rng);
    const bowlerLine = line(book, bowler.id);
    let legal = 0;
    while (legal < 6) {
      const batter = batting[striker];
      const batterLine = line(book, batter.id);
      const ballsLeft = BALLS_PER_INNINGS - balls;
      const requiredRate = target !== null ? ((target - runs) / ballsLeft) * 6 : 0;
      const outcome = ballOutcome(batter, bowler, over, c, requiredRate, rng);

      if (outcome === 'X') {
        runs++;
        bowlerLine.conceded++;
      } else {
        legal++;
        balls++;
        batterLine.balls++;
        bowlerLine.bowled++;
        if (outcome === 'W') {
          wickets++;
          bowlerLine.wickets++;
          if (wickets >= 10 || next >= batting.length) return { runs, wickets: Math.min(wickets, 10), balls };
          striker = next++;
        } else {
          runs += outcome;
          batterLine.runs += outcome;
          bowlerLine.conceded += outcome;
          if (outcome % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
        }
      }
      if (target !== null && runs >= target) return { runs, wickets, balls };
    }
    oversBowled.set(bowler.id, (oversBowled.get(bowler.id) ?? 0) + 1);
    previous = bowler.id;
    [striker, nonStriker] = [nonStriker, striker];
  }
  return { runs, wickets, balls };
}

function toScore(i: { runs: number; wickets: number; balls: number }): InningsScore {
  return { runs: i.runs, wickets: i.wickets, balls: i.balls, overs: Math.floor(i.balls / 6) + (i.balls % 6) / 10 };
}

function impact(l: Line): number {
  const strikeBonus = l.balls >= 10 ? Math.max(0, (l.runs / l.balls) * 100 - 130) * 0.15 : 0;
  const economyBonus = l.bowled >= 12 ? Math.max(0, 8.5 - (l.conceded / l.bowled) * 6) * 4 : 0;
  return l.runs + strikeBonus + l.wickets * 25 + economyBonus;
}

const PITCHES: Pitch[] = ['FLAT', 'SPIN', 'DEW'];

export interface MatchOutput {
  result: MatchResult;
  book: Scorebook;
  xi: Player[];
}

export function simulateMatch(matchId: number, stage: Stage, home: SimTeam, away: SimTeam, rng: Rng): MatchOutput {
  const homeXI = pickPlayingXI(home.squad);
  const awayXI = pickPlayingXI(away.squad);
  const pitch = PITCHES[Math.floor(rng() * PITCHES.length)];
  const homeBatsFirst = rng() < 0.5;
  const first = homeBatsFirst ? homeXI : awayXI;
  const second = homeBatsFirst ? awayXI : homeXI;
  const book: Scorebook = new Map();
  const flat = pitch === 'FLAT' ? 3 : 0;
  // Home crowd and familiar conditions are worth a couple of points of batting skill.
  const homeEdge = (xi: Player[]) => (xi === homeXI ? 2 : 0);

  const inn1 = simulateInnings(first, second, null, { pitch, battingBonus: flat + homeEdge(first), chasing: false }, book, rng);
  const inn2 = simulateInnings(
    second, first, inn1.runs + 1,
    { pitch, battingBonus: flat + homeEdge(second) + (pitch === 'DEW' ? 4 : 0), chasing: true }, book, rng,
  );

  const firstId = homeBatsFirst ? home.id : away.id;
  const secondId = homeBatsFirst ? away.id : home.id;
  let winner: string;
  let margin: string;
  if (inn2.runs > inn1.runs) {
    winner = secondId;
    margin = `by ${10 - inn2.wickets} wicket${10 - inn2.wickets === 1 ? '' : 's'}`;
  } else if (inn1.runs > inn2.runs) {
    winner = firstId;
    margin = `by ${inn1.runs - inn2.runs} run${inn1.runs - inn2.runs === 1 ? '' : 's'}`;
  } else if (stage === 'LEAGUE') {
    winner = 'TIE';
    margin = 'match tied';
  } else {
    winner = rng() < 0.5 ? firstId : secondId;
    margin = 'in the Super Over';
  }

  const everyone = [...homeXI, ...awayXI];
  const winners = winner === home.id ? homeXI : winner === away.id ? awayXI : everyone;
  const best = (pool: Player[], score: (l: Line) => number) =>
    pool.reduce((top, p) => (score(line(book, p.id)) > score(line(book, top.id)) ? p : top), pool[0]);

  const homeInn = homeBatsFirst ? inn1 : inn2;
  const awayInn = homeBatsFirst ? inn2 : inn1;
  const top = best(everyone, (l) => l.runs);
  const bowler = best(everyone, (l) => l.wickets * 100 - l.conceded);
  const topLine = line(book, top.id);
  const bowlLine = line(book, bowler.id);

  return {
    result: {
      matchId, stage, homeTeam: home.id, awayTeam: away.id, battedFirst: firstId, pitch,
      homeScore: toScore(homeInn), awayScore: toScore(awayInn), winner, margin,
      playerOfTheMatch: best(winners, impact).name,
      topScorer: `${top.name} ${topLine.runs} (${topLine.balls})`,
      bestBowler: `${bowler.name} ${bowlLine.wickets}/${bowlLine.conceded}`,
    },
    book,
    xi: everyone,
  };
}

/**
 * 70 league fixtures, 14 per team: home and away against the four sides in your own group,
 * once against every side in the other group, and a second game against your paired rival.
 */
export function buildSchedule(teamIds: string[], rng: Rng): Array<[string, string]> {
  const a = teamIds.slice(0, 5);
  const b = teamIds.slice(5, 10);
  const fixtures: Array<[string, string]> = [];
  for (const group of [a, b]) {
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) if (i !== j) fixtures.push([group[i], group[j]]);
    }
  }
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) fixtures.push((i + j) % 2 === 0 ? [a[i], b[j]] : [b[j], a[i]]);
    // The return leg is hosted by whichever side would otherwise end with only six home games.
    fixtures.push(i % 2 === 0 ? [b[i], a[i]] : [a[i], b[i]]);
  }
  return shuffle(fixtures, rng);
}

/** An all-out side is charged the full 20 overs, as the official NRR rule requires. */
function nrrBalls(score: InningsScore): number {
  return score.wickets >= 10 ? BALLS_PER_INNINGS : score.balls;
}

function applyToTable(table: Map<string, TableRow>, m: MatchResult) {
  const home = table.get(m.homeTeam);
  const away = table.get(m.awayTeam);
  if (!home || !away) return;
  const sides: Array<[TableRow, InningsScore, InningsScore, string]> = [
    [home, m.homeScore, m.awayScore, m.homeTeam],
    [away, m.awayScore, m.homeScore, m.awayTeam],
  ];
  for (const [row, own, opp, id] of sides) {
    row.played++;
    row.runsFor += own.runs;
    row.ballsFaced += nrrBalls(own);
    row.runsAgainst += opp.runs;
    row.ballsBowled += nrrBalls(opp);
    if (m.winner === 'TIE') {
      row.tied++;
      row.points += 1;
    } else if (m.winner === id) {
      row.won++;
      row.points += 2;
    } else {
      row.lost++;
    }
    row.nrr = (row.runsFor / row.ballsFaced) * 6 - (row.runsAgainst / row.ballsBowled) * 6;
  }
}

function sortTable(table: Map<string, TableRow>): TableRow[] {
  return [...table.values()].sort((x, y) => y.points - x.points || y.nrr - x.nrr);
}

function pickBestXI(stats: PlayerSeason[]): PlayerSeason[] {
  const ranked = stats.slice().sort((x, y) => y.mvp - x.mvp);
  const quota: Record<string, number> = { WK: 1, BAT: 4, AR: 2, BOWL: 4 };
  const xi: PlayerSeason[] = [];
  let overseas = 0;
  for (const p of ranked) {
    if (xi.length >= 11) break;
    if (quota[p.role] <= 0 || (p.isOverseas && overseas >= MAX_OVERSEAS_XI)) continue;
    quota[p.role]--;
    if (p.isOverseas) overseas++;
    xi.push(p);
  }
  const order: Record<string, number> = { BAT: 0, WK: 1, AR: 2, BOWL: 3 };
  return xi.sort((x, y) => order[x.role] - order[y.role]);
}

export function simulateSeason(teams: SimTeam[], seed: number): SeasonResult {
  const rng = makeRng(seed);
  const byId = new Map(teams.map((t) => [t.id, t]));
  const team = (id: string): SimTeam => {
    const t = byId.get(id);
    if (!t) throw new Error(`Unknown team ${id}`);
    return t;
  };
  const table = new Map<string, TableRow>(teams.map((t) => [t.id, {
    team: t.id, played: 0, won: 0, lost: 0, tied: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0,
  }]));
  const season = new Map<string, PlayerSeason>();
  const teamOfPlayer = new Map(teams.flatMap((t) => t.squad.map((p) => [p.id, t.id] as const)));

  const record = (out: MatchOutput) => {
    for (const p of out.xi) {
      const l = line(out.book, p.id);
      let s = season.get(p.id);
      if (!s) {
        s = {
          playerId: p.id, name: p.name, team: teamOfPlayer.get(p.id) ?? '', role: p.role, isOverseas: p.isOverseas,
          matches: 0, runs: 0, ballsFaced: 0, wickets: 0, runsConceded: 0, ballsBowled: 0, mvp: 0,
        };
        season.set(p.id, s);
      }
      s.matches++;
      s.runs += l.runs;
      s.ballsFaced += l.balls;
      s.wickets += l.wickets;
      s.runsConceded += l.conceded;
      s.ballsBowled += l.bowled;
      s.mvp += impact(l);
    }
  };

  let matchId = 1;
  const play = (stage: Stage, home: string, away: string): MatchResult => {
    const out = simulateMatch(matchId++, stage, team(home), team(away), rng);
    record(out);
    return out.result;
  };

  const league = buildSchedule(teams.map((t) => t.id), rng).map(([home, away]) => {
    const result = play('LEAGUE', home, away);
    applyToTable(table, result);
    return result;
  });

  const standings = sortTable(table);
  const [first, second, third, fourth] = standings.map((r) => r.team);
  const loser = (m: MatchResult) => (m.winner === m.homeTeam ? m.awayTeam : m.homeTeam);
  const q1 = play('Q1', first, second);
  const eliminator = play('ELIM', third, fourth);
  const q2 = play('Q2', loser(q1), eliminator.winner);
  const final = play('FINAL', q1.winner, q2.winner);

  const playerStats = [...season.values()].map((s) => ({ ...s, mvp: Math.round(s.mvp) }));
  const top = (score: (s: PlayerSeason) => number) => playerStats.reduce((x, y) => (score(y) > score(x) ? y : x));

  return {
    league,
    playoffs: [q1, eliminator, q2, final],
    table: standings,
    champion: final.winner,
    runnerUp: loser(final),
    orangeCap: top((s) => s.runs),
    purpleCap: top((s) => s.wickets * 10000 - s.runsConceded),
    mvp: top((s) => s.mvp),
    bestXI: pickBestXI(playerStats),
    playerStats,
  };
}

/** League table after a given run of results; lets the UI replay the season one match at a time. */
export function standingsAfter(teamIds: string[], matches: MatchResult[]): TableRow[] {
  const table = new Map<string, TableRow>(teamIds.map((id) => [id, {
    team: id, played: 0, won: 0, lost: 0, tied: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0,
  }]));
  for (const m of matches) applyToTable(table, m);
  return sortTable(table);
}
