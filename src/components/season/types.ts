/**
 * Plain view models for the season hub and the match centre.
 *
 * Every presentational component in this folder takes these shapes and nothing
 * else, so it can be exercised with mock data (src/app/lab/season) and the match
 * engine is touched in one place only: adapt.ts turns engine state into these.
 */
import type { WagonShot } from '@/components/stadium/types';
import type { BowlingType, Role } from '@/lib/types';

export type StageId = 'LEAGUE' | 'Q1' | 'ELIM' | 'Q2' | 'FINAL';

export const STAGE_LABEL: Record<StageId, string> = {
  LEAGUE: 'League',
  Q1: 'Qualifier 1',
  ELIM: 'Eliminator',
  Q2: 'Qualifier 2',
  FINAL: 'Final',
};

/** A score as the scorer keeps it: legal balls, not the decimal overs notation. */
export interface ScoreLine {
  runs: number;
  wickets: number;
  balls: number;
}

export interface PersonRef {
  id: string;
  name: string;
  /** Join key for photographs (Player.key); the slug of the name when absent. */
  key?: string;
  teamId: string;
}

export interface ResultView {
  /** Null when nobody won (a tie that stayed a tie). */
  winnerId: string | null;
  /** Full sentence, for example "Mumbai Indians won by 5 wickets". */
  text: string;
  firstBatId: string;
  scores: Record<string, ScoreLine>;
  superOver: boolean;
  playerOfMatch?: PersonRef & { line: string };
}

export interface FixtureView {
  id: string;
  /** 1 to 74 in playing order. */
  number: number;
  stage: StageId;
  /** Null until the playoff place is decided; the hint then says who it will be. */
  homeId: string | null;
  awayId: string | null;
  homeHint?: string;
  awayHint?: string;
  venueName: string;
  venueSlug: string;
  city: string;
  status: 'upcoming' | 'live' | 'done';
  involvesUser: boolean;
  result?: ResultView;
}

export type FormMark = 'W' | 'L' | 'T';

export interface StandingRow {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  points: number;
  nrr: number;
  /** Oldest first; the table shows the last five. */
  form: FormMark[];
}

export interface BatRow {
  id: string;
  name: string;
  key?: string;
  /** "c Kohli b Bumrah", "not out", "run out (Jadeja)". */
  how: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  /** Still batting in a live innings. */
  atCrease?: boolean;
  onStrike?: boolean;
}

export interface BowlRow {
  id: string;
  name: string;
  key?: string;
  balls: number;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

export interface FallOfWicket {
  wicket: number;
  score: number;
  /** Legal balls bowled when it fell. */
  balls: number;
  name: string;
}

export interface OverSummary {
  /** 1-based over number. */
  over: number;
  runs: number;
  wickets: number;
  /** Score at the end of the over. */
  total: number;
}

export interface ExtrasView {
  byes: number;
  legByes: number;
  wides: number;
  noBalls: number;
  penalties: number;
}

export interface InningsView {
  id: string;
  /** "1st innings", "2nd innings", "Super Over". */
  label: string;
  battingId: string;
  bowlingId: string;
  score: ScoreLine;
  target?: number;
  extras: ExtrasView;
  batting: BatRow[];
  yetToBat: string[];
  bowling: BowlRow[];
  fallOfWickets: FallOfWicket[];
  overs: OverSummary[];
  /** Empty when the ball-by-ball log was not kept. */
  wagon: WagonShot[];
}

export interface ScorecardView {
  fixture: FixtureView;
  toss?: string;
  innings: InningsView[];
}

export type BallKind = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';

export interface BallChip {
  id: string;
  /** What the scorer writes: "0", "1", "4", "6", "W", "1wd", "nb", "2lb". */
  label: string;
  kind: BallKind;
  /** Spoken description, for example "four runs". */
  title: string;
}

export interface BatterNow {
  id: string;
  name: string;
  key?: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  onStrike: boolean;
}

export interface BowlerNow {
  id: string;
  name: string;
  key?: string;
  balls: number;
  runs: number;
  wickets: number;
  maidens: number;
}

export interface LiveView {
  inningsLabel: string;
  battingId: string;
  bowlingId: string;
  score: ScoreLine;
  /** Legal balls the innings can last: 120, or 6 in a Super Over. */
  maxBalls: number;
  target?: number;
  partnership: { runs: number; balls: number };
  batters: BatterNow[];
  bowler: BowlerNow | null;
  thisOver: BallChip[];
  lastSix: BallChip[];
  freeHit: boolean;
}

export interface CommentaryLine {
  id: string;
  /** "12.3" */
  over: string;
  text: string;
  kind: BallKind;
  /** Short shout shown as a badge: "FOUR", "SIX", "OUT". */
  headline?: string;
}

export interface SquadPlayerView {
  id: string;
  name: string;
  key?: string;
  role: Role;
  bowlingType?: BowlingType;
  isOverseas: boolean;
  bat: number;
  bowl: number;
  /** Season line so far, for example "212 runs · 3 wkts". */
  note?: string;
}

export interface BowlerOption {
  id: string;
  name: string;
  key?: string;
  bowlingType?: BowlingType;
  /** Figures so far in this innings. */
  balls: number;
  runs: number;
  wickets: number;
  /** Why he cannot bowl this over, when he cannot. */
  blocked?: string;
  /** The engine's own choice for this over. */
  suggested?: boolean;
}

export interface LeaderRow extends PersonRef {
  value: number;
  /** "SR 151.2 · 9 inns" */
  detail: string;
}

export interface AwardView {
  title: string;
  tone: 'orange' | 'purple' | 'gold';
  player: PersonRef;
  line: string;
}

export interface BestXIRow extends PersonRef {
  role: Role;
  line: string;
}

export interface VenueFacts {
  name: string;
  slug: string;
  city: string;
  /** Short facts in reading order, for example { label: 'Average first innings', value: '178' }. */
  facts: Array<{ label: string; value: string }>;
  /** One sentence on how the pitch plays. */
  pitch: string;
}

export interface HeadToHead {
  /** Meetings so far this season. */
  played: number;
  homeWins: number;
  awayWins: number;
  last?: string;
}

export type Intent = string;

export interface IntentOption {
  id: Intent;
  label: string;
  hint: string;
}

export type PlaySpeed = 1 | 2 | 4 | 'max';
export const PLAY_SPEEDS: PlaySpeed[] = [1, 2, 4, 'max'];
