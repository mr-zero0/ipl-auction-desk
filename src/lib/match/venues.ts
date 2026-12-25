import { LEAGUE, benchmarks } from './rates';
import type { Venue } from './types';

/**
 * The ten home grounds, profiled from the real matches played there in
 * 2022-2026 (data/benchmarks.json). Samples are small (17-49 matches), so each
 * figure is shrunk towards the league average before the engine uses it: a
 * ground has to show a tendency over many games before it moves the simulation.
 */

/** Matches of evidence needed for a ground to count half-way between the league and its own record. */
const SHRINK_RUNS = 22;
const SHRINK_SPIN = 30;
const SHRINK_CHASE = 60;
const SHRINK_TOSS = 25;
/** League-wide second-innings help from dew; a ground's chase record moves it up or down. */
export const DEW_BASE = 0.03;

/**
 * Straight and square boundary lengths in metres. Approximate published
 * dimensions; they shape wagon-wheel distances, not results.
 */
const BOUNDARIES: Record<string, [number, number]> = {
  'ma-chidambaram-stadium': [74, 68],
  'wankhede-stadium': [70, 64],
  'm-chinnaswamy-stadium': [68, 60],
  'eden-gardens': [71, 66],
  'sawai-mansingh-stadium': [75, 70],
  'rajiv-gandhi-international-stadium': [72, 65],
  'narendra-modi-stadium': [75, 71],
  'ekana-cricket-stadium': [76, 70],
  'arun-jaitley-stadium': [68, 62],
  'maharaja-yadavindra-singh-stadium': [74, 68],
};

const shrink = (value: number, centre: number, n: number, k: number) => centre + (value - centre) * (n / (n + k));
const leagueSpinRatio = LEAGUE.spinEconomy / LEAGUE.paceEconomy;

export const VENUES: Venue[] = Object.entries(benchmarks.venues).map(([id, v]) => {
  const runFactor = shrink(v.runFactor, 1, v.firstInnings.n, SHRINK_RUNS);
  const spinRatio = v.paceEconomy > 0 ? v.spinEconomy / v.paceEconomy : leagueSpinRatio;
  const chase = shrink(v.chaseSuccess, LEAGUE.chaseSuccess, v.chases, SHRINK_CHASE);
  return {
    id,
    name: v.name,
    city: v.city,
    team: v.team,
    matches: v.matches,
    firstInningsAvg: v.firstInnings.mean,
    runFactor,
    boundaryRate: v.boundaryRate,
    paceWicketShare: v.paceWicketShare,
    spinWicketShare: v.spinWicketShare,
    chaseSuccess: v.chaseSuccess,
    pitch: Math.log(runFactor),
    spin: shrink(Math.log(leagueSpinRatio / spinRatio), 0, v.matches, SHRINK_SPIN),
    dew: Math.max(0, DEW_BASE + (chase - LEAGUE.chaseSuccess) * 0.5),
    fieldFirst: shrink(v.fieldFirstShare, LEAGUE.fieldFirstShare, v.matches, SHRINK_TOSS),
    boundary: BOUNDARIES[id] ?? [72, 66],
  };
});

export const VENUE_BY_ID: Record<string, Venue> = Object.fromEntries(VENUES.map((v) => [v.id, v]));
const VENUE_BY_TEAM: Record<string, Venue> = Object.fromEntries(VENUES.map((v) => [v.team, v]));

/** The ground a franchise calls home, or undefined for an unknown team id. */
export function homeVenue(teamId: string): Venue | undefined {
  return VENUE_BY_TEAM[teamId];
}

/** A venue for a side with no home ground: stable for a given seed. */
export function venueForSeed(seed: number): Venue {
  return VENUES[(seed >>> 0) % VENUES.length];
}

/** The final and Qualifier 2 are staged at the biggest ground, as in 2022, 2023 and 2025. */
export const FINAL_VENUE_ID = 'narendra-modi-stadium';
