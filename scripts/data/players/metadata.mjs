// Who a player is, off the field: display name, country, capped status, age, styles, role.
// Pure functions over the linked records of identity.mjs. Nothing here reads the clock:
// the auction date is a constant.

import { displayName, normName } from './identity.mjs';

/** The day of the simulated mega auction. Ages and the capped rule are worked out as of this day. */
export const AUCTION_DATE = '2026-12-24';

/** Seasons whose squads feed the pool. */
export const LATEST_SEASON = 2026;

export const COUNTRIES = {
  IND: 'India', AUS: 'Australia', ENG: 'England', SA: 'South Africa', NZ: 'New Zealand', WIN: 'West Indies',
  WI: 'West Indies', AFG: 'Afghanistan', SL: 'Sri Lanka', BAN: 'Bangladesh', ZIM: 'Zimbabwe', IRE: 'Ireland',
  SCO: 'Scotland', NED: 'Netherlands', NAM: 'Namibia', NEP: 'Nepal', USA: 'United States', UAE: 'United Arab Emirates',
  SIN: 'Singapore', OMA: 'Oman',
};

/** Wikidata gives a citizenship; cricket knows a board. */
const CITIZENSHIP = {
  'United Kingdom': 'England', 'Trinidad and Tobago': 'West Indies', Jamaica: 'West Indies', Barbados: 'West Indies',
  Guyana: 'West Indies', 'Saint Lucia': 'West Indies', Grenada: 'West Indies', 'Antigua and Barbuda': 'West Indies',
  'Saint Vincent and the Grenadines': 'West Indies', Dominica: 'West Indies', 'Saint Kitts and Nevis': 'West Indies',
  'Dominion of India': 'India',
};

/** Cricsheet team name -> franchise code. Renamed franchises keep one code; defunct ones have their own. */
export const TEAM_CODES = {
  'Chennai Super Kings': 'CSK', 'Delhi Capitals': 'DC', 'Delhi Daredevils': 'DC', 'Gujarat Titans': 'GT',
  'Kolkata Knight Riders': 'KKR', 'Lucknow Super Giants': 'LSG', 'Mumbai Indians': 'MI', 'Punjab Kings': 'PBKS',
  'Kings XI Punjab': 'PBKS', 'Rajasthan Royals': 'RR', 'Royal Challengers Bengaluru': 'RCB',
  'Royal Challengers Bangalore': 'RCB', 'Sunrisers Hyderabad': 'SRH', 'Deccan Chargers': 'DCH',
  'Kochi Tuskers Kerala': 'KTK', 'Pune Warriors': 'PWI', 'Rising Pune Supergiant': 'RPS',
  'Rising Pune Supergiants': 'RPS', 'Gujarat Lions': 'GL',
};

/** Whole years between two ISO dates. */
export function ageOn(born, asOf = AUCTION_DATE) {
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(born ?? '');
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOf);
  if (!b || !a) return undefined;
  const age = Number(a[1]) - Number(b[1]) - (a[2] + a[3] < b[2] + b[3] ? 1 : 0);
  return age >= 13 && age <= 60 ? age : undefined;
}

