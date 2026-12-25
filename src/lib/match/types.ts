import type { PlayerProfiles } from '@/lib/profile-types';
import type { BowlingType, Player, Role } from '@/lib/types';

/**
 * Every type in this file is plain JSON: no class instances, Maps, Sets, Dates
 * or functions. `JSON.parse(JSON.stringify(state))` is a faithful copy, so a
 * match can be saved between balls and a season after every match.
 */

export type Stage = 'LEAGUE' | 'Q1' | 'ELIM' | 'Q2' | 'FINAL';
/** 'auto' lets the engine read the game; the other three pin the batting side's risk level. */
export type Intent = 'auto' | 'defend' | 'normal' | 'attack';
export type TossDecision = 'bat' | 'bowl';
export type CoinSide = 'heads' | 'tails';
export type DismissalKind = 'bowled' | 'caught' | 'caught and bowled' | 'lbw' | 'stumped' | 'run out' | 'hit wicket';
export type ExtraKind = 'wide' | 'noball' | 'bye' | 'legbye';
/** 'full' builds an event (commentary + tracking) per ball; 'summary' skips that work and plays about 3x faster. */
export type Detail = 'full' | 'summary';
export type MatchStatus = 'toss' | 'live' | 'complete';
/** 0 = home side, 1 = away side. */
export type Side = 0 | 1;

// ------------------------------------------------------------------ setup

export interface TeamInput {
  id: string;
  name?: string;
  code?: string;
  squad: Player[];
  /** Player ids. Must pass validateXI, otherwise createMatch throws a LineupError. Omitted: autoXI(). */
  xi?: string[];
  /** Player ids in batting order (a permutation of the XI). Omitted: battingOrder(). */
  battingOrder?: string[];
}

/** Normalisers that centre player multipliers on the league the match belongs to. */
export interface LeagueBaseline {
  /** [phase][outcome]: mean batting multiplier of a typical line-up, weighted by who faces the balls. */
  bat: number[][];
  /** [phase][outcome + wide + no-ball]: mean bowling multiplier, weighted by who bowls the overs. */
  bowl: number[][];
}

export interface MatchSetup {
  id?: string;
  seed: number;
  stage?: Stage;
  home: TeamInput;
  away: TeamInput;
  /** One of VENUES[].id. Default: the home side's ground, else a neutral venue picked by the seed. */
  venueId?: string;
  /** True removes the home advantage (playoffs at a neutral ground). */
  neutral?: boolean;
  /** The side a human controls, if any. Enables setIntent / chooseBowler / decideToss for it. */
  userTeamId?: string | null;
  /** The user's coin call when their side is away, and what they do if they win the toss. */
  toss?: { call?: CoinSide; decision?: TossDecision };
  profiles?: PlayerProfiles;
  /** Default: centred on the two sides in this match. A season passes its league-wide baseline. */
  baseline?: LeagueBaseline;
  detail?: Detail;
}

// ------------------------------------------------------------------ state

/** A player as the engine sees him: ratings blended with his profile and centred on the league. */
export interface MatchPlayer {
  id: string;
  name: string;
  key: string;
  role: Role;
  type: BowlingType | null;
  overseas: boolean;
  bat: number;
  bowl: number;
  /** Batting multipliers on the league base rates: [phase][dot, 1, 2, 3, 4, 6, wicket]. */
  batM: number[][];
  /** Bowling multipliers: [phase][dot, 1, 2, 3, 4, 6, wicket, wide, no-ball]. */
  bowlM: number[][];
  /** Extra batting multipliers by bowling type: [pace, spin][dot, four, six, wicket]. */
  vs: number[][];
  /** Form on the day, a standard-normal draw fixed at the toss. */
  form: number;
  /** Cost of one ball from this bowler in each phase (expected runs minus the value of wickets). Lower is better. */
  bowlCost: number[];
  /** Run-scoring power at the death; picks finishers and Super Over batters. */
  hitting: number;
  /** Preferred batting position (1-11) taken from the profile when it has one, else 0. */
  slot: number;
  canBowl: boolean;
}

export interface TeamState {
  id: string;
  name: string;
  code: string;
  /** The eleven, in batting order. Indices into this array identify players everywhere in the state. */
  xi: MatchPlayer[];
  keeper: number;
  home: boolean;
}

