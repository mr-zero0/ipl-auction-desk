import { describe, expect, it } from 'vitest';
import { makeRng } from '@/lib/rng';
import { draw, drawNormal, mixSeed } from './rng';

describe('match rng', () => {
  it('reproduces mulberry32 from src/lib/rng.ts exactly', () => {
    for (const seed of [0, 1, 42, 123456789, 0xffffffff]) {
      const reference = makeRng(seed);
      const holder = { rng: seed };
      for (let i = 0; i < 200; i++) expect(draw(holder)).toBe(reference());
    }
  });

  it('resumes from its numeric state after a JSON round trip', () => {
    const a = { rng: 99 };
    for (let i = 0; i < 17; i++) draw(a);
    const b = JSON.parse(JSON.stringify(a)) as { rng: number };
    expect(Number.isInteger(b.rng)).toBe(true);
    for (let i = 0; i < 50; i++) expect(draw(b)).toBe(draw(a));
  });

  it('draws roughly standard normal values', () => {
    const h = { rng: 7 };
    let sum = 0;
    let sq = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const x = drawNormal(h);
      sum += x;
      sq += x * x;
    }
    expect(Math.abs(sum / n)).toBeLessThan(0.03);
    expect(Math.abs(sq / n - 1)).toBeLessThan(0.05);
  });

  it('spreads derived seeds', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(mixSeed(11, i));
    expect(seen.size).toBe(500);
    expect(mixSeed(1, 2, 3)).toBe(mixSeed(1, 2, 3));
    expect(mixSeed(1, 2, 3)).not.toBe(mixSeed(1, 3, 2));
  });
});
