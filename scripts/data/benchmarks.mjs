// Real-world T20 benchmarks for the match engine, computed from ball-by-ball records.
//
//   node --use-system-ca scripts/data/benchmarks.mjs [--from 2022] [--to 2026]
//
// Reads  .assets-cache/ipl-data/json/*.json   (Cricsheet format, one file per IPL match)
//        .assets-cache/ipl-data/2024_players_details.csv   (bowling styles, used only to tell pace from spin)
// Writes src/lib/match/data/benchmarks.json
//
// The engine (src/lib/match) takes its base rates from that file and its calibration
// tests compare a simulated batch against the same figures, so re-running this script
// on newer data re-bases the simulator with no code change.
//
// No network access. The raw files are data: they are parsed, never executed.
//
// Definitions
//   phase            pp = overs 1-6, mid = overs 7-15, death = overs 16-20
//   legal ball       a delivery that is neither a wide nor a no-ball
//   bat[k]           P(batter scores k | legal ball); bat[0] is "dot off the bat"
//   wicket           bowler-credited dismissals per legal ball (bowled, caught, caught and bowled,
//                    lbw, stumped, hit wicket); run outs are reported separately
//   wide / noBall    per delivery (legal or not), because that is the decision the engine takes first
//   bye / legBye     per legal ball
//   full innings     ended by ten wickets or the 120th legal ball; rain-shortened innings are
//                    left out of the innings-level figures but their balls still count per phase

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const JSON_DIR = path.join(ROOT, '.assets-cache', 'ipl-data', 'json');
const STYLES_CSV = path.join(ROOT, '.assets-cache', 'ipl-data', '2024_players_details.csv');
const OUT = path.join(ROOT, 'src', 'lib', 'match', 'data', 'benchmarks.json');

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};
const FROM = argValue('from', 2022);
const TO = argValue('to', 2026);

const PHASES = ['pp', 'mid', 'death'];
const phaseOf = (over) => (over < 6 ? 'pp' : over < 15 ? 'mid' : 'death');
const BOWLER_KINDS = new Set(['bowled', 'caught', 'caught and bowled', 'lbw', 'stumped', 'hit wicket']);
const PACE_STYLES = new Set(['rf', 'rfm', 'rmf', 'rm', 'lf', 'lfm', 'lmf', 'lm']);
const SPIN_STYLES = new Set(['ob', 'lb', 'lbg', 'sla', 'lws']);

/**
 * The ten home grounds. `id` is slug(name) so it can double as the photo key.
 * `match` folds the spelling variants Cricsheet has used over the years.
 */
const HOME_VENUES = [
  { id: 'ma-chidambaram-stadium', team: 'csk', name: 'MA Chidambaram Stadium', city: 'Chennai', match: /chidambaram|chepauk/i },
  { id: 'wankhede-stadium', team: 'mi', name: 'Wankhede Stadium', city: 'Mumbai', match: /wankhede/i },
  { id: 'm-chinnaswamy-stadium', team: 'rcb', name: 'M Chinnaswamy Stadium', city: 'Bengaluru', match: /chinnaswamy/i },
  { id: 'eden-gardens', team: 'kkr', name: 'Eden Gardens', city: 'Kolkata', match: /eden gardens/i },
  { id: 'sawai-mansingh-stadium', team: 'rr', name: 'Sawai Mansingh Stadium', city: 'Jaipur', match: /sawai mansingh/i },
  { id: 'rajiv-gandhi-international-stadium', team: 'srh', name: 'Rajiv Gandhi International Stadium', city: 'Hyderabad', match: /rajiv gandhi international stadium/i },
  { id: 'narendra-modi-stadium', team: 'gt', name: 'Narendra Modi Stadium', city: 'Ahmedabad', match: /narendra modi|motera/i },
  { id: 'ekana-cricket-stadium', team: 'lsg', name: 'Ekana Cricket Stadium', city: 'Lucknow', match: /ekana/i },
  { id: 'arun-jaitley-stadium', team: 'dc', name: 'Arun Jaitley Stadium', city: 'Delhi', match: /arun jaitley|feroz shah kotla/i },
  { id: 'maharaja-yadavindra-singh-stadium', team: 'pbks', name: 'Maharaja Yadavindra Singh Stadium', city: 'New Chandigarh', match: /yadavindra|mullanpur/i },
];

/**
 * Bowlers of the 2022-2026 seasons who are missing from the styles file (it only
 * lists the 2024 squads). Hand-classified; anyone not listed stays "unknown" and
 * is left out of the pace-versus-spin figures (coverage is reported in the output).
 */
