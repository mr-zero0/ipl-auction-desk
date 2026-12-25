import { describe, expect, it } from 'vitest';
import type { PlayerProfiles } from '@/lib/profile-types';
import { canBowl } from './model';
import { makePlayer, makeSquad } from './testkit';
import { autoXI, battingOrder, keeperIndex, validateXI, xiStrength } from './xi';

const squad = makeSquad('t');
const ids = (suffixes: string[]) => suffixes.map((s) => `t-${s}`);
const LEGAL = ids(['op2', 'top3', 'mid4', 'wk1', 'ar1', 'ar2', 'pace1', 'pace2', 'pace3', 'spin1', 'spin2']);

describe('validateXI', () => {
  it('accepts a legal eleven', () => {
    expect(validateXI(squad, LEGAL)).toEqual([]);
  });

  it('reports the wrong number of players', () => {
    const problems = validateXI(squad, LEGAL.slice(0, 10));
    expect(problems.map((p) => p.code)).toContain('NOT_ELEVEN');
    expect(problems.find((p) => p.code === 'NOT_ELEVEN')).toMatchObject({ found: 10, limit: 11 });
  });

  it('reports duplicates and strangers with the ids involved', () => {
    const dup = validateXI(squad, [...LEGAL.slice(0, 10), LEGAL[0]]);
    expect(dup.find((p) => p.code === 'DUPLICATE')?.playerIds).toEqual([LEGAL[0]]);
    const stranger = validateXI(squad, [...LEGAL.slice(0, 10), 'nobody']);
    expect(stranger.find((p) => p.code === 'NOT_IN_SQUAD')?.playerIds).toEqual(['nobody']);
  });

  it('caps overseas players at four', () => {
    const xi = ids(['op1', 'mid5', 'wk1', 'ar1', 'pace1', 'spin1', 'op2', 'top3', 'pace2', 'pace3', 'spin2']);
    const problem = validateXI(squad, xi).find((p) => p.code === 'TOO_MANY_OVERSEAS');
    expect(problem).toMatchObject({ found: 6, limit: 4 });
    expect(problem?.playerIds).toHaveLength(6);
  });

  it('demands a keeper', () => {
    const xi = ids(['op2', 'top3', 'mid4', 'bat6', 'ar1', 'ar2', 'pace1', 'pace2', 'pace3', 'spin1', 'spin2']);
    expect(validateXI(squad, xi).map((p) => p.code)).toEqual(['NO_KEEPER']);
  });

  it('demands five bowling options', () => {
    const xi = ids(['op1', 'op2', 'top3', 'mid4', 'bat6', 'wk1', 'wk2', 'pace1', 'pace2', 'pace3', 'spin2']);
    const problem = validateXI(squad, xi).find((p) => p.code === 'TOO_FEW_BOWLERS');
    expect(problem).toMatchObject({ found: 4, limit: 5 });
  });

  it('can return several reasons at once', () => {
    const codes = validateXI(squad, ids(['op1', 'mid5', 'ar1', 'pace1', 'spin1'])).map((p) => p.code);
    expect(codes).toEqual(expect.arrayContaining(['NOT_ELEVEN', 'TOO_MANY_OVERSEAS', 'NO_KEEPER', 'TOO_FEW_BOWLERS']));
  });
});

describe('canBowl', () => {
  it('counts bowlers, all-rounders and useful part-timers, never the keeper', () => {
    expect(canBowl(makePlayer('a', 'BOWL', 10, 70))).toBe(true);
    expect(canBowl(makePlayer('b', 'AR', 70, 30))).toBe(true);
    expect(canBowl(makePlayer('c', 'BAT', 80, 40))).toBe(true);
    expect(canBowl(makePlayer('d', 'BAT', 80, 20))).toBe(false);
    expect(canBowl(makePlayer('e', 'WK', 80, 60))).toBe(false);
  });
});

