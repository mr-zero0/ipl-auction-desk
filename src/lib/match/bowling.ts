import { DEATH, PP, phaseOfOver } from './rates';

/**
 * Bowling laws and captaincy: the four-over limit, no consecutive overs, and a
 * plan that gives the new ball to the best powerplay bowlers, runs the cheapest
 * middle-over bowlers (usually spin) through overs 7-15 and keeps the best
 * death bowlers for overs 17-20. Part-timers appear only when the plan needs them.
 */

export const MAX_OVERS_PER_BOWLER = 4;
export const INNINGS_OVERS = 20;

const MAX_POWERPLAY_OVERS = 3;
/** At most this many of overs 17-20 for one bowler. */
const MAX_LATE_OVERS = 2;

export interface BowlerOption {
  /** Index into the bowling XI. */
  index: number;
  /** Cost per ball in each phase; lower is better. */
  cost: number[];
  /** Overs this bowler may still bowl. */
  quota: number;
  frontline: boolean;
}

/**
 * Can `remaining` consecutive overs still be bowled legally? `quotas[i]` is how
 * many overs bowler i has left and `prev` is the index (into quotas) of whoever
 * bowled the over just finished, or -1.
 *
 * With no two overs in a row from one bowler, a bowler can take at most every
 * other over: ceil(remaining / 2) of them, or floor(remaining / 2) if he may
 * not bowl the first.
 */
export function feasible(quotas: number[], prev: number, remaining: number): boolean {
  if (remaining <= 0) return true;
  const hi = Math.ceil(remaining / 2);
  const lo = Math.floor(remaining / 2);
  let sum = 0;
  for (let i = 0; i < quotas.length; i++) sum += Math.min(Math.max(quotas[i], 0), i === prev ? lo : hi);
  return sum >= remaining;
}

/** Indices into `options` of everyone who may bowl the next over without making the innings impossible to finish. */
export function legalChoices(options: BowlerOption[], prevIndex: number, oversLeft: number): number[] {
  const quotas = options.map((o) => o.quota);
  const out: number[] = [];
  for (let i = 0; i < options.length; i++) {
    if (options[i].quota <= 0 || options[i].index === prevIndex) continue;
    quotas[i] -= 1;
    if (feasible(quotas, i, oversLeft - 1)) out.push(i);
    quotas[i] += 1;
  }
  return out;
}

// Scratch buffers: planning runs once an over for every innings of a season, so it must not allocate.
const MAX_OPTIONS = 16;
const slots = new Int32Array(64);
const order = new Int32Array(64);
const quota = new Int32Array(MAX_OPTIONS);
const inPowerplay = new Int32Array(MAX_OPTIONS);
const late = new Int32Array(MAX_OPTIONS);

/** feasible() for a list of options, without building the quota array. */
function coverable(options: BowlerOption[], prevIndex: number, remaining: number): boolean {
  if (remaining <= 0) return true;
  const hi = (remaining + 1) >> 1;
  const lo = remaining >> 1;
  let sum = 0;
  for (let i = 0; i < options.length; i++) {
    const q = options[i].quota;
    const cap = options[i].index === prevIndex ? lo : hi;
    sum += q <= 0 ? 0 : q < cap ? q : cap;
  }
  return sum >= remaining;
}

/**
 * One greedy pass: the most valuable overs are filled first (the death from the
 * last over back, then the new ball, then the middle), each with the cheapest
 * bowler who is free for it. Leaves the answer in `slots` (indices into options).
 */
function greedy(options: BowlerOption[], fromOver: number, prevIndex: number, totalOvers: number, capped: boolean): boolean {
  const n = options.length;
  const count = totalOvers - fromOver;
  for (let i = 0; i < n; i++) {
    quota[i] = options[i].quota;
    inPowerplay[i] = 0;
    late[i] = 0;
  }
  for (let at = 0; at < count; at++) slots[at] = -1;
  for (let k = 0; k < count; k++) {
    const over = order[k];
    const at = over - fromOver;
    const phase = phaseOfOver(over);
    const before = at === 0 ? prevIndex : slots[at - 1] < 0 ? -1 : options[slots[at - 1]].index;
    const after = at + 1 < count && slots[at + 1] >= 0 ? options[slots[at + 1]].index : -1;
    const isLate = phase === DEATH && over >= 16;
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < n; i++) {
      if (quota[i] <= 0) continue;
      const index = options[i].index;
      if (index === before || index === after) continue;
      if (capped && ((phase === PP && inPowerplay[i] >= MAX_POWERPLAY_OVERS) || (isLate && late[i] >= MAX_LATE_OVERS))) continue;
      const c = options[i].cost[phase];
      if (c < bestCost) {
        bestCost = c;
        best = i;
      }
    }
    if (best < 0) return false;
    slots[at] = best;
    quota[best] -= 1;
    if (phase === PP) inPowerplay[best] += 1;
    if (isLate) late[best] += 1;
  }
  return true;
}