export interface Conditions {
  venueId: string;
  /** Log run factor of the surface on the day (venue + pitch of the day). 0 is an average IPL pitch. */
  pitch: number;
  /** Positive helps spin and hurts pace; negative the reverse. */
  spin: number;
  /** Second-innings dew: makes the ball hard to grip, so chasing gets easier. */
  dew: number;
  /** Boundary distances in metres, straight and square. */
  boundary: [number, number];
  homeEdge: number;
}

export interface Toss {
  coin: CoinSide;
  call: CoinSide;
  /** The away captain calls. */
  calledBy: Side;
  winner: Side;
  /** Null only while the engine waits for the user's decision (status 'toss'). */
  decision: TossDecision | null;
  /** What the engine would do with this toss at this ground today; used when the AI wins it, shown as a hint to the user. */
  advice: TossDecision;
}

export interface Dismissal {
  kind: DismissalKind;
  /** Index into the bowling XI, or -1 for a run out. */
  bowler: number;
  /** Index into the bowling XI of the catcher / keeper / fielder, or -1. */
  fielder: number;
}

export interface BatLine {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  /** Order of arrival at the crease, 1-based. */
  position: number;
  out: Dismissal | null;
}

export interface BowlLine {
  balls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
  dots: number;
  /** Overs started, for the four-over limit. */
  overs: number;
  /** Consecutive wicket-taking deliveries, for hat-tricks. */
  streak: number;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  /** Legal balls bowled when the wicket fell. */
  balls: number;
  batter: number;
}

export interface Partnership {
  wicket: number;
  runs: number;
  balls: number;
  batters: [number, number];
  /** Runs off each batter's own bat within the stand. */
  contributions: [number, number];
}

export interface OverSummary {
  runs: number;
  wickets: number;
  bowler: number;
}

export interface InningsState {
  /** 1 and 2 are the match innings; 3, 4, ... are Super Over innings. */
  no: number;
  batting: Side;
  bowling: Side;
  superOver: boolean;
  target: number | null;
  maxBalls: number;
  maxWickets: number;
  runs: number;
  wickets: number;
  /** Legal balls bowled. */
  balls: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  /** Batting order for this innings as indices into the batting XI. */
  order: number[];
  striker: number;
  nonStriker: number;
  /** Position in `order` of the next batter to come in. */
  nextIn: number;
  /** Index into the bowling XI, or -1 when the next over's bowler is not chosen yet. */
  bowler: number;
  lastBowler: number;
  overBalls: number;
  overRuns: number;
  overConceded: number;
  overWickets: number;
  overExtras: boolean;
  freeHit: boolean;
  /** Indexed by batting XI position; null until the player comes in. */
  bat: Array<BatLine | null>;
  /** Indexed by bowling XI position; null until the player bowls. */
  bowl: Array<BowlLine | null>;
  fow: FallOfWicket[];
  partnerships: Partnership[];
  overs: OverSummary[];
  powerplay: { runs: number; wickets: number };
  closed: boolean;
}

export interface Decision {
  /** Delivery serial the decision took effect before (state.seq at the time). */
  seq: number;
  kind: 'intent' | 'bowler';
  side: Side;
  value: string;
}

export interface ResultInfo {
  winner: Side;
  winnerId: string;
  loserId: string;
  /** True when the scores were level after 40 overs and a Super Over decided it. */
  tied: boolean;
  superOvers: number;
  byRuns: number | null;
  byWickets: number | null;
  ballsLeft: number | null;
  /** "Mumbai Indians won by 5 wickets with 7 balls left". */
  text: string;
  /** "MI won by 5 wkts". */
  short: string;
  playerOfTheMatch: { playerId: string; name: string; teamId: string; line: string; points: number };
}

export interface MatchState {
  version: 1;
  id: string;
  stage: Stage;
  seed: number;
  /** mulberry32 state; advances with every random decision that affects the game. */
  rng: number;
  /** RNG state straight after the toss: replay() restarts from here. */
  rng0: number;
  detail: Detail;
  status: MatchStatus;
  teams: [TeamState, TeamState];
  userSide: Side | null;
  conditions: Conditions;
  toss: Toss;
  innings: InningsState[];
  /** Delivery serial: counts every ball bowled in the match, wides and no-balls included. */
  seq: number;
  /** Batting intent per side. */
  intent: [Intent, Intent];
  /** Bowler picked by the user for the over about to start, as an index into the bowling XI, or -1. */
  pick: number;
  decisions: Decision[];
  /** Recently used commentary lines, so the feed does not repeat itself. */
  recent: number[];
  /** Per side: batters dismissed in Super Overs and the bowler of the last one (both barred from the next). */
  superOver: Array<{ out: number[]; bowler: number }>;
  result: ResultInfo | null;
}

