/**
 * The single doorway to the match engine (src/lib/match). Everything the season
 * and the match centre use from it is re-exported here, so if the engine's module
 * layout changes only this file has to follow.
 */
export {
  LineupError, chooseBowler, createMatch, currentInnings, decideToss, dismissalText, eligibleBowlers, finishMatch, isInningsBreak,
  matchPoints, nextBall, playInnings, playOver, replay, setIntent,
} from '@/lib/match/engine';
export type { BowlerChoice } from '@/lib/match/engine';
export { leagueBaseline } from '@/lib/match/baseline';
export { canBowl } from '@/lib/match/model';
export { FINAL_VENUE_ID, VENUES, VENUE_BY_ID, homeVenue } from '@/lib/match/venues';
export { autoXI, battingOrder, validateXI } from '@/lib/match/xi';
export type {
  BallEvent, CoinSide, InningsState, Intent as EngineIntent, LeagueBaseline, MatchSetup, MatchState, Side, Stage, TeamInput, TossDecision,
  Venue, XIProblem,
} from '@/lib/match/types';
