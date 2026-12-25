import type { BowlingType, Player, Role } from '@/lib/types';
import type { TeamInput } from './types';

/**
 * Synthetic squads for tests and for fitting the calibration table. They are
 * built here, not taken from the auction pool, so the engine's tests do not
 * move when the pool changes. The shape mirrors a typical IPL squad: a strong
 * top six, three all-rounders, eight specialist bowlers, six overseas players.
 */

export function makePlayer(
  id: string, role: Role, bat: number, bowl: number,
  options: { type?: BowlingType; overseas?: boolean; strikeRate?: number; name?: string } = {},
): Player {
  return {
    id,
    name: options.name ?? `Player ${id}`,
    country: options.overseas ? 'Australia' : 'India',
    isOverseas: options.overseas ?? false,
    isCapped: true,
    role,
    bowlingType: options.type,
    basePrice: 100,
    stats: { matches: 60, runs: bat > 40 ? 1500 : 60, strikeRate: options.strikeRate ?? (bat > 40 ? 140 : 95), wickets: bowl > 40 ? 60 : 0, economy: bowl > 40 ? 8.5 : 0 },
    bat,
    bowl,
    set: '',
  };
}

type Row = [suffix: string, role: Role, bat: number, bowl: number, type: BowlingType | undefined, overseas: boolean, strikeRate: number];

const TEMPLATE: Row[] = [
  ['op1', 'BAT', 87, 12, undefined, true, 150],
  ['op2', 'BAT', 84, 10, undefined, false, 142],
  ['top3', 'BAT', 86, 14, undefined, false, 138],
  ['mid4', 'BAT', 81, 16, undefined, false, 144],
  ['mid5', 'BAT', 77, 12, undefined, true, 152],
  ['bat6', 'BAT', 70, 10, undefined, false, 132],
  ['wk1', 'WK', 84, 5, undefined, true, 148],
  ['wk2', 'WK', 72, 5, undefined, false, 136],
  ['ar1', 'AR', 81, 68, 'PACE', true, 156],
  ['ar2', 'AR', 74, 79, 'SPIN', false, 134],
  ['ar3', 'AR', 66, 74, 'PACE', false, 140],
  ['pace1', 'BOWL', 22, 89, 'PACE', true, 110],
  ['pace2', 'BOWL', 14, 84, 'PACE', false, 90],
  ['pace3', 'BOWL', 18, 80, 'PACE', false, 100],
  ['pace4', 'BOWL', 10, 76, 'PACE', false, 85],
  ['pace5', 'BOWL', 12, 71, 'PACE', false, 85],
  ['spin1', 'BOWL', 16, 87, 'SPIN', true, 95],
  ['spin2', 'BOWL', 12, 81, 'SPIN', false, 90],
  ['spin3', 'BOWL', 8, 74, 'SPIN', false, 80],
];

/** A full squad for team `id`; `offset` lifts or lowers every main rating to make stronger and weaker sides. */
export function makeSquad(id: string, offset = 0): Player[] {
  return TEMPLATE.map(([suffix, role, bat, bowl, type, overseas, strikeRate]) => {
    const mainBat = bat >= 40 ? bat + offset : bat;
    const mainBowl = bowl >= 40 ? bowl + offset : bowl;
    return makePlayer(`${id}-${suffix}`, role, mainBat, mainBowl, { type, overseas, strikeRate, name: `${id.toUpperCase()} ${suffix}` });
  });
}

export function makeTeam(id: string, offset = 0): TeamInput {
  return { id, name: `Team ${id.toUpperCase()}`, code: id.toUpperCase(), squad: makeSquad(id, offset) };
}

export const LEAGUE_IDS = ['csk', 'mi', 'rcb', 'kkr', 'rr', 'srh', 'gt', 'lsg', 'dc', 'pbks'];
/** Ten sides whose strength spreads the way real IPL squads do: a few points either side of the average. */
export const LEAGUE_OFFSETS = [3, 2.2, 1.5, 0.8, 0.2, -0.2, -0.8, -1.5, -2.2, -3];

export function makeLeague(): TeamInput[] {
  return LEAGUE_IDS.map((id, i) => makeTeam(id, LEAGUE_OFFSETS[i]));
}