// ------------------------------------------------------------------ events

export type DeliveryType =
  | 'seam-up' | 'outswinger' | 'inswinger' | 'off-cutter' | 'leg-cutter' | 'slower-ball' | 'knuckle-ball' | 'yorker' | 'bouncer'
  | 'stock-ball' | 'big-turner' | 'straighter-one' | 'quicker-one' | 'flighted' | 'variation';
export type LengthName = 'full-toss' | 'yorker' | 'full' | 'good' | 'back-of-length' | 'short';
export type LineName = 'wide-outside-off' | 'outside-off' | 'off-stump' | 'middle' | 'leg-stump' | 'down-leg';
export type ShotName =
  | 'leave' | 'defence' | 'cover-drive' | 'off-drive' | 'straight-drive' | 'on-drive' | 'square-drive' | 'punch'
  | 'cut' | 'late-cut' | 'upper-cut' | 'pull' | 'hook' | 'flick' | 'glance' | 'sweep' | 'slog-sweep' | 'reverse-sweep'
  | 'lofted-drive' | 'slog' | 'inside-out' | 'scoop' | 'dab' | 'edge' | 'missed';
export type Contact = 'middled' | 'timed' | 'mistimed' | 'edged' | 'missed' | 'left' | 'padded';

/**
 * Everything a 3D ball tracker and a wagon wheel need.
 *
 * Pitch coordinates are in metres with the origin at the base of the striker's
 * middle stump: +y runs down the pitch towards the bowler (the bowler's stumps
 * are at y = 20.12), +x is the striker's OFF side, +z is up. Angles are in
 * degrees seen from the striker: 0 is straight back past the bowler, +90 is
 * square on the off side, -90 square on the leg side, +/-180 directly behind.
 * Both are batter-relative, so mirror x and the angle for a left-hander.
 */
export interface BallTracking {
  bowling: 'pace' | 'spin';
  delivery: DeliveryType;
  speedKph: number;
  length: LengthName;
  line: LineName;
  release: { x: number; y: number; z: number };
  /** Where the ball bounced; null for a full toss. */
  pitch: { x: number; y: number } | null;
  /** Sideways movement in the air in metres (+ towards off). */
  swing: number;
  /** Sideways movement off the pitch in degrees (+ towards off). */
  deviation: number;
  /** Where the ball crossed, or would have crossed, the plane of the stumps. */
  stumps: { x: number; z: number };
  hittingStumps: boolean;
  shot: ShotName;
  contact: Contact;
  /** Direction and length of the stroke for the wagon wheel. Distance 0 means the ball was not hit into the field. */
  angle: number;
  distance: number;
  aerial: boolean;
  /** Fielding position nearest to where the ball went, e.g. "deep mid-wicket". */
  region: string;
}

export interface WicketEvent {
  kind: DismissalKind;
  playerOutId: string;
  playerOut: string;
  /** Bowler credited with the wicket; null for a run out. */
  bowlerId: string | null;
  fielderId: string | null;
  /** Scorecard text: "c Jadeja b Bumrah", "run out (Kohli)". */
  text: string;
  /** The dismissed batter's final figures. */
  runs: number;
  balls: number;
}

export type EventTag =
  | 'FOUR' | 'SIX' | 'WICKET' | 'WIDE' | 'NO_BALL' | 'FREE_HIT' | 'DOT'
  | 'FIFTY' | 'HUNDRED' | 'TEAM_FIFTY' | 'TEAM_HUNDRED' | 'TEAM_150' | 'TEAM_200' | 'TEAM_250'
  | 'PARTNERSHIP_50' | 'PARTNERSHIP_100' | 'ON_A_HAT_TRICK' | 'HAT_TRICK' | 'MAIDEN' | 'DUCK' | 'GOLDEN_DUCK'
  | 'OVER_END' | 'POWERPLAY_END' | 'INNINGS_END' | 'MATCH_END' | 'SUPER_OVER' | 'LAST_OVER';

