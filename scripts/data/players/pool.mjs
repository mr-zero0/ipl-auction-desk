// Builds the auction pool: who enters, what each player does, how good he is and what he
// lists at. Pure functions over the linked people (identity.mjs) and the aggregates
// (aggregate.mjs); build-players.mjs does the reading and writing.

import { PHASES, sumSeasons } from './aggregate.mjs';
import { AUCTION_DATE, LATEST_SEASON, describePerson } from './metadata.mjs';
import { MIN_HAND_WEIGHT, PRIOR_BALLS, battingIndex, battingSample, bowlingIndex, bowlingSample, shrink, toRating } from './ratings.mjs';

/** Seasons behind the phase-wise profiles (src/data/profiles.json). */
export const PROFILE_SPAN = [2022, 2026];
/** Seasons behind "recent form". */
export const RECENT_SPAN = [2024, 2026];
/** Real IPL base-price slabs, in lakhs. Capped players list at 75 or more, uncapped at 30, 40 or 50. */
export const BASE_SLABS = [200, 150, 125, 100, 75, 50, 40, 30];
/** What ten legal squads need between them (src/lib/rules.ts: ROLE_MIN times ten franchises). */
export const POOL_MINIMUM = { lots: 251, WK: 20, BAT: 50, AR: 20, BOWL: 50, SPIN: 20, PACE: 20, domestic: 100 };

/** Same function as `slug` in src/lib/slug.ts and scripts/assets/lib.mjs: the join key for photographs and profiles. */
export const keyOf = (name) =>
  String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Same formula as `overall` in src/data/players.ts. */
export function overall(p) {
  if (p.role === 'BOWL') return p.bowl;
  if (p.role === 'AR') return Math.round(0.6 * Math.max(p.bat, p.bowl) + 0.4 * Math.min(p.bat, p.bowl) + 6);
  if (p.role === 'WK') return p.bat + 2;
  return p.bat;
}

/**
 * A December 2026 mega auction takes everyone who played in the last two seasons or sat in a
 * squad for them, and everyone the franchises signed for 2027, except those who have retired.
 */
export function entersAuction(person) {
  const playedLately = (person.cricsheet?.lastSeason ?? 0) >= LATEST_SEASON - 1;
  const inSquad = person.rows.some(
    (r) => (r.kind === 'squad' && r.year >= LATEST_SEASON - 1) || ((r.kind === 'retained' || r.kind === 'sold') && r.year >= LATEST_SEASON),
  );
  return (playedLately || inSquad) && !person.rows.some((r) => r.kind === 'retired');
}

/** What the scorecards since 2022 say a player is used for. */
function usage(c) {
  if (!c) return { matches: 0, ballsPerMatch: 0, runsPerMatch: 0, meanSlot: 0, stumpings: 0 };
  const s = sumSeasons(c, PROFILE_SPAN[0], PROFILE_SPAN[1]);
  const entries = s.positions.reduce((n, v) => n + v, 0);
  return {
    matches: s.matches,
    ballsPerMatch: s.matches ? s.bowl.balls / s.matches : 0,
    runsPerMatch: s.matches ? s.bat.runs / s.matches : 0,
    /** 1 = opener, 2 = No. 3 ... */
    meanSlot: entries ? s.positions.reduce((n, v, i) => n + v * (i + 1), 0) / entries : 0,
    stumpings: c.field.stumpings,
  };
}

/**
 * BAT, WK, AR or BOWL. The hand-rated list knows best; then the role a player was listed
 * under at his latest auction, his article, and what he has actually done in the IPL.
 * "All-rounder" on an auction list is often a batter who never bowls: the scorecards decide.
 */
