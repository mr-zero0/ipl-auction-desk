import type { Player } from '@/lib/types';

/**
 * Career figures and biography lines for a player card.
 *
 * The player data is regenerated from ball-by-ball records and gains optional
 * fields (age, styles, last side, averages, best figures). Everything beyond the
 * five basic figures is read as "whatever is there": an absent, blank or malformed
 * value drops its cell and nothing else.
 */
export interface Fact {
  label: string;
  value: string;
  /** Spelled-out meaning of the label, for the tooltip and screen readers. */
  title: string;
}

const DASH = '–';

const field = (source: unknown, ...keys: string[]): unknown => {
  if (!source || typeof source !== 'object') return undefined;
  const record = source as Record<string, unknown>;
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
};

const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

const whole = (value: number): string => String(Math.round(value));
const oneDecimal = (value: number): string => String(Math.round(value * 10) / 10);
const twoDecimals = (value: number): string => value.toFixed(2);

const TEAM_CODES: Record<string, string> = {
  'chennai super kings': 'CSK', 'mumbai indians': 'MI', 'royal challengers bengaluru': 'RCB',
  'royal challengers bangalore': 'RCB', 'kolkata knight riders': 'KKR', 'rajasthan royals': 'RR',
  'sunrisers hyderabad': 'SRH', 'gujarat titans': 'GT', 'lucknow super giants': 'LSG', 'delhi capitals': 'DC',
  'delhi daredevils': 'DD', 'punjab kings': 'PBKS', 'kings xi punjab': 'KXIP', 'deccan chargers': 'DCH',
  'kochi tuskers kerala': 'KTK', 'pune warriors': 'PWI', 'pune warriors india': 'PWI',
  'rising pune supergiant': 'RPS', 'rising pune supergiants': 'RPS', 'gujarat lions': 'GL',
};

/** Scoreboard code of an IPL side, past or present; an unknown name is returned unchanged. */
export function teamCode(name: string): string {
  const trimmed = name.trim();
  const known = TEAM_CODES[trimmed.toLowerCase()];
  if (known) return known;
  return /^[A-Za-z]{2,5}$/.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}

