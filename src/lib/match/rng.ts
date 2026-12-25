/**
 * mulberry32 with its state held as a plain number, so a match can be saved
 * between balls. `draw` yields exactly the sequence of `makeRng(seed)` in
 * src/lib/rng.ts when `holder.rng` starts at `seed` (see rng.test.ts).
 */
export interface RngHolder {
  rng: number;
}

export function draw(holder: RngHolder): number {
  const a = (holder.rng + 0x6d2b79f5) >>> 0;
  holder.rng = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Standard normal by Box-Muller; uses two draws. */
export function drawNormal(holder: RngHolder): number {
  const u = Math.max(draw(holder), 1e-12);
  const v = draw(holder);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Mixes integers into a well-spread 32-bit seed (used for per-match and per-ball sub-streams). */
export function mixSeed(a: number, b: number, c = 0): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h ^ (c + 0x165667b1), 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
