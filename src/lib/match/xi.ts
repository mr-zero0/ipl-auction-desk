import type { PlayerProfiles } from '@/lib/profile-types';
import { MAX_OVERSEAS_XI } from '@/lib/rules';
import type { Player } from '@/lib/types';
import { canBowl, playerKey, profilePosition } from './model';
import type { XIProblem } from './types';

/** A playing XI needs at least this many players who can bowl four overs. */
export const MIN_BOWLING_OPTIONS = 5;
export const XI_SIZE = 11;

/**
 * Checks a playing XI against the rules: exactly eleven different players from
 * the squad, at most four overseas, at least one wicketkeeper and at least five
 * bowling options. Returns every problem found; an empty array means legal.
 */
export function validateXI(squad: Player[], xiIds: string[]): XIProblem[] {
  const problems: XIProblem[] = [];
  const byId = new Map(squad.map((p) => [p.id, p]));
  if (xiIds.length !== XI_SIZE) {
    problems.push({ code: 'NOT_ELEVEN', message: `Pick exactly ${XI_SIZE} players (${xiIds.length} selected)`, found: xiIds.length, limit: XI_SIZE });
  }
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of xiIds) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  if (duplicates.size) {
    problems.push({ code: 'DUPLICATE', message: 'A player is selected more than once', found: duplicates.size, limit: 0, playerIds: [...duplicates] });
  }
  const strangers = [...seen].filter((id) => !byId.has(id));
  if (strangers.length) {
    problems.push({ code: 'NOT_IN_SQUAD', message: 'A selected player is not in the squad', found: strangers.length, limit: 0, playerIds: strangers });
  }
  const xi = [...seen].map((id) => byId.get(id)).filter((p): p is Player => p !== undefined);
  const overseas = xi.filter((p) => p.isOverseas);
  if (overseas.length > MAX_OVERSEAS_XI) {
    problems.push({
      code: 'TOO_MANY_OVERSEAS', message: `${overseas.length} overseas players (maximum ${MAX_OVERSEAS_XI})`,
      found: overseas.length, limit: MAX_OVERSEAS_XI, playerIds: overseas.map((p) => p.id),
    });
  }
  const keepers = xi.filter((p) => p.role === 'WK').length;
  if (keepers < 1) problems.push({ code: 'NO_KEEPER', message: 'Pick at least one wicketkeeper', found: 0, limit: 1 });
  const bowlers = xi.filter(canBowl).length;
  if (bowlers < MIN_BOWLING_OPTIONS) {
    problems.push({
      code: 'TOO_FEW_BOWLERS', message: `${bowlers} bowling options (minimum ${MIN_BOWLING_OPTIONS})`,
      found: bowlers, limit: MIN_BOWLING_OPTIONS,
    });
  }
  return problems;
}

const BAT_WEIGHTS = [1, 1, 1, 0.95, 0.9, 0.8, 0.65, 0.4, 0.25, 0.15, 0.1];
const BOWL_WEIGHTS = [1, 1, 1, 1, 1, 0.45, 0.1];

/** How strong an eleven is on paper: a deep batting order plus five frontline bowlers and a sixth option. */
export function xiStrength(xi: Player[]): number {
  const bats = xi.map((p) => p.bat).sort((a, b) => b - a);
  const attack = xi.filter((p) => p.role !== 'WK').sort((a, b) => b.bowl - a.bowl);
  let total = 0;
  bats.forEach((b, i) => (total += b * (BAT_WEIGHTS[i] ?? 0)));
  attack.forEach((p, i) => (total += p.bowl * (BOWL_WEIGHTS[i] ?? 0)));
  // A balanced attack: captains want at least one spinner and two seamers among the main five.
  const main = attack.slice(0, 5);
  if (!main.some((p) => p.bowlingType === 'SPIN')) total -= 4;
  if (main.filter((p) => p.bowlingType === 'PACE').length < 2) total -= 4;
  return total;
}

function legal(xi: Player[]): boolean {
  return (
    xi.length === XI_SIZE &&
    xi.filter((p) => p.isOverseas).length <= MAX_OVERSEAS_XI &&
    xi.some((p) => p.role === 'WK') &&
    xi.filter(canBowl).length >= MIN_BOWLING_OPTIONS
  );
}

