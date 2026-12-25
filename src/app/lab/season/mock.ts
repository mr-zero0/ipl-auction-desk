/**
 * Mock data for the season lab: a quick, seeded pretend match and league so the
 * presentational components can be looked at without the match engine.
 * Nothing here is used by the real game.
 */
import type { WagonShot } from '@/components/stadium/types';
import type {
  AwardView, BallChip, BallKind, BatRow, BestXIRow, BowlerOption, BowlRow, CommentaryLine, FallOfWicket, FixtureView, InningsView,
  LeaderRow, LiveView, OverSummary, PersonRef, SquadPlayerView, StandingRow,
} from '@/components/season/types';
import { FRANCHISES } from '@/data/franchises';
import { createAuction, simulateRemaining } from '@/lib/engine';
import { makeRng, type Rng } from '@/lib/rng';
import { slug } from '@/lib/slug';
import type { Player } from '@/lib/types';

const auction = createAuction('mi', 11);
simulateRemaining(auction, makeRng(11));

export const USER_ID = 'mi';
export const SQUADS: Record<string, Player[]> = Object.fromEntries(auction.franchises.map((f) => [f.id, f.squad]));

function eleven(squad: Player[]): Player[] {
  const xi: Player[] = [];
  let overseas = 0;
  const take = (pool: Player[], count: number) => {
    for (const p of pool) {
      if (count <= 0 || xi.length >= 11) break;
      if (xi.includes(p) || (p.isOverseas && overseas >= 4)) continue;
      xi.push(p);
      if (p.isOverseas) overseas += 1;
      count -= 1;
    }
  };
  const by = (key: (p: Player) => number) => squad.slice().sort((a, b) => key(b) - key(a));
  take(by((p) => p.bat).filter((p) => p.role === 'WK'), 1);
  take(by((p) => p.bat).filter((p) => p.role === 'BAT'), 4);
  take(by((p) => p.bat + p.bowl).filter((p) => p.role === 'AR'), 2);
  take(by((p) => p.bowl).filter((p) => p.role === 'BOWL'), 4);
  take(by((p) => p.bat), 11);
  return xi;
}

export function squadView(teamId: string): SquadPlayerView[] {
  return SQUADS[teamId].map((p) => ({
    id: p.id, name: p.name, key: slug(p.name), role: p.role, bowlingType: p.bowlingType, isOverseas: p.isOverseas, bat: p.bat, bowl: p.bowl,
    note: p.stats.runs > 500 ? `${p.stats.runs} career runs` : p.stats.wickets > 20 ? `${p.stats.wickets} career wickets` : undefined,
  }));
}

export const bestEleven = (teamId: string): string[] => eleven(SQUADS[teamId]).map((p) => p.id);

interface MockInnings {
  view: InningsView;
  commentary: CommentaryLine[];
  chips: BallChip[];
}

const CHIP_TITLE: Record<string, string> = { '0': 'dot ball', '1': 'one run', '2': 'two runs', '4': 'four runs', '6': 'six runs', W: 'wicket', '1wd': 'wide' };

