// Batting and bowling ratings on the game's 0-99 scale, from real IPL performance.
//
// Method. Every legal ball a player faced or bowled is compared with what the whole league did
// in the same season and the same phase of the innings (powerplay, middle, death), so a death
// bowler is not punished for bowling the expensive overs and a 2026 strike rate is not flattered
// by a high-scoring year. Seasons are weighted by recency (2024-2026 heaviest). The result is
// shrunk toward a prior by sample size: the hand rating where the old list had the player (it
// knows international form that IPL data cannot see), otherwise a prior for the role.
//
// The constants that turn the relative measures into ratings were calibrated against the
// hand-rated list, so the scale and spread that the auction AI was tuned on are kept: over the
// players both know well (250 or more weighted balls), the blended ratings have the same mean
// and the same standard deviation as the hand ratings had. Pure functions; no clock, no randomness.

import { PHASES } from './aggregate.mjs';

/** How much a season counts. */
export function seasonWeight(year) {
  if (year >= 2026) return 1;
  return { 2025: 0.85, 2024: 0.7, 2023: 0.45, 2022: 0.3, 2021: 0.2, 2020: 0.14, 2019: 0.1 }[year] ?? 0.06;
}

/** Pseudo-balls of league-average cricket added to every sample, so three balls cannot make a ratio explode. */
const STABILISER_BALLS = 30;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/**
 * Recency-weighted batting record against the league, phase by phase.
 * @returns {{ balls: number, strikeRel: number, outRel: number }} balls = weighted legal balls faced;
 *   strikeRel = runs per ball over league runs per ball; outRel = dismissals per ball over the league's (lower is better).
 */
export function battingSample(player, league) {
  let balls = 0;
  let runs = 0;
  let expectedRuns = 0;
  let outs = 0;
  let expectedOuts = 0;
  let leagueRuns = 0;
  let leagueOuts = 0;
  let leagueBalls = 0;
  for (const [y, season] of Object.entries(player.seasons)) {
    const year = Number(y);
    const w = seasonWeight(year);
    const base = league[year];
    if (!base) continue;
    for (const phase of PHASES) {
      const mine = season.batPhase[phase];
      const all = base.bat[phase];
      if (!mine.balls || !all.balls) continue;
      balls += w * mine.balls;
      runs += w * mine.runs;
      outs += w * mine.outs;
      expectedRuns += (w * mine.balls * all.runs) / all.balls;
      expectedOuts += (w * mine.balls * all.outs) / all.balls;
      leagueRuns += w * all.runs;
      leagueOuts += w * all.outs;
      leagueBalls += w * all.balls;
    }
  }
  if (!leagueBalls) return { balls: 0, strikeRel: 1, outRel: 1 };
  const padRuns = (STABILISER_BALLS * leagueRuns) / leagueBalls;
  const padOuts = (STABILISER_BALLS * leagueOuts) / leagueBalls;
  return {
    balls,
    strikeRel: clamp((runs + padRuns) / (expectedRuns + padRuns), 0.5, 1.5),
    outRel: clamp((outs + padOuts) / (expectedOuts + padOuts), 0.45, 2.5),
  };
}

/**
 * Recency-weighted bowling record against the league, phase by phase.
 * @returns {{ balls: number, economyRel: number, wicketRel: number, share: number }} economyRel = runs conceded per
 *   ball over the league's (lower is better); wicketRel = wickets per ball over the league's; share = how much of a
 *   full four-over spell he bowls in a match he plays (weighted).
 */
export function bowlingSample(player, league) {
  let balls = 0;
  let conceded = 0;
  let expectedConceded = 0;
  let wickets = 0;
  let expectedWickets = 0;
  let leagueConceded = 0;
  let leagueWickets = 0;
  let leagueBalls = 0;
  let matches = 0;
  for (const [y, season] of Object.entries(player.seasons)) {
    const year = Number(y);
    const w = seasonWeight(year);
    const base = league[year];
    if (!base) continue;
    matches += w * season.matches;
    for (const phase of PHASES) {
      const mine = season.bowlPhase[phase];
      const all = base.bowl[phase];
      if (!mine.balls || !all.balls) continue;
      balls += w * mine.balls;
      conceded += w * mine.conceded;
      wickets += w * mine.wickets;
      expectedConceded += (w * mine.balls * all.conceded) / all.balls;
      expectedWickets += (w * mine.balls * all.wickets) / all.balls;
      leagueConceded += w * all.conceded;
      leagueWickets += w * all.wickets;
      leagueBalls += w * all.balls;
    }
  }
  if (!leagueBalls) return { balls: 0, economyRel: 1, wicketRel: 1, share: 0 };
  const padRuns = (STABILISER_BALLS * leagueConceded) / leagueBalls;
  const padWickets = (STABILISER_BALLS * leagueWickets) / leagueBalls;
  return {
    balls,
    economyRel: clamp((conceded + padRuns) / (expectedConceded + padRuns), 0.7, 1.45),
    wicketRel: clamp((wickets + padWickets) / (expectedWickets + padWickets), 0.3, 2.2),
    share: matches > 0 ? clamp(balls / (24 * matches), 0, 1) : 0,
  };
}

/**
 * Rating implied by the data alone: base + strike * ln(strikeRel) - out * ln(outRel) for batting,
 * base - economy * ln(economyRel) + wicket * ln(wicketRel) for bowling. A league-average player
 * (both ratios 1) comes out at the base. The ratio between the two terms follows a regression of
 * the hand ratings on the two measures (dismissals count a third as much as scoring rate; wickets
 * about a seventh as much as economy); base and scale were then solved so that mean and spread
 * match the hand list (77 batters and 63 bowlers with 250 or more weighted balls).
 */
export const FIT = {
  bat: { base: 76.7, strike: 83, out: 27.4 },
  bowl: { base: 76.8, economy: 105, wicket: 15.7 },
};

/** Effective balls at which the data and the prior count the same. */
export const PRIOR_BALLS = { bat: 220, bowl: 220 };

/** The hand rating never counts for less than this once a player has one. */
export const MIN_HAND_WEIGHT = 0.35;

/** Kept on the scale: a record-breaking season implies 99, not 106. */
export const battingIndex = (s) => clamp(FIT.bat.base + FIT.bat.strike * Math.log(s.strikeRel) - FIT.bat.out * Math.log(s.outRel), 1, 99);
export const bowlingIndex = (s) => clamp(FIT.bowl.base - FIT.bowl.economy * Math.log(s.economyRel) + FIT.bowl.wicket * Math.log(s.wicketRel), 1, 99);

/**
 * Blend what the data says with a prior.
 * @param {number} observed rating implied by the data alone
 * @param {number} balls effective (recency-weighted) balls behind it
 * @param {number} prior rating to fall back on
 * @param {{ priorBalls: number, minPriorWeight?: number }} options
 */
export function shrink(observed, balls, prior, { priorBalls, minPriorWeight = 0 }) {
  const priorWeight = Math.max(minPriorWeight, priorBalls / (balls + priorBalls));
  return priorWeight * prior + (1 - priorWeight) * observed;
}

export const toRating = (x) => Math.round(clamp(x, 1, 99));