const EXTRA_PACE = [
  'JR Hazlewood', 'JC Archer', 'JO Holder', 'Vijaykumar Vyshak', 'E Malinga', 'Prince Yadav', 'Akash Madhwal',
  'Nithish Kumar Reddy', 'RP Meredith', 'DR Sams', 'XC Bartlett', 'TG Southee', 'J Little', 'DJ Bravo', 'CJ Jordan',
  'J Overton', 'Ashwani Kumar', 'OC McCoy', 'C Bosch', 'D Pretorius', 'Gurjapneet Singh', 'WD Parnell', 'JA Duffy',
  'KA Jamieson', 'Ashok Sharma', 'TS Mills', 'Arjun Tendulkar', 'Basil Thampi', 'OF Smith', 'KM Asif', 'KA Pollard',
  'Auqib Nabi', 'Navdeep Saini', 'AJ Tye', "W O'Rourke", 'K Khejroliya', 'PJ Sangwan', 'B Muzarabani', 'MD Shanaka',
  'SSB Magala', 'AF Milne', 'VR Aaron', 'RA Bawa', 'DA Payne', 'PVSN Raju', 'D Jansen', 'SA Abbott', 'BJ Dwarshuis',
  'S Kaul', 'Gurnoor Brar', 'NM Coulter-Nile', 'JDS Neesham', 'D Wiese', 'KL Nagarkoti', 'Arshad Khan (2)', 'BA Stokes',
  'Gulbadin Naib', 'PWA Mulder', 'Karim Janat', 'Suryansh Shedge', 'Aman Hakim Khan',
];
const EXTRA_SPIN = [
  'PWH de Silva', 'DS Rathi', 'V Nigam', 'HR Shokeen', 'Zeeshan Ansari', 'M Ashwin', 'Harsh Dubey', 'AJ Hosein',
  'Mayank Dagar', 'J Suchith', 'V Puthur', 'MG Bracewell', 'MW Short', 'AU Rashid', 'PHKD Mendis', 'GF Linde',
  'FA Allen', 'Tilak Varma', 'Vivrant Sharma', 'R Sanjay Yadav', 'JE Root', 'Musheer Khan', 'Raghu Sharma',
  'Mohit Rathee', 'Atharva Taide',
];

// ---------------------------------------------------------------- helpers

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

function loadBowlerTypes() {
  const types = new Map();
  if (fs.existsSync(STYLES_CSV)) {
    const lines = fs.readFileSync(STYLES_CSV, 'utf8').split(/\r?\n/).filter(Boolean);
    const header = parseCsvLine(lines[0]);
    const nameAt = header.indexOf('Name');
    const styleAt = header.indexOf('bowlingStyles');
    for (const line of lines.slice(1)) {
      const cells = parseCsvLine(line);
      const style = String(cells[styleAt] || '').toLowerCase();
      if (PACE_STYLES.has(style)) types.set(cells[nameAt], 'pace');
      else if (SPIN_STYLES.has(style)) types.set(cells[nameAt], 'spin');
    }
  }
  for (const name of EXTRA_PACE) if (!types.has(name)) types.set(name, 'pace');
  for (const name of EXTRA_SPIN) if (!types.has(name)) types.set(name, 'spin');
  return types;
}

const round = (x, digits = 4) => (Number.isFinite(x) ? Number(x.toFixed(digits)) : 0);
const ratio = (a, b, digits = 4) => (b > 0 ? round(a / b, digits) : 0);
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sd = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};
function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function describe(xs, digits = 2) {
  const sorted = xs.slice().sort((a, b) => a - b);
  return {
    n: xs.length,
    mean: round(mean(xs), digits),
    sd: round(sd(xs), digits),
    min: sorted[0] ?? 0,
    p10: round(quantile(sorted, 0.1), digits),
    p25: round(quantile(sorted, 0.25), digits),
    median: round(quantile(sorted, 0.5), digits),
    p75: round(quantile(sorted, 0.75), digits),
    p90: round(quantile(sorted, 0.9), digits),
    max: sorted[sorted.length - 1] ?? 0,
  };
}
const share = (xs, test) => ratio(xs.filter(test).length, xs.length);
function shares(counts, digits = 4) {
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  const out = {};
  for (const [k, n] of Object.entries(counts)) out[k] = ratio(n, total, digits);
  return out;
}
function correlation(xs, ys) {
  if (xs.length < 3) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}
const bump = (obj, key, by = 1) => {
  obj[key] = (obj[key] || 0) + by;
};

// ---------------------------------------------------------------- accumulators

