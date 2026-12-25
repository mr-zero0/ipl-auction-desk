import { describe, expect, it } from 'vitest';
import { createAuction, simulateRemaining } from './engine';
import { makeRng } from './rng';
import { buildSchedule, pickPlayingXI, simulateSeason, type SimTeam } from './sim';

function teams(seed: number): SimTeam[] {
  const s = createAuction('mi', seed);
  simulateRemaining(s, makeRng(seed));
  return s.franchises.map((f) => ({ id: f.id, squad: f.squad }));
}

describe('schedule', () => {
  it('gives every team 14 league games, 70 in total', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const fixtures = buildSchedule(ids, makeRng(1));
    expect(fixtures).toHaveLength(70);
    for (const id of ids) {
      const games = fixtures.filter(([h, a]) => h === id || a === id);
      expect(games).toHaveLength(14);
      expect(games.filter(([h]) => h === id)).toHaveLength(7);
    }
  });
});

describe('playing XI', () => {
  it('fields eleven with a keeper, at most four overseas and five bowling options', () => {
    for (const t of teams(5)) {
      const xi = pickPlayingXI(t.squad);
      expect(xi).toHaveLength(11);
      expect(xi.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(4);
      expect(xi.some((p) => p.role === 'WK')).toBe(true);
      expect(xi.filter((p) => p.bowl >= 35).length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('season', () => {
  const season = simulateSeason(teams(9), 9);

  it('plays 70 league games and four playoffs', () => {
    expect(season.league).toHaveLength(70);
    expect(season.playoffs.map((m) => m.stage)).toEqual(['Q1', 'ELIM', 'Q2', 'FINAL']);
    for (const row of season.table) expect(row.played).toBe(14);
  });

  it('awards 140 points in total and keeps the table sorted', () => {
    expect(season.table.reduce((sum, r) => sum + r.points, 0)).toBe(140);
    for (let i = 1; i < season.table.length; i++) {
      const [prev, row] = [season.table[i - 1], season.table[i]];
      expect(prev.points > row.points || (prev.points === row.points && prev.nrr >= row.nrr)).toBe(true);
    }
  });

  it('balances net run rate across the league', () => {
    const runsFor = season.table.reduce((sum, r) => sum + r.runsFor, 0);
    const runsAgainst = season.table.reduce((sum, r) => sum + r.runsAgainst, 0);
    expect(runsFor).toBe(runsAgainst);
  });

  it('produces believable T20 totals', () => {
    const firstInnings = season.league.map((m) => (m.battedFirst === m.homeTeam ? m.homeScore : m.awayScore));
    const average = firstInnings.reduce((sum, s) => sum + s.runs, 0) / firstInnings.length;
    expect(average).toBeGreaterThan(145);
    expect(average).toBeLessThan(205);
    for (const s of firstInnings) {
      expect(s.wickets).toBeLessThanOrEqual(10);
      expect(s.balls).toBeLessThanOrEqual(120);
    }
  });

  it('follows the playoff bracket and crowns the final winner', () => {
    const [q1, eliminator, q2, final] = season.playoffs;
    const top4 = season.table.slice(0, 4).map((r) => r.team);
    expect([q1.homeTeam, q1.awayTeam]).toEqual(top4.slice(0, 2));
    expect([eliminator.homeTeam, eliminator.awayTeam]).toEqual(top4.slice(2));
    expect(q2.awayTeam).toBe(eliminator.winner);
    expect(q2.homeTeam).not.toBe(q1.winner);
    expect([final.homeTeam, final.awayTeam]).toEqual([q1.winner, q2.winner]);
    expect(season.champion).toBe(final.winner);
  });

  it('hands out the caps and an eleven-player best XI', () => {
    const mostRuns = Math.max(...season.playerStats.map((p) => p.runs));
    const mostWickets = Math.max(...season.playerStats.map((p) => p.wickets));
    expect(season.orangeCap.runs).toBe(mostRuns);
    expect(season.purpleCap.wickets).toBe(mostWickets);
    expect(season.bestXI).toHaveLength(11);
    expect(season.bestXI.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(4);
  });

  it('is deterministic for a given seed', () => {
    expect(simulateSeason(teams(9), 9).champion).toBe(season.champion);
  });
});