export function resolveRole({ handRole, listedRole, infoboxRole, bowling, use }) {
  const enough = use.matches >= 8;
  const kept = use.stumpings >= 2 || infoboxRole === 'WK';
  let role = handRole || listedRole || infoboxRole;
  if (!role) {
    if (use.matches >= 3) role = use.ballsPerMatch >= 12 ? (use.runsPerMatch >= 10 ? 'AR' : 'BOWL') : kept ? 'WK' : 'BAT';
    else role = /fast|wrist|orthodox|leg break/.test(bowling.toLowerCase()) ? 'BOWL' : 'BAT';
  }
  if (!handRole && role === 'BAT' && kept) role = 'WK';
  if (enough) {
    if (role === 'AR' && use.ballsPerMatch < 4.5) role = !handRole && kept ? 'WK' : 'BAT';
    else if (role === 'AR' && use.ballsPerMatch >= 12 && use.runsPerMatch < 4) role = 'BOWL';
    else if (!handRole && role === 'BAT' && use.ballsPerMatch >= 13) role = 'AR';
    else if (!handRole && role === 'BOWL' && use.runsPerMatch >= 12 && use.meanSlot <= 6.5) role = 'AR';
  }
  return role;
}

/**
 * Ratings to fall back on when the IPL has seen little of a player: by role, capped status,
 * and what a franchise last paid for him (a real, if noisy, judgement of an unseen player).
 */
export function rolePrior({ role, capped, overseas, price }) {
  const tier = capped ? (overseas ? 68 : 67) : 60;
  const market = price > 30 ? Math.min(8, 2.4 * Math.log(price / 30)) : 0;
  const main = tier + market;
  if (role === 'BAT') return { bat: main, bowl: 12 };
  if (role === 'WK') return { bat: main - 2, bowl: 5 };
  if (role === 'BOWL') return { bat: 12, bowl: main };
  // An all-rounder's overall adds six to the blend of his two skills.
  return { bat: main - 6, bowl: main - 6 };
}

/** A part-timer bowls when it suits him; his figures count in proportion to how much of a full spell he bowls. */
const FULL_SHARE = 0.5;

/**
 * @param {any} c aggregated Cricsheet player, or null
 * @param {any} league season baselines from the aggregate store
 * @param {{ bat: number, bowl: number }} prior
 * @param {boolean} handRated true when the prior is the hand rating
 */
export function ratePlayer(c, league, prior, handRated) {
  if (!c) return { bat: toRating(prior.bat), bowl: toRating(prior.bowl), batBalls: 0, bowlBalls: 0 };
  const minPriorWeight = handRated ? MIN_HAND_WEIGHT : 0;
  const bat = battingSample(c, league);
  const bowl = bowlingSample(c, league);
  const bowlBalls = bowl.balls * Math.min(1, bowl.share / FULL_SHARE);
  return {
    bat: toRating(shrink(battingIndex(bat), bat.balls, prior.bat, { priorBalls: PRIOR_BALLS.bat, minPriorWeight })),
    bowl: toRating(shrink(bowlingIndex(bowl), bowlBalls, prior.bowl, { priorBalls: PRIOR_BALLS.bowl, minPriorWeight })),
    batBalls: Math.round(bat.balls),
    bowlBalls: Math.round(bowlBalls),
  };
}

const round2 = (x) => Math.round(x * 100) / 100;

/** Official career figures, as the scorecards add up. */
export function careerOf(c) {
  if (!c || !c.matches) return null;
  const seasons = Object.keys(c.seasons).map(Number);
  return {
    matches: c.matches,
    innings: c.bat.inns,
    notOuts: c.bat.inns - c.bat.outs,
    runs: c.bat.runs,
    ballsFaced: c.bat.balls,
    highest: c.bat.hs,
    highestNotOut: c.bat.hsNotOut,
    fifties: c.bat.fifties,
    hundreds: c.bat.hundreds,
    fours: c.bat.fours,
    sixes: c.bat.sixes,
    bowlingInnings: c.bowl.inns,
    ballsBowled: c.bowl.balls,
    runsConceded: c.bowl.runs,
    wickets: c.bowl.wkts,
    best: c.bowl.best && c.bowl.balls ? c.bowl.best : [0, 0],
    catches: c.field.catches,
    stumpings: c.field.stumpings,
    firstSeason: Math.min(...seasons),
    lastSeason: Math.max(...seasons),
    seasons: seasons.length,
  };
}

/** Form over the recent seasons, or null when he did not play in them. */
export function recentOf(c) {
  if (!c) return null;
  const s = sumSeasons(c, RECENT_SPAN[0], RECENT_SPAN[1]);
  if (!s.matches) return null;
  return {
    matches: s.matches,
    runs: s.bat.runs,
    ballsFaced: s.bat.balls,
    outs: s.bat.outs,
    wickets: s.bowl.wkts,
    ballsBowled: s.bowl.balls,
    runsConceded: s.bowl.runs,
  };
}