function newBallBucket() {
  return {
    deliveries: 0, legal: 0, runs: 0, batRuns: 0,
    bat: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 6: 0 },
    cleanDots: 0, wickets: 0, runOuts: 0, otherOuts: 0,
    wides: 0, wideRuns: {}, noBalls: 0, noBallBat: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 6: 0 },
    byes: 0, byeRuns: {}, legByes: 0, legByeRuns: {},
    kinds: {}, wicketsOnWides: 0, runOutRuns: {},
  };
}

/** Batter runs folded into the engine's outcome set; an all-run four or five counts as a three. */
function batKey(runs, nonBoundary) {
  if (runs === 4) return nonBoundary ? 3 : 4;
  if (runs === 6) return nonBoundary ? 3 : 6;
  if (runs === 5) return 3;
  return runs > 6 ? 6 : runs;
}

function addDelivery(bucket, d) {
  const extras = d.extras || {};
  const isWide = extras.wides !== undefined;
  const isNoBall = extras.noballs !== undefined;
  const legal = !isWide && !isNoBall;
  bucket.deliveries += 1;
  bucket.runs += d.runs.total;
  bucket.batRuns += d.runs.batter;
  const key = batKey(d.runs.batter, d.runs.non_boundary);
  if (isWide) {
    bucket.wides += 1;
    bump(bucket.wideRuns, extras.wides);
  } else if (isNoBall) {
    bucket.noBalls += 1;
    bucket.noBallBat[key] += 1;
  } else {
    bucket.legal += 1;
    bucket.bat[key] += 1;
    if (extras.byes !== undefined) {
      bucket.byes += 1;
      bump(bucket.byeRuns, extras.byes);
    }
    if (extras.legbyes !== undefined) {
      bucket.legByes += 1;
      bump(bucket.legByeRuns, extras.legbyes);
    }
  }
  let wicketHere = false;
  for (const w of d.wickets || []) {
    if (w.kind === 'retired hurt') continue;
    wicketHere = true;
    bump(bucket.kinds, w.kind);
    if (BOWLER_KINDS.has(w.kind)) {
      bucket.wickets += 1;
      if (isWide) bucket.wicketsOnWides += 1;
    } else if (w.kind === 'run out') {
      bucket.runOuts += 1;
      bump(bucket.runOutRuns, d.runs.batter + (extras.byes || 0) + (extras.legbyes || 0));
    } else bucket.otherOuts += 1;
  }
  if (legal && d.runs.total === 0 && !wicketHere) bucket.cleanDots += 1;
}

function finishBallBucket(b) {
  const out = {
    deliveries: b.deliveries,
    legalBalls: b.legal,
    runRate: ratio(b.runs * 6, b.legal, 3),
    batRunsPerBall: ratio(b.batRuns, b.legal),
    bat: {},
    dotBall: ratio(b.cleanDots, b.legal),
    boundary: ratio(b.bat[4] + b.bat[6], b.legal),
    wicket: ratio(b.wickets - b.wicketsOnWides, b.legal, 5),
    runOut: ratio(b.runOuts, b.legal, 5),
    wide: ratio(b.wides, b.deliveries, 5),
    noBall: ratio(b.noBalls, b.deliveries, 5),
    bye: ratio(b.byes, b.legal, 5),
    legBye: ratio(b.legByes, b.legal, 5),
    wicketOnWide: ratio(b.wicketsOnWides, b.wides, 5),
    wideRuns: shares(b.wideRuns),
    byeRuns: shares(b.byeRuns),
    legByeRuns: shares(b.legByeRuns),
    noBallBat: shares(b.noBallBat),
    runOutRuns: shares(b.runOutRuns),
    dismissals: shares(b.kinds),
  };
  for (const k of [0, 1, 2, 3, 4, 6]) out.bat[k] = ratio(b.bat[k], b.legal, 5);
  return out;
}

// ---------------------------------------------------------------- read

if (!fs.existsSync(JSON_DIR)) {
  console.error(`Missing ${path.relative(ROOT, JSON_DIR)}. Put the Cricsheet IPL JSON files there first.`);
  process.exit(1);
}

const bowlerTypes = loadBowlerTypes();
const files = fs.readdirSync(JSON_DIR).filter((f) => f.endsWith('.json')).sort();

const byInnPhase = { 1: {}, 2: {}, all: {} };
for (const k of Object.keys(byInnPhase)) for (const p of PHASES) byInnPhase[k][p] = newBallBucket();
const overall = newBallBucket();
const byType = { pace: {}, spin: {} };
for (const t of Object.keys(byType)) for (const p of [...PHASES, 'all']) byType[t][p] = newBallBucket();
const typeBalls = { pace: 0, spin: 0, unknown: 0 };
const typeByOver = Array.from({ length: 20 }, () => ({ pace: { balls: 0, runs: 0 }, spin: { balls: 0, runs: 0 } }));
const byPosition = Array.from({ length: 11 }, () => ({
  balls: 0, runs: 0, outs: 0, innings: 0, fours: 0, sixes: 0, phase: { pp: 0, mid: 0, death: 0 },
}));
const byOver = Array.from({ length: 20 }, () => ({ 1: { balls: 0, runs: 0, wickets: 0 }, 2: { balls: 0, runs: 0, wickets: 0 } }));
const wicketsDownAtOver = Array.from({ length: 20 }, () => ({ sum: 0, n: 0 }));
const scoreAtOver = Array.from({ length: 20 }, () => ({ sum: 0, n: 0 }));