/** Last resort: any legal assignment, cheapest bowler first at every over. */
function search(options: BowlerOption[], fromOver: number, prevIndex: number, count: number): boolean {
  const q = options.map((o) => o.quota);
  const visit = (at: number, prev: number): boolean => {
    if (at === count) return true;
    const phase = phaseOfOver(fromOver + at);
    const ranked = options.map((_, i) => i).filter((i) => q[i] > 0 && options[i].index !== prev)
      .sort((a, b) => options[a].cost[phase] - options[b].cost[phase]);
    for (const i of ranked) {
      q[i] -= 1;
      if (feasible(q, i, count - at - 1)) {
        slots[at] = i;
        if (visit(at + 1, options[i].index)) return true;
      }
      q[i] += 1;
    }
    slots[at] = -1;
    return false;
  };
  return visit(0, prevIndex);
}

/** Fills `slots` with a plan from the given bowlers; false when they cannot cover the overs. */
function planWith(options: BowlerOption[], fromOver: number, prevIndex: number, totalOvers: number): boolean {
  const count = totalOvers - fromOver;
  if (options.length > MAX_OPTIONS || count > slots.length) return false;
  if (!coverable(options, prevIndex, count)) return false;
  let k = 0;
  for (let over = totalOvers - 1; over >= Math.max(fromOver, 15); over--) order[k++] = over;
  for (let over = fromOver; over < Math.min(6, totalOvers); over++) order[k++] = over;
  for (let over = Math.max(fromOver, 6); over < Math.min(15, totalOvers); over++) order[k++] = over;
  return greedy(options, fromOver, prevIndex, totalOvers, true)
    || greedy(options, fromOver, prevIndex, totalOvers, false)
    || search(options, fromOver, prevIndex, count);
}

/** Frontline bowlers on their own first; part-timers join one at a time, cheapest first, only while the overs cannot be covered. */
function solve(options: BowlerOption[], fromOver: number, prevIndex: number, totalOvers: number): BowlerOption[] | null {
  let allFrontline = true;
  for (let i = 0; i < options.length; i++) {
    if (!options[i].frontline) {
      allFrontline = false;
      break;
    }
  }
  if (allFrontline) return planWith(options, fromOver, prevIndex, totalOvers) ? options : null;
  const pool = options.filter((o) => o.frontline);
  if (planWith(pool, fromOver, prevIndex, totalOvers)) return pool;
  const reserves = options.filter((o) => !o.frontline).sort((a, b) => a.cost[1] - b.cost[1] || a.index - b.index);
  for (const next of reserves) {
    pool.push(next);
    if (planWith(pool, fromOver, prevIndex, totalOvers)) return pool;
  }
  return null;
}

/**
 * Assigns a bowler to every over from `fromOver` to the end of the innings.
 * Returns XI indices, one per over, or null when no legal assignment exists.
 * Frontline bowlers are tried on their own first; part-timers join one at a
 * time, cheapest first, only while the overs cannot otherwise be covered.
 * Deterministic: the same inputs always give the same plan.
 */
export function planOvers(options: BowlerOption[], fromOver: number, prevIndex: number, totalOvers = INNINGS_OVERS): number[] | null {
  const count = totalOvers - fromOver;
  if (count <= 0) return [];
  const pool = solve(options, fromOver, prevIndex, totalOvers);
  if (!pool) return null;
  const plan = new Array<number>(count);
  for (let at = 0; at < count; at++) plan[at] = pool[slots[at]].index;
  return plan;
}

/** The first over of planOvers() on its own: who bowls next. -1 when there is no legal plan. */
export function nextBowler(options: BowlerOption[], fromOver: number, prevIndex: number, totalOvers = INNINGS_OVERS): number {
  if (totalOvers - fromOver <= 0) return -1;
  const pool = solve(options, fromOver, prevIndex, totalOvers);
  return pool ? pool[slots[0]].index : -1;
}