export interface BallEvent {
  /** Delivery serial within the match, from 0. */
  seq: number;
  /** 1 or 2 for the match innings, 3+ for Super Over innings. */
  innings: number;
  superOver: boolean;
  /** Over number from 0 and the legal-ball number within it from 1; a wide or no-ball carries the number of the ball it replaces. */
  over: number;
  ball: number;
  /** "12.3" = third ball of the 13th over. */
  label: string;
  battingTeamId: string;
  bowlerId: string;
  bowler: string;
  strikerId: string;
  striker: string;
  nonStrikerId: string;
  nonStriker: string;
  legal: boolean;
  freeHit: boolean;
  runs: { bat: number; extras: number; total: number };
  extra: { kind: ExtraKind; runs: number } | null;
  wicket: WicketEvent | null;
  /** The score after this ball. */
  score: { runs: number; wickets: number; balls: number; overs: string };
  /** Chasing side only: what is still needed after this ball. */
  chase: { target: number; need: number; ballsLeft: number; requiredRate: number } | null;
  intent: Intent;
  commentary: string;
  tags: EventTag[];
  tracking: BallTracking | null;
  overEnd: boolean;
  inningsEnd: boolean;
  matchEnd: boolean;
}

// ------------------------------------------------------------------ scorecards

export interface BatterCard {
  playerId: string;
  name: string;
  position: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  /** "c Jadeja b Bumrah", "not out". */
  howOut: string;
  dismissal: { kind: DismissalKind; bowlerId: string | null; fielderId: string | null } | null;
}

export interface BowlerCard {
  playerId: string;
  name: string;
  /** "3.4" */
  overs: string;
  balls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
  dots: number;
}

export interface InningsCard {
  no: number;
  superOver: boolean;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  balls: number;
  /** "19.4" */
  overs: string;
  runRate: number;
  target: number | null;
  allOut: boolean;
  extras: { total: number; wides: number; noBalls: number; byes: number; legByes: number };
  batters: BatterCard[];
  didNotBat: Array<{ playerId: string; name: string }>;
  bowlers: BowlerCard[];
  fallOfWickets: Array<{ wicket: number; runs: number; over: string; playerId: string; name: string }>;
  partnerships: Array<{
    wicket: number;
    runs: number;
    balls: number;
    unbroken: boolean;
    batters: [{ playerId: string; name: string; runs: number }, { playerId: string; name: string; runs: number }];
  }>;
  /** One entry per over for the Manhattan (runs, wickets) and the worm (cumulative). */
  overByOver: Array<{ over: number; runs: number; wickets: number; cumulative: number; bowlerId: string }>;
  powerplay: { runs: number; wickets: number };
}

export interface Scorecard {
  matchId: string;
  stage: Stage;
  venueId: string;
  venue: string;
  status: MatchStatus;
  home: { id: string; name: string; code: string };
  away: { id: string; name: string; code: string };
  toss: { winnerId: string; decision: TossDecision | null; text: string };
  innings: InningsCard[];
  result: ResultInfo | null;
}

// ------------------------------------------------------------------ XI rules

export type XIProblemCode = 'NOT_ELEVEN' | 'DUPLICATE' | 'NOT_IN_SQUAD' | 'TOO_MANY_OVERSEAS' | 'NO_KEEPER' | 'TOO_FEW_BOWLERS';

export interface XIProblem {
  code: XIProblemCode;
  message: string;
  /** What was found and what the rule demands, for UI copy such as "5 overseas (max 4)". */
  found: number;
  limit: number;
  playerIds?: string[];
}

// ------------------------------------------------------------------ venues

export interface Venue {
  id: string;
  name: string;
  city: string;
  /** Franchise id of the home side. */
  team: string;
  /** Real matches behind the profile (2022-2026). */
  matches: number;
  /** Real first-innings average here, for display. */
  firstInningsAvg: number;
  /** Season-adjusted scoring level relative to the league, shrunk towards 1 for small samples. */
  runFactor: number;
  boundaryRate: number;
  paceWicketShare: number;
  spinWicketShare: number;
  chaseSuccess: number;
  /** Engine inputs derived from the figures above. */
  pitch: number;
  spin: number;
  dew: number;
  fieldFirst: number;
  boundary: [number, number];
}