const first = [];
const second = [];
const matchPairs = [];
const topScores = [];
const individual = { innings: 0, fifties: 0, hundreds: 0, ducks: 0, thirtyPlus: 0 };
const spells = [];
const spellWickets = {};
const bowlersUsed = [];
const maidens = [];
const openingStands = [];
const toss = { n: 0, field: 0, tossWinnerWon: 0, decided: 0 };
const outcomes = { completed: 0, battingFirstWon: 0, chasingWon: 0, ties: 0, noResult: 0, dls: 0 };
const marginsRuns = [];
const marginsWickets = {};
const ballsLeftWhenChased = [];
const chaseByTarget = {};
const seasons = {};
const venueAcc = new Map(HOME_VENUES.map((v) => [v.id, {
  matches: 0, first: [], firstRel: [], chases: 0, chaseWins: 0, fieldFirst: 0, tosses: 0,
  balls: newBallBucket(), pace: newBallBucket(), spin: newBallBucket(),
}]));
const otherVenues = {};

const targetBand = (target) => (target <= 150 ? '<=150' : target <= 170 ? '151-170' : target <= 190 ? '171-190' : target <= 210 ? '191-210' : '211+');

let used = 0;
const seasonFirst = {};
const perMatch = [];

for (const file of files) {
  const match = JSON.parse(fs.readFileSync(path.join(JSON_DIR, file), 'utf8'));
  const info = match.info;
  const year = Number(String(info.dates?.[0] || info.season).slice(0, 4));
  if (year < FROM || year > TO) continue;
  used += 1;

  const outcome = info.outcome || {};
  const dls = outcome.method !== undefined;
  const noResult = outcome.result === 'no result';
  const tie = outcome.result === 'tie';
  const venue = HOME_VENUES.find((v) => v.match.test(info.venue || ''));
  const vAcc = venue ? venueAcc.get(venue.id) : null;
  if (!venue) bump(otherVenues, info.venue || 'unknown');

  const season = (seasons[year] ??= { matches: 0, first: [], balls: newBallBucket() });
  season.matches += 1;
  if (vAcc) vAcc.matches += 1;

  if (info.toss?.decision) {
    toss.n += 1;
    if (info.toss.decision === 'field') toss.field += 1;
    if (vAcc) {
      vAcc.tosses += 1;
      if (info.toss.decision === 'field') vAcc.fieldFirst += 1;
    }
    if (outcome.winner) {
      toss.decided += 1;
      if (outcome.winner === info.toss.winner) toss.tossWinnerWon += 1;
    }
  }

  const summary = [];
  const regular = (match.innings || []).filter((inn) => !inn.super_over);
  regular.forEach((inn, index) => {
    const no = index + 1;
    if (no > 2) return;
    let runs = 0;
    let wickets = 0;
    let legal = 0;
    let extras = 0;
    const extrasBy = { wides: 0, noballs: 0, byes: 0, legbyes: 0, penalty: 0 };
    const phaseRuns = { pp: 0, mid: 0, death: 0 };
    const phaseWickets = { pp: 0, mid: 0, death: 0 };
    const order = [];
    const batters = new Map();
    const bowlers = new Map();
    let firstWicketRuns = null;
    const batterOf = (name) => {
      let b = batters.get(name);
      if (!b) {
        b = { runs: 0, balls: 0, out: false, pos: order.length };
        order.push(name);
        batters.set(name, b);
      }
      return b;
    };
    for (const over of inn.overs || []) {
      const phase = phaseOf(over.over);
      let overRuns = 0;
      let overLegal = 0;
      let overBowlerRuns = 0;
      let overWickets = 0;
      const overBowlers = new Set();
      if (over.over < 20) {
        wicketsDownAtOver[over.over].sum += wickets;
        wicketsDownAtOver[over.over].n += 1;
        if (no === 1) {
          scoreAtOver[over.over].sum += runs;
          scoreAtOver[over.over].n += 1;
        }
      }
      for (const d of over.deliveries) {
        const ex = d.extras || {};
        const isWide = ex.wides !== undefined;
        const isNoBall = ex.noballs !== undefined;
        const isLegal = !isWide && !isNoBall;
        const striker = batterOf(d.batter);
        batterOf(d.non_striker);

        addDelivery(byInnPhase[no][phase], d);
        addDelivery(byInnPhase.all[phase], d);
        addDelivery(overall, d);
        addDelivery(season.balls, d);
        if (vAcc) addDelivery(vAcc.balls, d);
        const type = bowlerTypes.get(d.bowler);
        if (type) {
          addDelivery(byType[type][phase], d);
          addDelivery(byType[type].all, d);
          if (vAcc) addDelivery(vAcc[type], d);
          typeBalls[type] += 1;
          if (over.over < 20) {
            const cell = typeByOver[over.over][type];
            cell.runs += d.runs.total;
            if (isLegal) cell.balls += 1;
          }
        } else typeBalls.unknown += 1;

        runs += d.runs.total;
        overRuns += d.runs.total;
        phaseRuns[phase] += d.runs.total;
        extras += d.runs.extras;
        for (const k of Object.keys(extrasBy)) if (ex[k] !== undefined) extrasBy[k] += ex[k];
        if (!isWide) {
          striker.runs += d.runs.batter;
          striker.balls += 1;
          const pos = byPosition[Math.min(striker.pos, 10)];
          pos.balls += 1;
          pos.phase[phase] += 1;
          pos.runs += d.runs.batter;
          if (d.runs.batter === 4 && !d.runs.non_boundary) pos.fours += 1;
          if (d.runs.batter === 6 && !d.runs.non_boundary) pos.sixes += 1;
        }
        if (isLegal) {
          legal += 1;
          overLegal += 1;
        }
        const bowler = bowlers.get(d.bowler) || { balls: 0, runs: 0, wickets: 0, maidens: 0 };
        bowlers.set(d.bowler, bowler);
        overBowlers.add(d.bowler);
        const conceded = d.runs.batter + (ex.wides || 0) + (ex.noballs || 0);
        bowler.runs += conceded;
        overBowlerRuns += conceded;
        if (isLegal) bowler.balls += 1;
        for (const w of d.wickets || []) {
          if (w.kind === 'retired hurt') continue;
          wickets += 1;
          overWickets += 1;
          phaseWickets[phase] += 1;
          if (firstWicketRuns === null) firstWicketRuns = runs;
          const outBatter = batterOf(w.player_out);
          outBatter.out = true;
          byPosition[Math.min(outBatter.pos, 10)].outs += 1;
          if (BOWLER_KINDS.has(w.kind)) bowler.wickets += 1;
        }
      }
      if (over.over < 20) {
        const o = byOver[over.over][no];
        o.balls += overLegal;
        o.runs += overRuns;
        o.wickets += overWickets;
      }
      if (overLegal === 6 && overBowlerRuns === 0 && overBowlers.size === 1) {
        bowlers.get([...overBowlers][0]).maidens += 1;
      }
    }
    const complete = wickets >= 10 || legal >= 120;
    const chased = no === 2 && summary[0] && runs > summary[0].runs;
    for (const b of batters.values()) byPosition[Math.min(b.pos, 10)].innings += 1;
    summary.push({ no, runs, wickets, legal, extras, extrasBy, phaseRuns, phaseWickets, complete, chased, batters, bowlers, firstWicketRuns });
  });

  if (noResult) outcomes.noResult += 1;
  if (dls) outcomes.dls += 1;
  const [a, b] = summary;
  const clean = !dls && !noResult && a && b && a.complete && (b.complete || b.chased);

  if (a && a.complete && !dls) {
    first.push(a);
    season.first.push(a.runs);
    (seasonFirst[year] ??= []).push(a.runs);
    perMatch.push({ year, venueId: venue?.id ?? null, runs: a.runs });
    if (vAcc) vAcc.first.push(a.runs);
  }
  if (clean) {
    second.push(b);
    outcomes.completed += 1;
    matchPairs.push([a.runs / a.legal, b.runs / b.legal]);
    const target = a.runs + 1;
    const band = (chaseByTarget[targetBand(target)] ??= { n: 0, won: 0 });
    band.n += 1;
    if (vAcc) vAcc.chases += 1;
    if (tie) outcomes.ties += 1;
    else if (b.chased) {
      outcomes.chasingWon += 1;
      band.won += 1;
      if (vAcc) vAcc.chaseWins += 1;
      bump(marginsWickets, 10 - b.wickets);
      ballsLeftWhenChased.push(120 - b.legal);
    } else {
      outcomes.battingFirstWon += 1;
      marginsRuns.push(a.runs - b.runs);
    }
    for (const inn of [a, b]) {
      const scores = [...inn.batters.values()];
      topScores.push(Math.max(...scores.map((s) => s.runs)));
      for (const s of scores) {
        if (s.balls === 0 && !s.out) continue;
        individual.innings += 1;
        if (s.runs >= 100) individual.hundreds += 1;
        else if (s.runs >= 50) individual.fifties += 1;
        if (s.runs >= 30) individual.thirtyPlus += 1;
        if (s.runs === 0 && s.out) individual.ducks += 1;
      }
      let innMaidens = 0;
      for (const bw of inn.bowlers.values()) {
        innMaidens += bw.maidens;
        if (bw.balls >= 24) {
          spells.push((bw.runs * 6) / bw.balls);
          bump(spellWickets, Math.min(bw.wickets, 5));
        }
      }
      bowlersUsed.push(inn.bowlers.size);
      maidens.push(innMaidens);
      if (inn.firstWicketRuns !== null) openingStands.push(inn.firstWicketRuns);
    }
  }
}

