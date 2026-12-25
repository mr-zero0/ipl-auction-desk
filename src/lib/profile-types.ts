/**
 * Real phase-wise tendencies of a player, computed from IPL ball-by-ball records
 * by scripts/data/build-players.mjs and stored in src/data/profiles.json, keyed
 * by Player.key. The match engine blends these with the player's ratings,
 * trusting the profile more as its sample (balls) grows.
 *
 * Phases: powerplay = overs 1-6, middle = overs 7-15, death = overs 16-20.
 */
export type Phase = 'pp' | 'mid' | 'death';

/** Legal balls faced and what came of them. */
export interface BatSplit {
  balls: number;
  runs: number;
  outs: number;
  dots: number;
  fours: number;
  sixes: number;
}

/** Legal balls bowled and what came of them; wides and no-balls are counted separately. */
export interface BowlSplit {
  balls: number;
  runs: number;
  wickets: number;
  dots: number;
  fours: number;
  sixes: number;
  wides: number;
  noballs: number;
}

export interface BatProfile {
  innings: number;
  phases: Record<Phase, BatSplit>;
  vsPace?: BatSplit;
  vsSpin?: BatSplit;
  /** How often the player came in at each batting position; index 0 is the opener slot. */
  positions?: number[];
}

export interface BowlProfile {
  innings: number;
  phases: Record<Phase, BowlSplit>;
}

export interface PlayerProfile {
  /** Seasons the sample is drawn from, for example [2022, 2026]. */
  span: [number, number];
  bat?: BatProfile;
  bowl?: BowlProfile;
}

export type PlayerProfiles = Record<string, PlayerProfile>;