function playInnings(id: string, label: string, battingId: string, bowlingId: string, rng: Rng, target?: number, stopAt = 120): MockInnings {
  const batters = eleven(SQUADS[battingId]);
  const attack = eleven(SQUADS[bowlingId]).filter((p) => p.bowl >= 40).slice(-6);
  const bat: BatRow[] = [];
  const bowl = new Map<string, BowlRow>();
  const fallOfWickets: FallOfWicket[] = [];
  const overs: OverSummary[] = [];
  const wagon: WagonShot[] = [];
  const commentary: CommentaryLine[] = [];
  const chips: BallChip[] = [];
  const row = (p: Player): BatRow => {
    let r = bat.find((b) => b.id === p.id);
    if (!r) {
      r = { id: p.id, name: p.name, key: slug(p.name), how: 'not out', runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
      bat.push(r);
    }
    return r;
  };
  let [striker, other, next] = [0, 1, 2];
  let [runs, wickets, balls, wides] = [0, 0, 0, 0];
  row(batters[0]);
  row(batters[1]);

  for (let over = 0; over < 20 && balls < stopAt; over += 1) {
    const bowler = attack[over % attack.length];
    const line = bowl.get(bowler.id) ?? { id: bowler.id, name: bowler.name, key: slug(bowler.name), balls: 0, maidens: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0 };
    bowl.set(bowler.id, line);
    let [overRuns, overWickets, legal] = [0, 0, 0];
    while (legal < 6 && balls < stopAt) {
      const batter = row(batters[striker]);
      const roll = rng();
      const at = `${over}.${legal + 1}`;
      const push = (label: string, kind: BallKind, text: string, headline?: string) => {
        chips.push({ id: `${id}-${chips.length}`, label, kind, title: CHIP_TITLE[label] ?? label });
        commentary.push({ id: `${id}-${commentary.length}`, over: at, text: `${bowler.name} to ${batter.name}, ${text}`, kind, headline });
      };
      if (roll < 0.035) {
        runs += 1; overRuns += 1; wides += 1; line.runs += 1; line.wides += 1;
        push('1wd', 'extra', 'wide down the leg side.', 'WIDE');
      } else {
        legal += 1; balls += 1; batter.balls += 1; line.balls += 1;
        if (roll < 0.085) {
          wickets += 1; overWickets += 1; line.wickets += 1;
          batter.out = true;
          batter.how = roll < 0.05 ? `b ${bowler.name}` : `c ${attack[(over + 2) % attack.length].name} b ${bowler.name}`;
          fallOfWickets.push({ wicket: wickets, score: runs, balls, name: batter.name });
          push('W', 'wicket', `OUT! ${batter.how}. ${batter.name} goes for ${batter.runs} (${batter.balls}).`, 'OUT');
          if (wickets >= 10 || next >= batters.length) break;
          striker = next;
          next += 1;
          row(batters[striker]);
        } else {
          const scored = roll < 0.42 ? 0 : roll < 0.76 ? 1 : roll < 0.83 ? 2 : roll < 0.945 ? 4 : 6;
          runs += scored; overRuns += scored; batter.runs += scored; line.runs += scored;
          if (scored === 4) batter.fours += 1;
          if (scored === 6) batter.sixes += 1;
          if (scored > 0) wagon.push({ angleDeg: Math.floor(rng() * 360), distance: scored === 6 ? 78 + rng() * 18 : scored === 4 ? 70 : 18 + rng() * 40, runs: scored, aerial: scored === 6 || rng() < 0.2 });
          const text = scored === 0 ? 'no run, defended back to the bowler.' : scored === 4 ? 'FOUR, driven through the covers.' : scored === 6 ? 'SIX, launched over long-on.' : `${scored} run${scored === 1 ? '' : 's'}, worked into the gap.`;
          push(String(scored), scored === 0 ? 'dot' : scored === 4 ? 'four' : scored === 6 ? 'six' : 'run', text, scored === 4 ? 'FOUR' : scored === 6 ? 'SIX' : undefined);
          if (scored % 2 === 1) [striker, other] = [other, striker];
        }
      }
      if (target !== undefined && runs >= target) break;
    }
    if (legal === 6 && overRuns === 0) line.maidens += 1;
    overs.push({ over: over + 1, runs: overRuns, wickets: overWickets, total: runs });
    [striker, other] = [other, striker];
    if (wickets >= 10 || (target !== undefined && runs >= target)) break;
  }

  for (const b of bat) {
    if (!b.out && balls < 120 && wickets < 10 && (target === undefined || runs < target)) b.atCrease = true;
  }
  const strikerRow = bat.find((b) => b.id === batters[striker]?.id);
  if (strikerRow?.atCrease) strikerRow.onStrike = true;

  return {
    view: {
      id, label, battingId, bowlingId, target,
      score: { runs, wickets, balls },
      extras: { byes: 0, legByes: 0, wides, noBalls: 0, penalties: 0 },
      batting: bat,
      yetToBat: batters.slice(next).map((p) => p.name),
      bowling: [...bowl.values()],
      fallOfWickets, overs, wagon,
    },
    commentary: commentary.reverse(),
    chips,
  };
}

const rng = makeRng(20261224);
const first = playInnings('i1', '1st innings', 'mi', 'csk', rng);
const second = playInnings('i2', '2nd innings', 'csk', 'mi', rng, first.view.score.runs + 1);
const partial = playInnings('live', '2nd innings', 'csk', 'mi', makeRng(99), first.view.score.runs + 1, 74);

export const INNINGS: InningsView[] = [first.view, second.view];
export const LIVE_INNINGS: InningsView[] = [first.view, partial.view];
export const COMMENTARY: CommentaryLine[] = partial.commentary;

const liveBatters = partial.view.batting.filter((b) => b.atCrease);
const liveBowler = partial.view.bowling[partial.view.bowling.length - 1];
const overBalls = partial.view.score.balls % 6;
export const LIVE: LiveView = {
  inningsLabel: '2nd innings', battingId: 'csk', bowlingId: 'mi', score: partial.view.score, maxBalls: 120, target: partial.view.target,
  partnership: { runs: 27, balls: 19 },
  batters: liveBatters.map((b) => ({ id: b.id, name: b.name, key: b.key, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, onStrike: !!b.onStrike })),
  bowler: liveBowler ? { id: liveBowler.id, name: liveBowler.name, key: liveBowler.key, balls: liveBowler.balls, runs: liveBowler.runs, wickets: liveBowler.wickets, maidens: liveBowler.maidens } : null,
  thisOver: partial.chips.slice(partial.chips.length - Math.max(1, overBalls)),
  lastSix: partial.chips.slice(-6),
  freeHit: false,
};

export const BOWLER_OPTIONS: BowlerOption[] = eleven(SQUADS.mi).filter((p) => p.bowl >= 40).map((p, i) => ({
  id: p.id, name: p.name, key: slug(p.name), bowlingType: p.bowlingType, balls: i < 4 ? 12 + i * 6 : 0, runs: i < 4 ? 14 + i * 9 : 0, wickets: i === 1 ? 2 : 0,
  blocked: i === 0 ? 'Bowled the last over' : i === 3 ? 'Has bowled his four overs' : undefined,
  suggested: i === 1,
}));

const VENUE: Record<string, [string, string, string]> = {
  mi: ['Wankhede Stadium', 'wankhede-stadium', 'Mumbai'], csk: ['MA Chidambaram Stadium', 'ma-chidambaram-stadium', 'Chennai'],
  rcb: ['M Chinnaswamy Stadium', 'm-chinnaswamy-stadium', 'Bengaluru'], kkr: ['Eden Gardens', 'eden-gardens', 'Kolkata'],
  rr: ['Sawai Mansingh Stadium', 'sawai-mansingh-stadium', 'Jaipur'], srh: ['Rajiv Gandhi International Stadium', 'rajiv-gandhi-international-stadium', 'Hyderabad'],
  gt: ['Narendra Modi Stadium', 'narendra-modi-stadium', 'Ahmedabad'], lsg: ['Ekana Cricket Stadium', 'ekana-cricket-stadium', 'Lucknow'],
  dc: ['Arun Jaitley Stadium', 'arun-jaitley-stadium', 'Delhi'], pbks: ['Maharaja Yadavindra Singh Stadium', 'maharaja-yadavindra-singh-stadium', 'Mullanpur'],
};

const ids = FRANCHISES.map((f) => f.id);
const leagueRng = makeRng(5);

function fixture(number: number, homeId: string, awayId: string, done: boolean): FixtureView {
  const [venueName, venueSlug, city] = VENUE[homeId];
  const base: FixtureView = {
    id: `m${number}`, number, stage: 'LEAGUE', homeId, awayId, venueName, venueSlug, city,
    status: done ? 'done' : 'upcoming', involvesUser: homeId === USER_ID || awayId === USER_ID,
  };
  if (!done) return base;
  const a = 130 + Math.floor(leagueRng() * 90);
  const chased = leagueRng() < 0.5;
  const b = chased ? a + 1 + Math.floor(leagueRng() * 4) : a - 1 - Math.floor(leagueRng() * 40);
  const wicketsLost = 2 + Math.floor(leagueRng() * 6);
  const winnerId = chased ? awayId : homeId;
  const hero = SQUADS[winnerId][Math.floor(leagueRng() * 8)];
  return {
    ...base,
    result: {
      winnerId, firstBatId: homeId, superOver: false,
      text: `${FRANCHISES.find((f) => f.id === winnerId)?.name} won by ${chased ? `${10 - wicketsLost} wickets` : `${a - b} runs`}`,
      scores: {
        [homeId]: { runs: a, wickets: 4 + Math.floor(leagueRng() * 5), balls: 120 },
        [awayId]: { runs: b, wickets: chased ? wicketsLost : 6 + Math.floor(leagueRng() * 4), balls: chased ? 100 + Math.floor(leagueRng() * 19) : 120 },
      },
      playerOfMatch: { id: hero.id, name: hero.name, key: slug(hero.name), teamId: winnerId, line: '64 (38) and 1/22' },
    },
  };
}

export const FIXTURES: FixtureView[] = Array.from({ length: 24 }, (_, i) => {
  const home = ids[i % 10];
  const away = ids[(i * 3 + 1 + Math.floor(i / 10)) % 10 === i % 10 ? (i + 5) % 10 : (i * 3 + 1 + Math.floor(i / 10)) % 10];
  return fixture(i + 1, home, away, i < 16);
});

export const STANDINGS: StandingRow[] = ids
  .map((teamId) => {
    const games = FIXTURES.filter((f) => f.result && (f.homeId === teamId || f.awayId === teamId));
    const won = games.filter((f) => f.result?.winnerId === teamId).length;
    return {
      teamId, played: games.length, won, lost: games.length - won, tied: 0, points: won * 2,
      nrr: Math.round((leagueRng() * 2.4 - 1.2) * 1000) / 1000,
      form: games.map((f) => (f.result?.winnerId === teamId ? 'W' : 'L') as 'W' | 'L'),
    };
  })
  .sort((a, b) => b.points - a.points || b.nrr - a.nrr);

const person = (teamId: string, index: number): PersonRef => {
  const p = SQUADS[teamId][index];
  return { id: p.id, name: p.name, key: slug(p.name), teamId };
};

export const AWARDS: AwardView[] = [
  { title: 'Orange Cap', tone: 'orange', player: person('rcb', 0), line: '612 runs · SR 158.4' },
  { title: 'Purple Cap', tone: 'purple', player: person('mi', 3), line: '24 wickets · econ 7.42' },
  { title: 'Most Valuable Player', tone: 'gold', player: person('kkr', 1), line: '402 runs · 15 wickets' },
];

export const RUN_LEADERS: LeaderRow[] = ids.slice(0, 5).map((teamId, i) => ({ ...person(teamId, 0), value: 412 - i * 37, detail: `SR ${(162 - i * 4.3).toFixed(1)} · ${9 - (i % 2)} inns` }));
export const WICKET_LEADERS: LeaderRow[] = ids.slice(5, 10).map((teamId, i) => ({ ...person(teamId, 4), value: 17 - i * 2, detail: `econ ${(7.1 + i * 0.4).toFixed(2)}` }));

export const BEST_XI: BestXIRow[] = ids.slice(0, 10).concat('mi').map((teamId, i) => {
  const p = SQUADS[teamId][i % 6];
  return { id: `${p.id}-${i}`, name: p.name, key: slug(p.name), teamId, role: p.role, line: p.role === 'BOWL' ? `${12 + i} wkts` : `${300 + i * 21} runs` };
});

export const CHAMPION_SQUAD: PersonRef[] = SQUADS.mi.slice(0, 16).map((p) => ({ id: p.id, name: p.name, key: slug(p.name), teamId: 'mi' }));

function playoff(stage: FixtureView['stage'], number: number, homeId: string | null, awayId: string | null, winnerId?: string): FixtureView {
  const base: FixtureView = {
    id: stage, number, stage, homeId, awayId, venueName: 'Narendra Modi Stadium', venueSlug: 'narendra-modi-stadium', city: 'Ahmedabad',
    status: winnerId ? 'done' : 'upcoming', involvesUser: homeId === USER_ID || awayId === USER_ID,
  };
  if (!winnerId || !homeId || !awayId) return base;
  const loser = winnerId === homeId ? awayId : homeId;
  return {
    ...base,
    result: {
      winnerId, firstBatId: loser, superOver: false, text: `${FRANCHISES.find((f) => f.id === winnerId)?.name} won by 4 wickets`,
      scores: { [loser]: { runs: 176, wickets: 7, balls: 120 }, [winnerId]: { runs: 177, wickets: 6, balls: 115 } },
    },
  };
}

const top = STANDINGS.slice(0, 4).map((r) => r.teamId);
export const TOP_FOUR = top;
export const BRACKET_PARTIAL = {
  Q1: playoff('Q1', 71, top[0], top[1], top[0]),
  ELIM: playoff('ELIM', 72, top[2], top[3]),
};
export const BRACKET_DONE = {
  Q1: playoff('Q1', 71, top[0], top[1], top[0]),
  ELIM: playoff('ELIM', 72, top[2], top[3], top[3]),
  Q2: playoff('Q2', 73, top[1], top[3], top[1]),
  FINAL: playoff('FINAL', 74, top[0], top[1], top[1]),
};