if (!used) {
  console.error(`No matches found for seasons ${FROM}-${TO}.`);
  process.exit(1);
}

// ---------------------------------------------------------------- derive

const phasesOut = {};
for (const k of Object.keys(byInnPhase)) {
  phasesOut[k] = {};
  for (const p of PHASES) phasesOut[k][p] = finishBallBucket(byInnPhase[k][p]);
}

function inningsOut(list, isChase) {
  const runs = list.map((i) => i.runs);
  const out = {
    ...describe(runs),
    share200: share(runs, (r) => r >= 200),
    share180: share(runs, (r) => r >= 180),
    shareUnder150: share(runs, (r) => r < 150),
    shareUnder120: share(runs, (r) => r < 120),
    allOutRate: share(list, (i) => i.wickets >= 10),
    wickets: round(mean(list.map((i) => i.wickets)), 3),
    wicketsSd: round(sd(list.map((i) => i.wickets)), 3),
    extras: round(mean(list.map((i) => i.extras)), 3),
    extrasBreakdown: {
      wides: round(mean(list.map((i) => i.extrasBy.wides)), 3),
      noBalls: round(mean(list.map((i) => i.extrasBy.noballs)), 3),
      byes: round(mean(list.map((i) => i.extrasBy.byes)), 3),
      legByes: round(mean(list.map((i) => i.extrasBy.legbyes)), 3),
    },
    powerplay: {
      runs: round(mean(list.map((i) => i.phaseRuns.pp)), 2),
      runsSd: round(sd(list.map((i) => i.phaseRuns.pp)), 2),
      wickets: round(mean(list.map((i) => i.phaseWickets.pp)), 3),
    },
    middle: { runs: round(mean(list.map((i) => i.phaseRuns.mid)), 2), wickets: round(mean(list.map((i) => i.phaseWickets.mid)), 3) },
    death: { runs: round(mean(list.map((i) => i.phaseRuns.death)), 2), wickets: round(mean(list.map((i) => i.phaseWickets.death)), 3) },
  };
  if (isChase) out.ballsFaced = round(mean(list.map((i) => i.legal)), 2);
  return out;
}