const tidy = (style) =>
  String(style ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[-–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Right hand Bat", "Left-handed" -> "Right-hand bat", "Left-hand bat". */
export function battingStyle(style) {
  const s = tidy(style);
  if (/left/.test(s)) return 'Left-hand bat';
  if (/right/.test(s)) return 'Right-hand bat';
  return '';
}

/**
 * One readable form for the many spellings of a bowling style:
 * "Right arm Fast medium" -> "Right-arm fast-medium", "Legbreak Googly" -> "Right-arm leg break",
 * "Left-arm orthodox" -> "Slow left-arm orthodox", "Left-arm unorthodox" -> "Left-arm wrist spin".
 * A player with two styles is described by the first.
 */
export function bowlingStyle(style) {
  const all = tidy(style);
  if (!all || /^(n\/?a|none|unknown)$/.test(all)) return '';
  const s = all.split(/[,;/]| and | or /)[0].trim() || all;
  const left = /left/.test(s) || (!/right/.test(s) && /left/.test(all));
  const arm = left ? 'Left-arm' : 'Right-arm';
  if (/unorthodox|chinaman|wrist/.test(s)) return left ? 'Left-arm wrist spin' : 'Right-arm leg break';
  if (/orthodox/.test(s)) return left || !/right/.test(s) ? 'Slow left-arm orthodox' : 'Right-arm off break';
  if (/leg ?break|leg ?spin|googly/.test(s)) return left ? 'Left-arm wrist spin' : 'Right-arm leg break';
  if (/off ?break|off ?spin/.test(s)) return left ? 'Slow left-arm orthodox' : 'Right-arm off break';
  if (/fast medium/.test(s)) return `${arm} fast-medium`;
  if (/medium fast/.test(s)) return `${arm} medium-fast`;
  if (/fast|pace|quick/.test(s)) return `${arm} fast`;
  if (/medium|seam/.test(s)) return `${arm} medium`;
  if (/slow|spin/.test(s)) return left ? 'Slow left-arm orthodox' : 'Right-arm off break';
  return '';
}

/** 'PACE' or 'SPIN' from a readable bowling style, '' when unknown. */
export function bowlingTypeOf(style) {
  const s = bowlingStyle(style);
  if (!s) return '';
  return /fast|medium/.test(s) ? 'PACE' : 'SPIN';
}

/** BAT, WK, AR or BOWL from an infobox role such as "Wicket-keeper-batter", '' when it says nothing. */
export function roleFromText(text) {
  const s = tidy(text);
  if (!s) return '';
  if (/wicket ?keep|keeper/.test(s)) return 'WK';
  if (/all ?round/.test(s)) return 'AR';
  if (/bowl|spinner|pacer|seamer/.test(s)) return 'BOWL';
  if (/bat|opener|order/.test(s)) return 'BAT';
  return '';
}

const byYearDesc = (a, b) => b.year - a.year;
const rowsOf = (person, ...kinds) => person.rows.filter((r) => kinds.includes(r.kind)).sort(byYearDesc);
const firstTruthy = (values) => values.find((v) => v) ?? '';

/**
 * Links the hand-rated list to the people found: exact name first, then a spelling one or two
 * letters away with the same country ("Varun Chakaravarthy" is Wikipedia's "Varun Chakravarthy").
 * @returns {{ byPerson: Map<any, any>, missing: any[] }}
 */
export function linkLegacy(legacy, people) {
  const index = new Map();
  for (const p of people) {
    for (const n of p.names) {
      const key = normName(n);
      const list = index.get(key) ?? [];
      if (!list.includes(p)) list.push(p);
      index.set(key, list);
    }
  }
  const active = (p) => (p.cricsheet?.lastSeason ?? 0) * 10 + p.rows.length;
  const byPerson = new Map();
  const missing = [];
  for (const entry of legacy) {
    const target = normName(entry.name);
    let hits = index.get(target) ?? [];
    if (hits.length === 0) {
      const near = [];
      for (const [key, list] of index) {
        if (Math.abs(key.length - target.length) <= 2 && key[0] === target[0] && editDistance(key, target) <= 2) near.push(...list);
      }
      hits = [...new Set(near)];
    }
    hits = hits.filter((p) => !byPerson.has(p)).sort((a, b) => active(b) - active(a));
    if (hits.length) byPerson.set(hits[0], entry);
    else missing.push(entry);
  }
  return { byPerson, missing };
}

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

/**
 * Indian players count as capped only with an international match in the five calendar years
 * before the auction (the IPL's uncapped rule since 2025); overseas players once capped stay capped.
 */
export function isCapped({ overseas, soldRows, squadRows, international, auctionYear }) {
  const atAuction = soldRows.find((r) => r.year === auctionYear + 1);
  if (atAuction) return Boolean(atAuction.capped);
  const lastYears = international.map((span) => span[1] ?? span[0]).filter(Boolean);
  const everCapped = lastYears.length > 0 || squadRows.some((r) => r.intl) || soldRows.some((r) => r.capped);
  if (overseas) return everCapped;
  if (lastYears.length) return Math.max(...lastYears) >= auctionYear - 4;
  if (soldRows.length) return Boolean(soldRows[0].capped);
  return squadRows.some((r) => r.intl);
}

/**
 * Everything known about a person apart from his cricket.
 * @param {any} person a record from linkPeople
 * @param {{ snapshot: any, legacy?: any, details?: any }} sources
 */
export function describePerson(person, { snapshot, legacy, details }) {
  const article = person.article ? snapshot.articles[person.article] : undefined;
  const wikidata = snapshot.wikidataOnly[person.cricinfo];
  const box = article?.infobox;
  const squads = rowsOf(person, 'squad');
  const sold = rowsOf(person, 'sold');
  const entries = rowsOf(person, 'squad', 'retained', 'sold');
  const c = person.cricsheet;

  const fullAlternative = [...person.names].find((n) => /\s/.test(n) && !/^[A-Z]{1,4}\s/.test(n));
  const name = firstTruthy([
    legacy?.name,
    person.article && displayName(person.article),
    squads[0]?.name && displayName(squads[0].name),
    entries[0]?.name && displayName(entries[0].name),
    person.rows.slice().sort(byYearDesc)[0]?.name,
    details?.longName,
    wikidata?.label,
    fullAlternative,
    c?.name,
  ]);

  const natCode = firstTruthy(entries.map((r) => r.nat));
  const citizenship = firstTruthy([box?.country, ...(article?.countries ?? []), ...(wikidata?.countries ?? [])]);
  const country = firstTruthy([COUNTRIES[natCode], CITIZENSHIP[citizenship] ?? citizenship, COUNTRIES[legacy?.country]]) || 'India';
  const countryKnown = Boolean(natCode || citizenship || legacy);
  const overseas = country !== 'India';

  const born = firstTruthy([...squads.map((r) => r.born), box?.born, article?.born, wikidata?.born, details?.born]);
  const batting = battingStyle(firstTruthy([...squads.map((r) => r.batting), box?.batting, details?.batting]));
  const bowling = firstTruthy([...squads.map((r) => bowlingStyle(r.bowling)), bowlingStyle(box?.bowling), bowlingStyle(details?.bowling)]);

  const international = [box?.test, box?.odi, box?.t20i].filter(Boolean);
  const capped = isCapped({ overseas, soldRows: sold, squadRows: squads, international, auctionYear: LATEST_SEASON });

  // Franchises: every side he has played for, oldest first, then squads he has only sat in.
  const teams = [];
  const addTeam = (code) => code && !teams.includes(code) && teams.push(code);
  if (c) for (const y of Object.keys(c.seasons).sort()) for (const t of c.seasons[y].teams) addTeam(TEAM_CODES[t] ?? t);
  for (const r of squads.slice().reverse()) addTeam(r.team);
  const latestSquad = squads.find((r) => r.year === LATEST_SEASON) ?? squads[0];
  const lastPlayed = c ? TEAM_CODES[c.lastTeam] ?? c.lastTeam : '';
  const lastTeam = latestSquad && (!c || latestSquad.year >= c.lastSeason) ? latestSquad.team : lastPlayed || latestSquad?.team || sold[0]?.prevTeam || '';

  // The role he is listed under: auction lists and released lists each have a say, and so does
  // his article; the latest list settles a tie (one page lists a fast bowler as a batter).
  const listedRows = rowsOf(person, 'sold', 'released').filter((r) => r.role);
  const infoboxRole = roleFromText(box?.role);
  const votes = new Map();
  for (const role of [...listedRows.map((r) => r.role), infoboxRole].filter(Boolean)) votes.set(role, (votes.get(role) ?? 0) + 1);
  const most = Math.max(0, ...votes.values());
  const leading = [...votes].filter(([, n]) => n === most).map(([role]) => role);
  const listedRole = leading.length === 1 ? leading[0] : listedRows.find((r) => leading.includes(r.role))?.role ?? leading[0] ?? '';
  return {
    name,
    country,
    countryKnown,
    overseas,
    capped,
    born,
    age: ageOn(born),
    batting,
    bowling,
    bowlingType: bowlingTypeOf(bowling),
    listedRole,
    listedBowlingType: rowsOf(person, 'sold', 'released').find((r) => r.bowlingType)?.bowlingType ?? '',
    infoboxRole,
    lastTeam,
    teams,
    /** Latest real auction entry: what he listed at and went for. */
    auction: sold[0] ? { year: sold[0].year, base: sold[0].base || 0, price: sold[0].price || 0, set: sold[0].set } : null,
    salary: firstTruthy(entries.map((r) => r.salary ?? r.price)) || 0,
    retired: person.rows.some((r) => r.kind === 'retired'),
    wikipedia: person.article || '',
    wikidata: article?.qid ?? wikidata?.qid ?? '',
  };
}
