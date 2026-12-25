import { describe, expect, it } from 'vitest';
import type { Player } from '@/lib/types';
import { bioParts, statCells, teamCode } from './player-facts';

const base: Player = {
  id: 'p1', name: 'Test Player', country: 'India', isOverseas: false, isCapped: true, role: 'BAT',
  basePrice: 200, stats: { matches: 120, runs: 3456, strikeRate: 141, wickets: 0, economy: 0 }, bat: 88, bowl: 10, set: 'Batters 1',
};

/** The regenerated data adds optional fields; the helpers must read them without relying on the type having them yet. */
function rich(extra: Record<string, unknown>, stats: Record<string, unknown> = {}, over: Partial<Player> = {}): Player {
  return { ...base, ...over, ...extra, stats: { ...base.stats, ...(over.stats ?? {}), ...stats } } as Player;
}

const labels = (p: Player, max = 8) => statCells(p, max).map((c) => c.label);
const cell = (p: Player, label: string) => statCells(p, 12).find((c) => c.label === label)?.value;

describe('statCells', () => {
  it('shows the five basic figures when the data has nothing richer', () => {
    const ar = rich({}, { wickets: 40, economy: 8.25 }, { role: 'AR' });
    expect(labels(ar)).toEqual(['Mat', 'Runs', 'SR', 'Wkts', 'Econ']);
    expect(cell(ar, 'Econ')).toBe('8.25');
  });

  it('keeps five cells for a batter who has never bowled, with a dash for the missing economy', () => {
    expect(labels(base)).toEqual(['Mat', 'Runs', 'SR', 'Wkts', 'Econ']);
    expect(cell(base, 'Econ')).toBe('–');
    expect(cell(base, 'Wkts')).toBe('0');
  });

  it('leads with batting figures for a batter and drops the empty bowling cells once richer data exists', () => {
    const p = rich({}, { average: 38.456, highest: 113, highestNotOut: true, fifties: 24, hundreds: 3, fours: 310, sixes: 150 });
    expect(labels(p)).toEqual(['Mat', 'Runs', 'Avg', 'SR', 'HS', '50/100', '4s', '6s']);
    expect(cell(p, 'Avg')).toBe('38.46');
    expect(cell(p, 'HS')).toBe('113*');
    expect(cell(p, '50/100')).toBe('24/3');
  });

  it('leads with bowling figures for a bowler', () => {
    const p = rich({}, { wickets: 150, economy: 7.4, bestBowling: '5/10', bowlingAverage: 22.5, bowlingStrikeRate: 18.2, runs: 120, strikeRate: 98.76 }, { role: 'BOWL', bowlingType: 'PACE' });
    expect(labels(p).slice(0, 4)).toEqual(['Mat', 'Wkts', 'Econ', 'Best']);
    expect(cell(p, 'Best')).toBe('5/10');
    expect(cell(p, 'SR')).toBe('98.8');
  });

  it('accepts best bowling as an object and a highest score written as text', () => {
    const p = rich({}, { wickets: 20, economy: 8, bestBowling: { wickets: 4, runs: 14 }, highest: '89*' }, { role: 'AR' });
    expect(cell(p, 'Best')).toBe('4/14');
    expect(cell(p, 'HS')).toBe('89*');
  });

  it('never returns more cells than asked for and ignores unusable values', () => {
    const p = rich({}, { average: Number.NaN, highest: null, fifties: 'many', sixes: 12 });
    expect(statCells(p, 3)).toHaveLength(3);
    expect(labels(p)).not.toContain('Avg');
    expect(labels(p)).not.toContain('HS');
    expect(labels(p)).toContain('6s');
  });

  it('shows a dash rather than a zero strike rate for a player with no innings', () => {
    const p = rich({}, { matches: 0, runs: 0, strikeRate: 0 });
    expect(cell(p, 'SR')).toBe('–');
  });
});

describe('bioParts', () => {
  it('is empty when the data carries no biography', () => {
    expect(bioParts(base)).toEqual([]);
  });

  it('lists age, batting hand, bowling style and the most recent side', () => {
    const p = rich({ age: 31, battingStyle: 'Right hand Bat', bowlingStyle: 'Right arm Fast medium', lastTeam: 'Royal Challengers Bengaluru' });
    expect(bioParts(p)).toEqual(['Age 31', 'Right hand Bat', 'Right arm Fast medium', 'Last: RCB']);
  });

  it('works out the age from a date of birth', () => {
    const p = rich({ dob: '1990-06-15' });
    expect(bioParts(p, new Date('2026-12-24T00:00:00Z'))).toEqual(['Age 36']);
    expect(bioParts(p, new Date('2026-06-14T00:00:00Z'))).toEqual(['Age 35']);
  });

  it('ignores blank and non-text values', () => {
    const p = rich({ age: 0, battingStyle: '  ', bowlingStyle: 42, lastTeam: '' });
    expect(bioParts(p)).toEqual([]);
  });
});

describe('teamCode', () => {
  it('shortens current and former IPL sides and passes codes through', () => {
    expect(teamCode('Mumbai Indians')).toBe('MI');
    expect(teamCode('Royal Challengers Bangalore')).toBe('RCB');
    expect(teamCode('Kings XI Punjab')).toBe('KXIP');
    expect(teamCode('Rising Pune Supergiants')).toBe('RPS');
    expect(teamCode('rcb')).toBe('RCB');
    expect(teamCode('SRH')).toBe('SRH');
    expect(teamCode('Some New Side')).toBe('Some New Side');
  });
});