const decided = outcomes.battingFirstWon + outcomes.chasingWon;
const topSorted = topScores.slice().sort((x, y) => x - y);

// Season-adjusted venue factor: each first-innings total divided by that season's average.
const seasonMean = Object.fromEntries(Object.entries(seasonFirst).map(([y, xs]) => [y, mean(xs)]));
for (const m of perMatch) if (m.venueId) venueAcc.get(m.venueId).firstRel.push(m.runs / seasonMean[m.year]);

const leagueBoundary = ratio(overall.bat[4] + overall.bat[6], overall.legal);
const leagueFour = ratio(overall.bat[4], overall.legal, 5);
const leagueSix = ratio(overall.bat[6], overall.legal, 5);
const leagueFirstMean = mean(first.map((i) => i.runs));
const typed = (bucket) => bucket.wickets;
const leaguePaceWicketShare = ratio(typed(byType.pace.all), typed(byType.pace.all) + typed(byType.spin.all));
const leagueChase = ratio(outcomes.chasingWon, decided);

const venuesOut = {};
for (const v of HOME_VENUES) {
  const acc = venueAcc.get(v.id);
  const paceW = typed(acc.pace);
  const spinW = typed(acc.spin);
  venuesOut[v.id] = {
    name: v.name,
    city: v.city,
    team: v.team,
    matches: acc.matches,
    firstInnings: { n: acc.first.length, mean: round(mean(acc.first), 2), sd: round(sd(acc.first), 2) },
    /** Mean of (first-innings total / that season's league average): removes the year-on-year scoring trend. */
    runFactor: round(mean(acc.firstRel), 4),
    runRate: ratio(acc.balls.runs * 6, acc.balls.legal, 3),
    boundaryRate: ratio(acc.balls.bat[4] + acc.balls.bat[6], acc.balls.legal),
    fourRate: ratio(acc.balls.bat[4], acc.balls.legal, 5),
    sixRate: ratio(acc.balls.bat[6], acc.balls.legal, 5),
    wicketRate: ratio(acc.balls.wickets, acc.balls.legal, 5),
    paceWicketShare: ratio(paceW, paceW + spinW),
    spinWicketShare: ratio(spinW, paceW + spinW),
    paceBallShare: ratio(acc.pace.legal, acc.pace.legal + acc.spin.legal),
    paceEconomy: ratio(acc.pace.runs * 6, acc.pace.legal, 3),
    spinEconomy: ratio(acc.spin.runs * 6, acc.spin.legal, 3),
    paceStrikeRate: ratio(acc.pace.legal, paceW, 2),
    spinStrikeRate: ratio(acc.spin.legal, spinW, 2),
    chases: acc.chases,
    chaseSuccess: ratio(acc.chaseWins, acc.chases),
    fieldFirstShare: ratio(acc.fieldFirst, acc.tosses),
  };
}

