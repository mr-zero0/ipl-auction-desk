import type { PlayerProfiles } from '@/lib/profile-types';
import type { Player } from '@/lib/types';
import { MAX_OVERS_PER_BOWLER, planOvers, type BowlerOption } from './bowling';
import { bowlingCost, canBowl, rawPlayer } from './model';
import { OUTCOMES, PACE, POSITION_SHARE, SPIN, phaseOfOver } from './rates';
import type { LeagueBaseline } from './types';
import { keeperIndex } from './xi';

/**
 * Centres player multipliers on a league.
 *
 * The base rates describe what an average IPL line-up does in each phase. For
 * the simulated league to reproduce them, the players who actually face and
 * bowl the balls must average a multiplier of 1. The baseline is that average:
 * batting multipliers weighted by how often each batting position faces a ball
 * in each phase (from the real data), bowling multipliers weighted by the overs
 * each bowler would be given. Dividing every player's multipliers by it makes
 * the simulation robust to the scale of the ratings: only differences between
 * players matter.
 *
 * `lineups` are elevens in batting order. A season passes all ten sides; a
 * one-off match passes its two.
 */
export function leagueBaseline(lineups: Player[][], profiles?: PlayerProfiles): LeagueBaseline {
  const bat = [0, 1, 2].map(() => new Array<number>(OUTCOMES).fill(0));
  const bowl = [0, 1, 2].map(() => new Array<number>(OUTCOMES + 2).fill(0));
  let sides = 0;
  for (const xi of lineups) {
    if (!xi.length) continue;
    sides++;
    const raws = xi.map((p) => rawPlayer(p, profiles));
    for (let phase = 0; phase < 3; phase++) {
      let covered = 0;
      for (let pos = 0; pos < raws.length && pos < 11; pos++) covered += POSITION_SHARE[phase][pos];
      for (let pos = 0; pos < raws.length && pos < 11; pos++) {
        const share = POSITION_SHARE[phase][pos] / (covered || 1);
        for (let k = 0; k < OUTCOMES; k++) bat[phase][k] += share * raws[pos].batM[phase][k];
      }
    }
    const keeper = keeperIndex(xi);
    const options: BowlerOption[] = [];
    raws.forEach((raw, index) => {
      if (index === keeper) return;
      const type = raw.player.bowlingType === 'PACE' ? PACE : SPIN;
      options.push({
        index,
        cost: raw.bowlM.map((row, phase) => bowlingCost(type, phase, row)),
        quota: MAX_OVERS_PER_BOWLER,
        frontline: canBowl(raw.player),
      });
    });
    const plan = planOvers(options, 0, -1);
    const overs = [0, 1, 2].map(() => new Map<number, number>());
    const perPhase = [0, 0, 0];
    if (plan) {
      plan.forEach((bowler, over) => {
        const phase = phaseOfOver(over);
        overs[phase].set(bowler, (overs[phase].get(bowler) ?? 0) + 1);
        perPhase[phase]++;
      });
    }
    for (let phase = 0; phase < 3; phase++) {
      if (!perPhase[phase]) {
        // No plan (fewer than three players who may bowl): fall back to a flat average of the options.
        for (const o of options) for (let j = 0; j < OUTCOMES + 2; j++) bowl[phase][j] += raws[o.index].bowlM[phase][j] / options.length;
        continue;
      }
      for (const [bowler, n] of overs[phase]) {
        const share = n / perPhase[phase];
        for (let j = 0; j < OUTCOMES + 2; j++) bowl[phase][j] += share * raws[bowler].bowlM[phase][j];
      }
    }
  }
  const scale = sides || 1;
  const safe = (x: number) => (x > 0 ? x / scale : 1);
  return { bat: bat.map((row) => row.map(safe)), bowl: bowl.map((row) => row.map(safe)) };
}
