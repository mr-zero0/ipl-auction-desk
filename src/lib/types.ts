export type Role = 'BAT' | 'BOWL' | 'AR' | 'WK';
export type BowlingType = 'PACE' | 'SPIN';

export interface PlayerStats {
  matches: number;
  runs: number;
  strikeRate: number;
  wickets: number;
  economy: number;
}

/** All money values are in lakhs of rupees (100 lakh = 1 crore). */
export interface Player {
  id: string;
  name: string;
  country: string;
  isOverseas: boolean;
  isCapped: boolean;
  role: Role;
  bowlingType?: BowlingType;
  basePrice: number;
  soldPrice?: number;
  soldTo?: string;
  stats: PlayerStats;
  /** Batting and bowling skill on a 0-100 scale; drive AI valuation and the match engine. */
  bat: number;
  bowl: number;
  set: string;
  /** Official-style IPL category lot code, e.g. M1, BA1, AL1, WK1, FA1, SP1, UBA1, UFA1, ACC1. */
  setCode?: string;
}

export interface Franchise {
  id: string;
  name: string;
  code: string;
  primaryColor: string;
  secondaryColor: string;
  purseRemaining: number;
  squad: Player[];
  overseasCount: number;
  archetype: string;
}

export interface BidEvent {
  id: string;
  playerId: string;
  franchiseId: string;
  amount: number;
  timestamp: number;
  isUser: boolean;
}

export interface InningsScore {
  runs: number;
  wickets: number;
  /** Cricket notation: 19.4 means 19 overs and 4 balls. */
  overs: number;
  balls: number;
}

export interface MatchResult {
  matchId: number;
  stage: 'LEAGUE' | 'Q1' | 'ELIM' | 'Q2' | 'FINAL';
  homeTeam: string;
  awayTeam: string;
  battedFirst: string;
  pitch: 'FLAT' | 'SPIN' | 'DEW';
  homeScore: InningsScore;
  awayScore: InningsScore;
  /** Franchise id, or 'TIE'. */
  winner: string;
  margin: string;
  playerOfTheMatch: string;
  topScorer: string;
  bestBowler: string;
}

export interface TableRow {
  team: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  nrr: number;
}

export interface PlayerSeason {
  playerId: string;
  name: string;
  team: string;
  role: Role;
  isOverseas: boolean;
  matches: number;
  runs: number;
  ballsFaced: number;
  wickets: number;
  runsConceded: number;
  ballsBowled: number;
  mvp: number;
}

export interface SeasonResult {
  league: MatchResult[];
  playoffs: MatchResult[];
  table: TableRow[];
  champion: string;
  runnerUp: string;
  orangeCap: PlayerSeason;
  purpleCap: PlayerSeason;
  mvp: PlayerSeason;
  bestXI: PlayerSeason[];
  playerStats: PlayerSeason[];
}
