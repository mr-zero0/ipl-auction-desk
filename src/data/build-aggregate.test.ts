import { describe, expect, it } from 'vitest';
import { aggregateMatches, phaseOf, sumSeasons } from '../../scripts/data/players/aggregate.mjs';
import { parseCsvObjects } from '../../scripts/data/players/csv.mjs';
import { FIXTURE_MATCH } from '../../scripts/data/players/fixture-match.mjs';

const bowlerType = (id: string) => (id === 'b1' ? 'PACE' : id === 'b2' ? 'SPIN' : undefined);
const store = aggregateMatches([FIXTURE_MATCH], { bowlerType });
const player = (id: string) => {
  const p = store.players.get(id);
  if (!p) throw new Error(`no player ${id}`);
  return p;
};

describe('csv reader', () => {
  it('reads quoted cells, embedded commas and doubled quotes', () => {
    const rows = parseCsvObjects('id,name,note\r\n1,"Khan, Rashid","say ""hi"""\n2,Plain,\n');
    expect(rows).toEqual([
      { id: '1', name: 'Khan, Rashid', note: 'say "hi"' },
      { id: '2', name: 'Plain', note: '' },
    ]);
  });
});

describe('phases', () => {
  it('splits an innings into powerplay, middle and death by over index', () => {
    expect([0, 5, 6, 14, 15, 19].map(phaseOf)).toEqual(['pp', 'pp', 'mid', 'mid', 'death', 'death']);
  });
});

describe('aggregation of a hand-scored match', () => {
  it('counts appearances and ignores officials', () => {
    expect([...store.players.keys()].sort()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);
    for (const id of ['a1', 'a2', 'a3', 'b1', 'b2', 'b3']) expect(player(id).matches).toBe(1);
    expect(player('a1').lastSeason).toBe(2025);
    expect(player('a1').lastTeam).toBe('Alpha');
    expect(player('b3').teams).toEqual(['Beta']);
    expect(player('a2').name).toBe('A Two');
  });

  it('scores batting the official way: no-balls are balls faced, wides are not', () => {
    expect(player('a1').bat).toMatchObject({ inns: 1, runs: 6, balls: 3, outs: 1, fours: 1, sixes: 0, hs: 6, hsNotOut: false });
    expect(player('a2').bat).toMatchObject({ inns: 1, runs: 8, balls: 4, outs: 1, fours: 0, sixes: 1, hs: 8 });
    expect(player('a3').bat).toMatchObject({ inns: 1, runs: 1, balls: 2, outs: 0, hs: 1, hsNotOut: true });
    expect(player('b1').bat).toMatchObject({ inns: 1, runs: 6, balls: 1, outs: 1, sixes: 1 });
    // Came to the crease as non-striker and never faced a ball: still an innings, not out.
    expect(player('b3').bat).toMatchObject({ inns: 1, runs: 0, balls: 0, outs: 0 });
  });

  it('leaves the Super Over out of every figure', () => {
    expect(player('a2').bat.runs).toBe(8);
    expect(player('b1').bowl.balls).toBe(6);
  });

  it('charges bowlers with wides and no-balls but not byes or leg-byes', () => {
    expect(player('b1').bowl).toMatchObject({ inns: 1, balls: 6, runs: 15, wkts: 1, wides: 1, noballs: 1, best: [1, 15] });
    expect(player('b2').bowl).toMatchObject({ inns: 1, balls: 2, runs: 2, wkts: 0, best: [0, 2] });
    expect(player('a1').bowl).toMatchObject({ inns: 1, balls: 3, runs: 9, wkts: 1, wides: 1, noballs: 0, best: [1, 9] });
  });

  it('credits the bowler for a stumping off a wide but not for a run-out', () => {
    expect(player('a1').bowl.wkts).toBe(1);
    expect(player('b2').bowl.wkts).toBe(0);
  });

  it('records catches, stumpings and run-outs for the fielder', () => {
    expect(player('b2').field).toEqual({ catches: 1, stumpings: 0, runouts: 0 });
    expect(player('a2').field).toEqual({ catches: 0, stumpings: 1, runouts: 0 });
    expect(player('b3').field).toEqual({ catches: 0, stumpings: 0, runouts: 1 });
  });

  it('builds phase splits from legal balls only', () => {
    const a2 = player('a2').seasons[2025];
    // Legal balls: dot, six, caught. The two runs off the no-ball are not part of the legal-ball sample.
    expect(a2.batPhase.pp).toEqual({ balls: 3, runs: 6, outs: 1, dots: 2, fours: 0, sixes: 1 });
    const a1 = player('a1').seasons[2025];
    expect(a1.batPhase.pp).toEqual({ balls: 2, runs: 5, outs: 0, dots: 0, fours: 1, sixes: 0 });
    expect(a1.batPhase.mid).toEqual({ balls: 1, runs: 1, outs: 1, dots: 0, fours: 0, sixes: 0 });
    expect(a1.batPhase.death.balls).toBe(0);

    const b1 = player('b1').seasons[2025];
    expect(b1.bowlPhase.pp).toMatchObject({ balls: 6, runs: 11, wickets: 1, dots: 3, fours: 1, sixes: 1, wides: 1, noballs: 1 });
    expect(b1.bowlPhase.pp.conceded).toBe(15);
    const a1bowl = player('a1').seasons[2025].bowlPhase.death;
    expect(a1bowl).toMatchObject({ balls: 3, runs: 8, wickets: 1, dots: 1, fours: 0, sixes: 1, wides: 1, noballs: 0 });
  });

  it('splits batting by bowler type when the type is known', () => {
    const a1 = player('a1').seasons[2025];
    expect(a1.vsPace).toMatchObject({ balls: 2, runs: 5, outs: 0 });
    expect(a1.vsSpin).toMatchObject({ balls: 1, runs: 1, outs: 1 });
    // A One's bowling type is unknown, so Beta's batters get no split against him.
    expect(player('b1').seasons[2025].vsPace.balls).toBe(0);
    expect(player('b1').seasons[2025].vsSpin.balls).toBe(0);
  });

  it('tracks where a batter came in: index 0 is the opener slot', () => {
    expect(player('a1').seasons[2025].positions[0]).toBe(1);
    expect(player('a2').seasons[2025].positions[0]).toBe(1);
    expect(player('a3').seasons[2025].positions[1]).toBe(1);
    expect(player('a3').seasons[2025].positions[0]).toBe(0);
  });

  it('keeps league baselines per season and phase', () => {
    const league = store.league[2025];
    expect(league.bat.pp).toMatchObject({ balls: 6, runs: 11, outs: 1 });
    expect(league.bat.mid).toMatchObject({ balls: 2, runs: 2, outs: 1 });
    expect(league.bowl.death).toMatchObject({ balls: 3, wickets: 1, conceded: 9 });
  });

  it('adds seasons together for a sample window', () => {
    const sum = sumSeasons(player('a1'), 2022, 2026);
    expect(sum.batInns).toBe(1);
    expect(sum.bowlInns).toBe(1);
    expect(sum.batPhase.pp.runs).toBe(5);
    expect(sum.first).toBe(2025);
    expect(sum.last).toBe(2025);
    expect(sumSeasons(player('a1'), 2008, 2024).batInns).toBe(0);
  });
});