function typeOut(buckets) {
  const out = {};
  for (const p of [...PHASES, 'all']) {
    const f = finishBallBucket(buckets[p]);
    out[p] = {
      legalBalls: f.legalBalls,
      economy: f.runRate,
      bat: f.bat,
      wicket: f.wicket,
      wide: f.wide,
      noBall: f.noBall,
      dismissals: f.dismissals,
    };
  }
  return out;
}

const totalTyped = typeBalls.pace + typeBalls.spin + typeBalls.unknown;
const seasonsOut = {};
for (const [y, s] of Object.entries(seasons)) {
  seasonsOut[y] = {
    matches: s.matches,
    firstInningsMean: round(mean(s.first), 2),
    runRate: ratio(s.balls.runs * 6, s.balls.legal, 3),
    boundaryRate: ratio(s.balls.bat[4] + s.balls.bat[6], s.balls.legal),
    wicketRate: ratio(s.balls.wickets, s.balls.legal, 5),
  };
}

const result = {
  meta: {
    generatedBy: 'scripts/data/benchmarks.mjs',
    source: 'Cricsheet ball-by-ball records (ODC-BY) via github.com/ritesh-ojha/IPL-DATASET (MIT)',
    seasons: [FROM, TO],
    matches: used,
    cleanMatches: outcomes.completed,
    definitions: {
      phases: 'pp = overs 1-6, mid = overs 7-15, death = overs 16-20',
      bat: 'P(batter scores k | legal ball); all-run fours and fives are folded into 3',
      wicket: 'bowler-credited dismissals per legal ball; run outs are separate',
      wideNoBall: 'per delivery; bye and legBye per legal ball',
      fullInnings: 'ten wickets or 120 legal balls; D/L and abandoned games are left out of innings-level figures',
    },
  },
  overall: finishBallBucket(overall),
  phases: phasesOut,
  innings: { first: inningsOut(first, false), second: inningsOut(second, true) },
  results: {
    decided,
    battingFirstWon: outcomes.battingFirstWon,
    chasingWon: outcomes.chasingWon,
    ties: outcomes.ties,
    noResult: outcomes.noResult,
    dls: outcomes.dls,
    chaseSuccess: leagueChase,
    tieRate: ratio(outcomes.ties, outcomes.completed, 5),
    chaseByTarget: Object.fromEntries(
      ['<=150', '151-170', '171-190', '191-210', '211+'].map((band) => [band, {
        n: chaseByTarget[band]?.n ?? 0,
        success: ratio(chaseByTarget[band]?.won ?? 0, chaseByTarget[band]?.n ?? 0),
      }]),
    ),
    marginRuns: describe(marginsRuns),
    marginWickets: shares(marginsWickets),
    ballsLeftWhenChased: describe(ballsLeftWhenChased),
    /** Correlation of the two innings' scoring rates in a match: how much the pitch of the day drives both. */
    inningsRateCorrelation: round(correlation(matchPairs.map((p) => p[0]), matchPairs.map((p) => p[1])), 3),
  },
  toss: {
    n: toss.n,
    fieldFirstShare: ratio(toss.field, toss.n),
    tossWinnerWinShare: ratio(toss.tossWinnerWon, toss.decided),
  },
  individual: {
    highestScore: {
      ...describe(topScores),
      share50: ratio(topSorted.filter((x) => x >= 50).length, topSorted.length),
      share75: ratio(topSorted.filter((x) => x >= 75).length, topSorted.length),
      share100: ratio(topSorted.filter((x) => x >= 100).length, topSorted.length),
    },
    fiftiesPerInnings: ratio(individual.fifties, topScores.length, 3),
    hundredsPerInnings: ratio(individual.hundreds, topScores.length),
    thirtyPlusPerInnings: ratio(individual.thirtyPlus, topScores.length, 3),
    duckRate: ratio(individual.ducks, individual.innings),
    openingStand: describe(openingStands),
  },
  bowling: {
    /** Economy of every complete four-over spell. */
    spellEconomy: {
      ...describe(spells),
      shareUnder6: share(spells, (e) => e < 6),
      shareOver10: share(spells, (e) => e > 10),
      shareOver12: share(spells, (e) => e > 12),
    },
    spellWickets: shares(spellWickets),
    bowlersUsed: round(mean(bowlersUsed), 3),
    maidensPerInnings: round(mean(maidens), 4),
  },
  battingPosition: byPosition.map((p, i) => ({
    position: i + 1,
    ballShare: ratio(p.balls, byPosition.reduce((s, q) => s + q.balls, 0)),
    average: ratio(p.runs, p.outs, 2),
    strikeRate: ratio(p.runs * 100, p.balls, 1),
    outPerBall: ratio(p.outs, p.balls, 5),
    boundaryRate: ratio(p.fours + p.sixes, p.balls),
    ballsPerInnings: ratio(p.balls, p.innings, 2),
    /** Share of each phase's balls that this position faces: the weights used to centre player ratings. */
    phaseShare: Object.fromEntries(PHASES.map((ph) => [ph, ratio(p.phase[ph], byPosition.reduce((s, q) => s + q.phase[ph], 0))])),
  })),
  overs: byOver.map((o, i) => ({
    over: i + 1,
    first: ratio(o[1].runs * 6, o[1].balls, 3),
    second: ratio(o[2].runs * 6, o[2].balls, 3),
    /** Wickets (of any kind) per legal ball in this over. */
    firstWicketRate: ratio(o[1].wickets, o[1].balls, 5),
    secondWicketRate: ratio(o[2].wickets, o[2].balls, 5),
    /** Average wickets already down, and first-innings score, when the over starts. */
    wicketsDown: ratio(wicketsDownAtOver[i].sum, wicketsDownAtOver[i].n, 3),
    firstInningsScore: ratio(scoreAtOver[i].sum, scoreAtOver[i].n, 2),
  })),
  bowlerType: {
    coverage: ratio(typeBalls.pace + typeBalls.spin, totalTyped),
    paceBallShare: {
      pp: ratio(byType.pace.pp.legal, byType.pace.pp.legal + byType.spin.pp.legal),
      mid: ratio(byType.pace.mid.legal, byType.pace.mid.legal + byType.spin.mid.legal),
      death: ratio(byType.pace.death.legal, byType.pace.death.legal + byType.spin.death.legal),
      all: ratio(byType.pace.all.legal, byType.pace.all.legal + byType.spin.all.legal),
    },
    paceWicketShare: leaguePaceWicketShare,
    /** Who bowls when: the share of each over bowled by pace, and what each type goes for in it. */
    byOver: typeByOver.map((o, i) => ({
      over: i + 1,
      paceShare: ratio(o.pace.balls, o.pace.balls + o.spin.balls),
      paceRate: ratio(o.pace.runs * 6, o.pace.balls, 3),
      spinRate: ratio(o.spin.runs * 6, o.spin.balls, 3),
    })),
    pace: typeOut(byType.pace),
    spin: typeOut(byType.spin),
  },
  league: {
    firstInningsMean: round(leagueFirstMean, 2),
    boundaryRate: leagueBoundary,
    fourRate: leagueFour,
    sixRate: leagueSix,
    chaseSuccess: leagueChase,
  },
  venues: venuesOut,
  otherVenues,
  seasons: seasonsOut,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);

const f = result.innings.first;
console.log(`benchmarks: ${used} matches ${FROM}-${TO} (${outcomes.completed} clean) -> ${path.relative(ROOT, OUT)}`);
console.log(`  first innings ${f.mean} +/- ${f.sd}, 200+ ${(f.share200 * 100).toFixed(1)}%, all out ${(f.allOutRate * 100).toFixed(1)}%, wickets ${f.wickets}, extras ${f.extras}`);
console.log(`  chase success ${(leagueChase * 100).toFixed(1)}%, ties ${outcomes.ties}, toss winner fields ${(result.toss.fieldFirstShare * 100).toFixed(1)}%`);
console.log(`  bowler type known for ${(result.bowlerType.coverage * 100).toFixed(1)}% of balls`);