/** Phase-wise profile in the shape of src/lib/profile-types.ts, or null without a sample. */
export function profileOf(c) {
  if (!c) return null;
  const s = sumSeasons(c, PROFILE_SPAN[0], PROFILE_SPAN[1]);
  if (!s.matches) return null;
  const profile = { span: [s.first, s.last] };
  const faced = PHASES.reduce((n, ph) => n + s.batPhase[ph].balls + s.batPhase[ph].outs, 0);
  if (s.batInns > 0 && faced > 0) {
    const positions = s.positions.slice();
    while (positions.length && positions[positions.length - 1] === 0) positions.pop();
    profile.bat = {
      innings: s.batInns,
      phases: s.batPhase,
      ...(s.vsPace.balls ? { vsPace: s.vsPace } : {}),
      ...(s.vsSpin.balls ? { vsSpin: s.vsSpin } : {}),
      ...(positions.length ? { positions } : {}),
    };
  }
  const bowled = PHASES.reduce((n, ph) => n + s.bowlPhase[ph].balls + s.bowlPhase[ph].wides + s.bowlPhase[ph].noballs, 0);
  if (s.bowlInns > 0 && bowled > 0) {
    // `conceded` (the full charge, extras included) is for economy rates; the profile type does not carry it.
    const phases = {};
    for (const ph of PHASES) {
      const b = s.bowlPhase[ph];
      phases[ph] = { balls: b.balls, runs: b.runs, wickets: b.wickets, dots: b.dots, fours: b.fours, sixes: b.sixes, wides: b.wides, noballs: b.noballs };
    }
    profile.bowl = { innings: s.bowlInns, phases };
  }
  return profile.bat || profile.bowl ? profile : null;
}

/** Share of capped players listing at each slab at the 2025 mega auction; the rest list at 75. */
const CAPPED_SLAB_SHARE = [[200, 0.3], [150, 0.1], [125, 0.07], [100, 0.09]];
/** Uncapped players almost all list at 30. */
const UNCAPPED_SLAB_SHARE = [[50, 0.05], [40, 0.08]];

/**
 * Base prices: the slab a player really listed at where he was in the December 2026 auction,
 * otherwise by standing among the capped or the uncapped, in the proportions of a real mega auction.
 */
export function assignBasePrices(players) {
  const ranked = (list) => list.slice().sort((a, b) => overall(b) - overall(a) || (a.key < b.key ? -1 : 1));
  const fill = (list, shares, floor) => {
    let from = 0;
    for (const [slab, share] of shares) {
      const to = from + Math.round(share * list.length);
      for (const p of list.slice(from, to)) p.basePrice = slab;
      from = to;
    }
    for (const p of list.slice(from)) p.basePrice = floor;
  };
  fill(ranked(players.filter((p) => p.isCapped)), CAPPED_SLAB_SHARE, 75);
  fill(ranked(players.filter((p) => !p.isCapped)), UNCAPPED_SLAB_SHARE, 30);
  for (const p of players) {
    if (p.listedBase && BASE_SLABS.includes(p.listedBase)) p.basePrice = p.listedBase;
  }
}

/** Counts the pool the way the squad rules do. */
export function composition(players) {
  const c = { lots: players.length, WK: 0, BAT: 0, AR: 0, BOWL: 0, SPIN: 0, PACE: 0, domestic: 0, overseas: 0, capped: 0, uncapped: 0, real: 0, fictional: 0 };
  for (const p of players) {
    c[p.role] += 1;
    if (p.role === 'BOWL' && p.bowlingType) c[p.bowlingType] += 1;
    c[p.isOverseas ? 'overseas' : 'domestic'] += 1;
    c[p.isCapped ? 'capped' : 'uncapped'] += 1;
    c[p.real ? 'real' : 'fictional'] += 1;
  }
  return c;
}

/** Names of the minimums the pool misses; empty when ten legal squads are feasible. */
export function shortfalls(players) {
  const c = composition(players);
  return Object.entries(POOL_MINIMUM).filter(([k, min]) => c[k] < min).map(([k, min]) => `${k}: ${c[k]} of ${min}`);
}