/**
 * The best legal eleven from a squad: starts from a sensible template (keeper,
 * five bowlers, best batters) and then swaps players in and out while that
 * raises xiStrength without breaking a rule. If the squad cannot field a legal
 * XI (for instance it has no keeper) the strongest available eleven is returned
 * and validateXI will say what is wrong with it.
 */
export function autoXI(squad: Player[]): Player[] {
  const by = (key: (p: Player) => number) => (a: Player, b: Player) => key(b) - key(a) || (a.id < b.id ? -1 : 1);
  const xi: Player[] = [];
  let overseas = 0;
  const taken = new Set<string>();
  const add = (p: Player | undefined): boolean => {
    if (!p || taken.has(p.id) || xi.length >= XI_SIZE) return false;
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
  const bowlers = squad.filter(canBowl).sort(by((p) => p.bowl));
  addBest(squad.filter((p) => p.role === 'WK').sort(by((p) => p.bat)), 1);
  addBest(bowlers.filter((p) => p.bowlingType === 'SPIN'), 1);
  addBest(bowlers.filter((p) => p.bowlingType === 'PACE'), 2);
  addBest(bowlers, MIN_BOWLING_OPTIONS - xi.filter(canBowl).length);
  addBest(squad.slice().sort(by((p) => p.bat)), XI_SIZE);
  // Not enough domestic players to finish the eleven: complete it anyway so validateXI can report why.
  for (const p of squad.slice().sort(by((p) => p.bat))) {
    if (xi.length >= XI_SIZE) break;
    if (!taken.has(p.id)) {
      xi.push(p);
      taken.add(p.id);
    }
  }
  if (!legal(xi)) return battingOrder(xi);

  for (let pass = 0; pass < 40; pass++) {
    let bestGain = 1e-9;
    let swap: [number, Player] | null = null;
    const current = xiStrength(xi);
    for (let i = 0; i < xi.length; i++) {
      for (const candidate of squad) {
        if (taken.has(candidate.id)) continue;
        const trial = xi.slice();
        trial[i] = candidate;
        if (!legal(trial)) continue;
        const gain = xiStrength(trial) - current;
        if (gain > bestGain) {
          bestGain = gain;
          swap = [i, candidate];
        }
      }
    }
    if (!swap) break;
    taken.delete(xi[swap[0]].id);
    taken.add(swap[1].id);
    xi[swap[0]] = swap[1];
  }
  return battingOrder(xi);
}

/**
 * Batting order for an eleven. A profile's real batting positions decide where
 * a player goes when it has enough innings; otherwise specialist batters go in
 * rating order with big hitters pushed down to finish and accumulators up to
 * anchor, and the bowlers follow by batting ability.
 */
export function battingOrder(xi: Player[], profiles?: PlayerProfiles): Player[] {
  const ranked = xi.slice().sort((a, b) => b.bat - a.bat || (a.id < b.id ? -1 : 1));
  const rank = new Map(ranked.map((p, i) => [p.id, i + 1]));
  const position = (p: Player): number => {
    const r = rank.get(p.id) ?? XI_SIZE;
    const real = profiles ? profilePosition(profiles[playerKey(p)]) : null;
    if (real && real.innings >= 5) {
      const trust = real.innings / (real.innings + 10);
      return trust * real.position + (1 - trust) * r;
    }
    if (r > 7 || p.stats.runs < 150 || !(p.stats.strikeRate > 0)) return r;
    // Hitters (strike rate well above what the rating implies) finish; accumulators anchor.
    const style = Math.max(-1, Math.min(1, (p.stats.strikeRate - (96 + 0.5 * p.bat)) / 28));
    return r + 1.4 * style;
  };
  const keyed = xi.map((p) => ({ p, pos: position(p) }));
  keyed.sort((a, b) => a.pos - b.pos || b.p.bat - a.p.bat || (a.p.id < b.p.id ? -1 : 1));
  return keyed.map((k) => k.p);
}

/** Index of the player who keeps wicket: the best-batting keeper, or failing that a non-bowler. */
export function keeperIndex(xi: Array<Pick<Player, 'role' | 'bat' | 'bowl'>>): number {
  let best = -1;
  xi.forEach((p, i) => {
    if (p.role === 'WK' && (best < 0 || p.bat > xi[best].bat)) best = i;
  });
  if (best >= 0) return best;
  xi.forEach((p, i) => {
    if (best < 0 || p.bowl < xi[best].bowl) best = i;
  });
  return best;
}
