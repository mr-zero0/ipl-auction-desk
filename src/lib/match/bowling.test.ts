import { describe, expect, it } from 'vitest';
import { feasible, legalChoices, planOvers, type BowlerOption } from './bowling';

/** Exhaustive search: is there any legal way to bowl `remaining` overs? */
function bruteForce(quotas: number[], prev: number, remaining: number): boolean {
  if (remaining === 0) return true;
  for (let i = 0; i < quotas.length; i++) {
    if (i === prev || quotas[i] <= 0) continue;
    quotas[i] -= 1;
    const ok = bruteForce(quotas, i, remaining - 1);
    quotas[i] += 1;
    if (ok) return true;
  }
  return false;
}

function option(index: number, quota = 4, cost = [1.5, 1.4, 1.8], frontline = true): BowlerOption {
  return { index, quota, cost, frontline };
}

function assertLegal(plan: number[], options: BowlerOption[], prev: number) {
  const used = new Map<number, number>();
  plan.forEach((bowler, i) => {
    expect(bowler).not.toBe(i === 0 ? prev : plan[i - 1]);
    used.set(bowler, (used.get(bowler) ?? 0) + 1);
  });
  for (const [bowler, overs] of used) {
    const quota = options.find((o) => o.index === bowler)?.quota ?? 0;
    expect(overs).toBeLessThanOrEqual(quota);
  }
}

describe('feasible', () => {
  it('agrees with exhaustive search on every small case', () => {
    let checked = 0;
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) for (let c = 0; c <= 3; c++) for (let d = 0; d <= 2; d++) {
      for (let remaining = 0; remaining <= 9; remaining++) {
        for (let prev = -1; prev < 4; prev++) {
          const quotas = [a, b, c, d];
          expect(feasible(quotas, prev, remaining)).toBe(bruteForce(quotas, prev, remaining));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(10000);
  });

  it('needs five bowlers for twenty overs', () => {
    expect(feasible([4, 4, 4, 4], -1, 20)).toBe(false);
    expect(feasible([4, 4, 4, 4, 4], -1, 20)).toBe(true);
  });
});

describe('legalChoices', () => {
  it('bars the previous bowler and anyone out of overs', () => {
    const options = [option(3, 0), option(5, 2), option(7, 4), option(8, 4), option(9, 4), option(10, 4)];
    const choices = legalChoices(options, 7, 10).map((i) => options[i].index);
    expect(choices).not.toContain(3);
    expect(choices).not.toContain(7);
    expect(choices).toEqual([5, 8, 9, 10]);
  });

  it('refuses a choice that would leave the innings impossible to finish', () => {
    // Three overs left, A has two overs, B and C one each. If A does not bowl now the rest cannot be covered... unless B or C go first.
    const options = [option(0, 3), option(1, 1)];
    // Overs left 3: A B A is the only way, so B may not open.
    expect(legalChoices(options, -1, 3).map((i) => options[i].index)).toEqual([0]);
  });
});

describe('planOvers', () => {
  it('produces a legal twenty-over plan with exactly five bowlers', () => {
    const options = [0, 1, 2, 3, 4].map((i) => option(i));
    const plan = planOvers(options, 0, -1);
    expect(plan).not.toBeNull();
    expect(plan).toHaveLength(20);
    assertLegal(plan as number[], options, -1);
    for (let i = 0; i < 5; i++) expect((plan as number[]).filter((b) => b === i)).toHaveLength(4);
  });

  it('keeps the best death bowlers for the last four overs and spin for the middle', () => {
    const options = [
      option(0, 4, [1.3, 1.5, 1.5]), // new-ball specialist
      option(1, 4, [1.4, 1.5, 1.4]), // new ball and death
      option(2, 4, [1.7, 1.2, 1.9]), // spinner
      option(3, 4, [1.7, 1.25, 1.9]), // spinner
      option(4, 4, [1.6, 1.5, 1.3]), // death specialist
      option(5, 4, [1.8, 1.6, 2.0]), // sixth option
    ];
    const plan = planOvers(options, 0, -1) as number[];
    assertLegal(plan, options, -1);
    const lastFour = plan.slice(16);
    expect(lastFour.filter((b) => b === 4)).toHaveLength(2);
    expect(lastFour.filter((b) => b === 1)).toHaveLength(2);
    expect(plan.slice(0, 2).sort()).toEqual([0, 1]);
    const middle = plan.slice(6, 15);
    expect(middle.filter((b) => b === 2 || b === 3).length).toBeGreaterThanOrEqual(7);
  });

  it('only turns to a part-timer when the attack cannot cover the overs', () => {
    const five = [0, 1, 2, 3, 4].map((i) => option(i));
    const partTimer = option(9, 4, [1.0, 1.0, 1.0], false);
    const plan = planOvers([...five, partTimer], 0, -1) as number[];
    expect(plan).not.toContain(9);

    const four = [0, 1, 2, 3].map((i) => option(i));
    const needed = planOvers([...four, option(9, 4, [3, 3, 3], false)], 0, -1) as number[];
    expect(needed.filter((b) => b === 9)).toHaveLength(4);
    assertLegal(needed, [...four, partTimer], -1);
  });

  it('replans mid-innings around overs already bowled', () => {
    const options = [option(0, 1), option(1, 2), option(2, 4), option(3, 2), option(4, 3)];
    const plan = planOvers(options, 8, 2) as number[];
    expect(plan).toHaveLength(12);
    assertLegal(plan, options, 2);
  });

  it('returns null when the overs cannot be covered', () => {
    expect(planOvers([option(0), option(1), option(2), option(3)], 0, -1)).toBeNull();
    expect(planOvers([option(0, 4)], 19, 0)).toBeNull();
  });

  it('always finds a plan when one exists, whatever the quotas', () => {
    let seed = 12345;
    const next = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    for (let trial = 0; trial < 400; trial++) {
      const n = 3 + Math.floor(next() * 5);
      const options = Array.from({ length: n }, (_, i) => option(i, Math.floor(next() * 5), [1 + next(), 1 + next(), 1 + next()], next() > 0.2));
      const from = Math.floor(next() * 20);
      const prev = next() < 0.8 ? Math.floor(next() * n) : -1;
      const quotas = options.map((o) => o.quota);
      const possible = feasible(quotas, prev, 20 - from);
      const plan = planOvers(options, from, prev);
      expect(plan !== null).toBe(possible);
      if (plan) assertLegal(plan, options, prev);
    }
  });
});