/**
 * @param {object} input
 * @param {any[]} input.people linked people (identity.mjs)
 * @param {Map<any, any>} input.handRated person -> entry of the hand-rated list
 * @param {any} input.snapshot wiki-snapshot.json
 * @param {Map<string, any>} input.details2024 by ESPNcricinfo id
 * @param {any} input.league season baselines of the aggregate store
 * @returns {{ players: any[], profiles: Record<string, any>, links: Record<string, any> }}
 */
export function buildPool({ people, handRated, snapshot, details2024, league }) {
  const players = [];
  const profiles = {};
  const links = {};
  for (const person of people) {
    if (!entersAuction(person)) continue;
    const hand = handRated.get(person);
    const c = person.cricsheet;
    const meta = describePerson(person, { snapshot, legacy: hand, details: details2024.get(person.cricinfo) });
    const use = usage(c);
    let role = resolveRole({ handRole: hand?.role, listedRole: meta.listedRole, infoboxRole: meta.infoboxRole, bowling: meta.bowling, use });
    const firstRole = role;
    const prior = hand
      ? { bat: hand.bat, bowl: hand.bowl }
      : rolePrior({ role, capped: meta.capped, overseas: meta.overseas, price: Math.max(meta.auction?.price ?? 0, meta.salary) });
    const rating = ratePlayer(c, league, prior, Boolean(hand));
    // An all-rounder has to be worth an over and an innings; otherwise he is what he does well.
    if (role === 'AR' && rating.bowl < 38) role = 'BAT';
    else if (role === 'AR' && rating.bat < 32) role = 'BOWL';
    if (role === 'WK') rating.bowl = Math.min(rating.bowl, 5);

    let bowlingType = hand?.bowlingType || meta.bowlingType || meta.listedBowlingType || '';
    if (role === 'BOWL' && meta.listedBowlingType && !hand?.bowlingType && !meta.bowlingType) bowlingType = meta.listedBowlingType;
    if (role === 'BOWL' && !bowlingType) bowlingType = 'PACE';

    const key = keyOf(meta.name);
    const player = {
      key,
      name: meta.name,
      real: true,
      country: meta.country,
      isOverseas: meta.overseas,
      isCapped: meta.capped,
      role,
      bowlingType,
      basePrice: 0,
      listedBase: meta.auction?.year === LATEST_SEASON + 1 ? meta.auction.base : 0,
      bat: rating.bat,
      bowl: rating.bowl,
      cricsheetName: c?.name ?? '',
      cricsheetId: c?.id ?? '',
      born: meta.born,
      battingStyle: meta.batting,
      bowlingStyle: meta.bowling,
      lastTeam: meta.lastTeam,
      iplTeams: meta.teams,
      career: careerOf(c),
      recent: recentOf(c),
      /** Kept out of the app data: how the rating came about, for the report. */
      evidence: {
        handRated: Boolean(hand), hand: hand ? [hand.bat, hand.bowl] : null, handRole: hand?.role ?? '', listedRole: meta.listedRole, firstRole,
        listedBowlingType: meta.listedBowlingType, prior, batBalls: rating.batBalls, bowlBalls: rating.bowlBalls, wikipedia: meta.wikipedia,
        price: Math.max(meta.auction?.price ?? 0, meta.salary),
      },
    };
    players.push(player);
    const profile = profileOf(c);
    if (profile) profiles[key] = profile;
    links[key] = {
      name: meta.name,
      ...(c ? { cricsheetId: c.id, cricsheetName: c.name } : {}),
      ...(person.cricinfo ? { cricinfo: person.cricinfo } : {}),
      ...(meta.wikidata ? { wikidata: meta.wikidata } : {}),
      ...(meta.wikipedia ? { wikipedia: meta.wikipedia } : {}),
    };
  }
  players.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  assignBasePrices(players);
  return { players, profiles: sortKeys(profiles), links: sortKeys(links) };
}

const sortKeys = (record) => Object.fromEntries(Object.keys(record).sort().map((k) => [k, record[k]]));

export { AUCTION_DATE, round2 };