function ageOn(dateOfBirth: string, now: Date): number | undefined {
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return undefined;
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const beforeBirthday = now.getUTCMonth() < born.getUTCMonth()
    || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export interface PlayerBio {
  age?: number;
  /** For example "Right hand Bat". */
  batting?: string;
  /** For example "Right arm Fast medium". */
  bowling?: string;
  /** Scoreboard code of the side the player last appeared for. */
  lastTeam?: string;
}

/** What the data says about the player beyond the figures; every part may be missing. */
export function playerBio(player: Player, now: Date = new Date()): PlayerBio {
  const dateOfBirth = text(field(player, 'dob', 'dateOfBirth', 'birthDate', 'born'));
  const age = num(field(player, 'age')) ?? (dateOfBirth ? ageOn(dateOfBirth, now) : undefined);
  const last = text(field(player, 'lastTeam'));
  return {
    age: age !== undefined && age >= 14 && age <= 60 ? Math.floor(age) : undefined,
    batting: text(field(player, 'battingStyle', 'batting')),
    bowling: text(field(player, 'bowlingStyle', 'bowling')),
    lastTeam: last ? teamCode(last) : undefined,
  };
}

/** Biography in short parts, in reading order: age, batting hand, bowling style, most recent IPL side. */
export function bioParts(player: Player, now: Date = new Date()): string[] {
  const bio = playerBio(player, now);
  return [
    bio.age !== undefined ? `Age ${bio.age}` : null,
    bio.batting ?? null,
    bio.bowling ?? null,
    bio.lastTeam ? `Last: ${bio.lastTeam}` : null,
  ].filter((part): part is string => part !== null);
}

/** Codes of the IPL sides the player has appeared for, oldest first, without repeats. */
export function iplSides(player: Player): string[] {
  const teams = field(player, 'iplTeams', 'teams');
  if (!Array.isArray(teams)) return [];
  const codes = teams.map((team) => text(team)).filter((team): team is string => !!team).map(teamCode);
  return [...new Set(codes)];
}

function highestScore(stats: unknown): string | undefined {
  const raw = field(stats, 'highest', 'highestScore', 'highScore', 'hs');
  const written = text(raw);
  if (written) return written;
  const runs = num(raw);
  if (runs === undefined) return undefined;
  return `${whole(runs)}${field(stats, 'highestNotOut', 'hsNotOut') === true ? '*' : ''}`;
}

function bestBowling(stats: unknown): string | undefined {
  const raw = field(stats, 'bestBowling', 'best', 'bbi');
  const written = text(raw);
  if (written) return written;
  const wickets = num(field(raw, 'wickets', 'w'));
  const runs = num(field(raw, 'runs', 'r'));
  return wickets !== undefined && runs !== undefined ? `${whole(wickets)}/${whole(runs)}` : undefined;
}

/**
 * Career figures for the card, the most telling for the player's role first.
 * With only the basic data this is the classic five (matches, runs, strike rate,
 * wickets, economy); richer data replaces the cells that say nothing about the player.
 */
export function statCells(player: Player, max: number): Fact[] {
  const stats = player.stats;
  const wickets = num(stats.wickets) ?? 0;
  const bowls = wickets > 0 || (num(stats.economy) ?? 0) > 0;

  const average = num(field(stats, 'average', 'battingAverage', 'avg'));
  const highest = highestScore(stats);
  const fifties = num(field(stats, 'fifties'));
  const hundreds = num(field(stats, 'hundreds'));
  const fours = num(field(stats, 'fours'));
  const sixes = num(field(stats, 'sixes'));
  const best = bestBowling(stats);
  const bowlingAverage = num(field(stats, 'bowlingAverage', 'bowlAverage'));
  const bowlingStrikeRate = num(field(stats, 'bowlingStrikeRate', 'bowlStrikeRate'));

  const matches: Fact = { label: 'Mat', value: whole(num(stats.matches) ?? 0), title: 'IPL matches' };
  const runs: Fact = { label: 'Runs', value: whole(num(stats.runs) ?? 0), title: 'IPL runs' };
  const strikeRate: Fact = { label: 'SR', value: stats.strikeRate > 0 ? oneDecimal(stats.strikeRate) : DASH, title: 'Batting strike rate' };
  const wicketsCell: Fact = { label: 'Wkts', value: whole(wickets), title: 'IPL wickets' };
  const economy: Fact = { label: 'Econ', value: bowls && stats.economy > 0 ? twoDecimals(stats.economy) : DASH, title: 'Economy rate: runs conceded an over' };

  const avgCell: Fact | null = average !== undefined && average > 0 ? { label: 'Avg', value: twoDecimals(average), title: 'Batting average' } : null;
  const hsCell: Fact | null = highest ? { label: 'HS', value: highest, title: 'Highest score' } : null;
  const milestones: Fact | null = fifties !== undefined || hundreds !== undefined
    ? { label: '50/100', value: `${whole(fifties ?? 0)}/${whole(hundreds ?? 0)}`, title: 'Fifties and hundreds' }
    : null;
  const foursCell: Fact | null = fours !== undefined ? { label: '4s', value: whole(fours), title: 'Fours hit' } : null;
  const sixesCell: Fact | null = sixes !== undefined ? { label: '6s', value: whole(sixes), title: 'Sixes hit' } : null;
  const bestCell: Fact | null = best ? { label: 'Best', value: best, title: 'Best bowling in an innings' } : null;
  const bowlAvgCell: Fact | null = bowlingAverage !== undefined && bowlingAverage > 0 ? { label: 'B.Avg', value: twoDecimals(bowlingAverage), title: 'Bowling average: runs conceded a wicket' } : null;
  const bowlSrCell: Fact | null = bowlingStrikeRate !== undefined && bowlingStrikeRate > 0 ? { label: 'B.SR', value: oneDecimal(bowlingStrikeRate), title: 'Bowling strike rate: balls bowled a wicket' } : null;

  let cells: Array<Fact | null>;
  if (player.role === 'BOWL') {
    cells = [matches, wicketsCell, economy, bestCell, bowlAvgCell, bowlSrCell, runs, strikeRate, hsCell];
  } else if (player.role === 'AR') {
    cells = [matches, runs, strikeRate, wicketsCell, economy, avgCell, hsCell, bestCell, milestones, sixesCell];
  } else {
    cells = [matches, runs, avgCell, strikeRate, hsCell, milestones, foursCell, sixesCell, ...(bowls ? [wicketsCell, economy, bestCell] : [])];
    // With little beyond the basics, a batter still gets the familiar five figures.
    if (!bowls && cells.filter(Boolean).length < 5) cells = [...cells, wicketsCell, economy];
  }
  return cells.filter((cell): cell is Fact => cell !== null).slice(0, Math.max(0, max));
}