describe('autoXI', () => {
  it('returns a legal eleven', () => {
    const xi = autoXI(squad);
    expect(validateXI(squad, xi.map((p) => p.id))).toEqual([]);
  });

  it('cannot be improved by any single legal swap', () => {
    const xi = autoXI(squad);
    const inXi = new Set(xi.map((p) => p.id));
    const base = xiStrength(xi);
    for (let i = 0; i < xi.length; i++) {
      for (const candidate of squad) {
        if (inXi.has(candidate.id)) continue;
        const trial = xi.slice();
        trial[i] = candidate;
        if (validateXI(squad, trial.map((p) => p.id)).length) continue;
        expect(xiStrength(trial)).toBeLessThanOrEqual(base + 1e-9);
      }
    }
  });

  it('finds the strongest legal eleven of all 75,582 possible ones', () => {
    let best = -Infinity;
    const chosen: number[] = [];
    const search = (start: number) => {
      if (chosen.length === 11) {
        const xi = chosen.map((i) => squad[i]);
        if (xi.filter((p) => p.isOverseas).length > 4 || !xi.some((p) => p.role === 'WK') || xi.filter(canBowl).length < 5) return;
        best = Math.max(best, xiStrength(xi));
        return;
      }
      for (let i = start; i <= squad.length - (11 - chosen.length); i++) {
        chosen.push(i);
        search(i + 1);
        chosen.pop();
      }
    };
    search(0);
    const xi = autoXI(squad);
    expect(xiStrength(xi)).toBeCloseTo(best, 6);
    expect(xi.filter((p) => p.isOverseas)).toHaveLength(4);
  });

  it('fields a balanced attack with pace and spin', () => {
    const xi = autoXI(squad);
    const attack = xi.filter(canBowl);
    expect(attack.some((p) => p.bowlingType === 'SPIN')).toBe(true);
    expect(attack.filter((p) => p.bowlingType === 'PACE').length).toBeGreaterThanOrEqual(2);
  });

  it('returns its best effort, flagged by validateXI, when the squad has no keeper', () => {
    const noKeeper = squad.filter((p) => p.role !== 'WK');
    const xi = autoXI(noKeeper);
    expect(xi).toHaveLength(11);
    expect(validateXI(noKeeper, xi.map((p) => p.id)).map((p) => p.code)).toEqual(['NO_KEEPER']);
  });

  it('is deterministic and ignores squad order', () => {
    const a = autoXI(squad).map((p) => p.id);
    const b = autoXI(squad.slice().reverse()).map((p) => p.id);
    expect(b).toEqual(a);
  });
});

describe('battingOrder', () => {
  const xi = autoXI(squad);

  it('puts specialist batters at the top and bowlers at the bottom', () => {
    const order = battingOrder(xi);
    expect(order).toHaveLength(11);
    expect(order.slice(0, 5).every((p) => p.bat >= 70)).toBe(true);
    expect(order.slice(-3).every((p) => p.role === 'BOWL')).toBe(true);
    const tail = order.filter((p) => p.role === 'BOWL').map((p) => p.bat);
    expect(tail).toEqual(tail.slice().sort((a, b) => b - a));
  });

  it('sends a hitter in later than an accumulator of the same rating', () => {
    const anchor = makePlayer('anchor', 'BAT', 82, 10, { strikeRate: 122 });
    const hitter = makePlayer('hitter', 'BAT', 82, 10, { strikeRate: 172 });
    const rest = xi.filter((p) => p.role === 'BOWL' || p.role === 'AR' || p.role === 'WK').slice(0, 9);
    const order = battingOrder([hitter, anchor, ...rest]).map((p) => p.id);
    expect(order.indexOf('anchor')).toBeLessThan(order.indexOf('hitter'));
  });

  const emptySplit = { balls: 0, runs: 0, outs: 0, dots: 0, fours: 0, sixes: 0 };
  const phases = { pp: emptySplit, mid: emptySplit, death: emptySplit };

  it('follows real batting positions from a profile once there are enough innings', () => {
    // The profile key is slug(name); the synthetic bowler "T pace1" has opened 40 times.
    const profiles: PlayerProfiles = { 't-pace1': { span: [2022, 2026], bat: { innings: 40, phases, positions: [40, 0, 0] } } };
    const plain = battingOrder(xi).map((p) => p.id);
    const order = battingOrder(xi, profiles).map((p) => p.id);
    expect(plain.indexOf('t-pace1')).toBeGreaterThan(6);
    expect(order.indexOf('t-pace1')).toBeLessThan(3);
  });

  it('ignores a profile with too few innings', () => {
    const profiles: PlayerProfiles = { 't-pace1': { span: [2022, 2026], bat: { innings: 2, phases, positions: [2] } } };
    expect(battingOrder(xi, profiles).map((p) => p.id)).toEqual(battingOrder(xi).map((p) => p.id));
  });
});

describe('keeperIndex', () => {
  it('chooses the keeper, and the better batter when there are two', () => {
    const xi = [makePlayer('a', 'BAT', 80, 10), makePlayer('k1', 'WK', 70, 5), makePlayer('k2', 'WK', 85, 5)];
    expect(keeperIndex(xi)).toBe(2);
  });

  it('hands the gloves to the least useful bowler when there is no keeper', () => {
    const xi = [makePlayer('a', 'BOWL', 10, 80), makePlayer('b', 'BAT', 80, 8), makePlayer('c', 'AR', 70, 60)];
    expect(keeperIndex(xi)).toBe(1);
  });
});
