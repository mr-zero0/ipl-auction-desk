// Turns Cricsheet-format matches (https://cricsheet.org/format/json/) into per-player
// career, per-season and phase-wise aggregates. Pure functions: no file or network access.
//
// Two scoring conventions live side by side, on purpose:
//  - Career figures (`bat`, `bowl`) follow the official scorecard: a no-ball is a ball
//    faced, a wide is not; the bowler is charged with wides and no-balls but never with
//    byes or leg-byes; run-outs are not the bowler's wickets.
//  - Phase splits (`batPhase`, `bowlPhase`, `vsPace`, `vsSpin`) describe LEGAL balls only,
//    because that is the sample a ball-by-ball engine draws from. Wides and no-balls are
//    counted separately; `conceded` keeps the full charge to the bowler for economy rates.
//
// Super Overs are left out of everything, as in official records.

export const PHASES = /** @type {const} */ (['pp', 'mid', 'death']);

/** Powerplay = overs 1-6, middle = overs 7-15, death = overs 16-20. `overIndex` is 0-based. */
export const phaseOf = (overIndex) => (overIndex < 6 ? 'pp' : overIndex < 15 ? 'mid' : 'death');

/** Dismissals that go into the bowler's wickets column. */
const BOWLER_WICKETS = new Set(['bowled', 'caught', 'caught and bowled', 'lbw', 'stumped', 'hit wicket']);
/** Ways of leaving the crease that are not a dismissal. */
const NOT_A_DISMISSAL = new Set(['retired hurt', 'retired not out']);
/** Slots tracked for the batting position: openers share slot 0, then No. 3 to No. 11. */
const POSITION_SLOTS = 10;

export const newBatSplit = () => ({ balls: 0, runs: 0, outs: 0, dots: 0, fours: 0, sixes: 0 });
export const newBowlSplit = () => ({ balls: 0, runs: 0, wickets: 0, dots: 0, fours: 0, sixes: 0, wides: 0, noballs: 0, conceded: 0 });

const newBat = () => ({ inns: 0, runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0, hs: 0, hsNotOut: false, fifties: 0, hundreds: 0, ducks: 0 });
const newBowl = () => ({ inns: 0, balls: 0, runs: 0, wkts: 0, wides: 0, noballs: 0, dots: 0, best: /** @type {[number, number] | null} */ (null), fourPlus: 0 });
const phases = (make) => ({ pp: make(), mid: make(), death: make() });

const newSeason = () => ({
  matches: 0,
  teams: /** @type {string[]} */ ([]),
  bat: newBat(),
  bowl: newBowl(),
  batPhase: phases(newBatSplit),
  bowlPhase: phases(newBowlSplit),
  vsPace: newBatSplit(),
  vsSpin: newBatSplit(),
  positions: /** @type {number[]} */ (Array(POSITION_SLOTS).fill(0)),
});

const newPlayer = (id) => ({
  id,
  /** Name as Cricsheet spells it in the player's most recent match. */
  name: '',
  matches: 0,
  bat: newBat(),
  bowl: newBowl(),
  field: { catches: 0, stumpings: 0, runouts: 0 },
  /** @type {Record<number, ReturnType<typeof newSeason>>} */
  seasons: {},
  /** Teams in order of first appearance. */
  teams: /** @type {string[]} */ ([]),
  lastSeason: 0,
  lastTeam: '',
  lastDate: '',
});

const newLeagueSeason = () => ({ matches: 0, bat: phases(newBatSplit), bowl: phases(newBowlSplit) });

/** The IPL season a match belongs to: the calendar year it was played in ("2007/08" is 2008). */
export const seasonOf = (match) => Number(String(match.info.dates[0]).slice(0, 4));

export function createStore() {
  return {
    /** @type {Map<string, ReturnType<typeof newPlayer>>} */
    players: new Map(),
    /** @type {Record<number, ReturnType<typeof newLeagueSeason>>} */
    league: {},
    matches: 0,
  };
}

function isBetter(best, wkts, runs) {
  return !best || wkts > best[0] || (wkts === best[0] && runs < best[1]);
}

/**
 * Adds one match to the store.
 * @param {ReturnType<typeof createStore>} store
 * @param {any} match Cricsheet JSON
 * @param {{ bowlerType?: (id: string) => 'PACE' | 'SPIN' | undefined }} [options]
 */
export function addMatch(store, match, options = {}) {
  const { bowlerType } = options;
  const year = seasonOf(match);
  const date = String(match.info.dates[0]);
  const registry = match.info.registry?.people ?? {};
  const idOf = (name) => registry[name] ?? `name:${name}`;
  const league = (store.league[year] ??= newLeagueSeason());
  league.matches += 1;
  store.matches += 1;

  const playerOf = (name) => {
    const id = idOf(name);
    let p = store.players.get(id);
    if (!p) {
      p = newPlayer(id);
      store.players.set(id, p);
    }
    return p;
  };
  const seasonFor = (p) => (p.seasons[year] ??= newSeason());

  for (const [team, names] of Object.entries(match.info.players ?? {})) {
    for (const name of names) {
      const p = playerOf(name);
      const s = seasonFor(p);
      p.matches += 1;
      s.matches += 1;
      if (!p.teams.includes(team)) p.teams.push(team);
      if (!s.teams.includes(team)) s.teams.push(team);
      if (date >= p.lastDate) {
        p.lastDate = date;
        p.lastSeason = year;
        p.lastTeam = team;
        p.name = name;
      }
    }
  }

  for (const innings of match.innings ?? []) {
    if (innings.super_over) continue;
    /** @type {Map<string, { p: ReturnType<typeof newPlayer>, runs: number, balls: number, out: boolean }>} */
    const batting = new Map();
    /** @type {Map<string, { p: ReturnType<typeof newPlayer>, balls: number, runs: number, wkts: number }>} */
    const bowling = new Map();

    const atCrease = (name) => {
      const p = playerOf(name);
      let line = batting.get(p.id);
      if (!line) {
        line = { p, runs: 0, balls: 0, out: false };
        const order = batting.size + 1;
        batting.set(p.id, line);
        const slot = Math.min(POSITION_SLOTS - 1, Math.max(0, order - 2));
        seasonFor(p).positions[slot] += 1;
      }
      return line;
    };

    for (const over of innings.overs ?? []) {
      const phase = phaseOf(over.over);
      for (const d of over.deliveries ?? []) {
        const striker = atCrease(d.batter);
        if (d.non_striker) atCrease(d.non_striker);
        const bowler = playerOf(d.bowler);
        let bowlLine = bowling.get(bowler.id);
        if (!bowlLine) {
          bowlLine = { p: bowler, balls: 0, runs: 0, wkts: 0 };
          bowling.set(bowler.id, bowlLine);
        }

        const extras = d.extras ?? {};
        const wide = extras.wides ?? 0;
        const noball = extras.noballs ?? 0;
        const bat = d.runs?.batter ?? 0;
        const legal = !wide && !noball;
        const boundary = !d.runs?.non_boundary;
        const four = bat === 4 && boundary;
        const six = bat === 6 && boundary;
        const charged = bat + wide + noball;
        const type = bowlerType ? bowlerType(bowler.id) : undefined;

        const batSeason = seasonFor(striker.p);
        const bowlSeason = seasonFor(bowler);
        const batSplit = batSeason.batPhase[phase];
        const bowlSplit = bowlSeason.bowlPhase[phase];
        const vsSplit = type === 'PACE' ? batSeason.vsPace : type === 'SPIN' ? batSeason.vsSpin : null;
        const leagueBat = league.bat[phase];
        const leagueBowl = league.bowl[phase];

        // Official scorecard figures.
        for (const line of [striker.p.bat, batSeason.bat]) {
          line.runs += bat;
          if (!wide) line.balls += 1;
          if (four) line.fours += 1;
          if (six) line.sixes += 1;
        }
        striker.runs += bat;
        if (!wide) striker.balls += 1;
        for (const line of [bowler.bowl, bowlSeason.bowl]) {
          line.runs += charged;
          if (legal) line.balls += 1;
          if (wide) line.wides += 1;
          if (noball) line.noballs += 1;
          if (legal && bat === 0) line.dots += 1;
        }
        bowlLine.runs += charged;
        if (legal) bowlLine.balls += 1;

        // Legal-ball sample for the phase splits.
        for (const split of [bowlSplit, leagueBowl]) {
          split.conceded += charged;
          if (wide) split.wides += 1;
          if (noball) split.noballs += 1;
        }
        if (legal) {
          for (const split of [batSplit, leagueBat, vsSplit, bowlSplit, leagueBowl]) {
            if (!split) continue;
            split.balls += 1;
            split.runs += bat;
            if (bat === 0) split.dots += 1;
            if (four) split.fours += 1;
            if (six) split.sixes += 1;
          }
        }

        for (const w of d.wickets ?? []) {
          const kind = String(w.kind);
          const out = atCrease(w.player_out);
          if (!NOT_A_DISMISSAL.has(kind)) {
            out.out = true;
            const outSeason = seasonFor(out.p);
            out.p.bat.outs += 1;
            outSeason.bat.outs += 1;
            outSeason.batPhase[phase].outs += 1;
            leagueBat.outs += 1;
            const outVs = type === 'PACE' ? outSeason.vsPace : type === 'SPIN' ? outSeason.vsSpin : null;
            if (outVs) outVs.outs += 1;
          }
          if (BOWLER_WICKETS.has(kind)) {
            bowler.bowl.wkts += 1;
            bowlSeason.bowl.wkts += 1;
            bowlSplit.wickets += 1;
            leagueBowl.wickets += 1;
            bowlLine.wkts += 1;
          }
          if (kind === 'caught and bowled') bowler.field.catches += 1;
          for (const f of w.fielders ?? []) {
            if (!f?.name || f.substitute) continue;
            const fielder = playerOf(f.name);
            if (kind === 'caught') fielder.field.catches += 1;
            else if (kind === 'stumped') fielder.field.stumpings += 1;
            else if (kind === 'run out') fielder.field.runouts += 1;
          }
        }
      }
    }

    for (const line of batting.values()) {
      for (const agg of [line.p.bat, seasonFor(line.p).bat]) {
        agg.inns += 1;
        if (line.runs >= 100) agg.hundreds += 1;
        else if (line.runs >= 50) agg.fifties += 1;
        if (line.runs === 0 && line.out) agg.ducks += 1;
        if (line.runs > agg.hs || (line.runs === agg.hs && !line.out && !agg.hsNotOut)) {
          agg.hs = line.runs;
          agg.hsNotOut = !line.out;
        }
      }
    }
    for (const line of bowling.values()) {
      for (const agg of [line.p.bowl, seasonFor(line.p).bowl]) {
        agg.inns += 1;
        if (line.wkts >= 4) agg.fourPlus += 1;
        if (isBetter(agg.best, line.wkts, line.runs)) agg.best = [line.wkts, line.runs];
      }
    }
  }
  return store;
}

/**
 * @param {Iterable<any>} matches Cricsheet JSON matches
 * @param {{ bowlerType?: (id: string) => 'PACE' | 'SPIN' | undefined }} [options]
 */
export function aggregateMatches(matches, options = {}) {
  const store = createStore();
  for (const match of matches) addMatch(store, match, options);
  return store;
}

function addInto(target, source) {
  for (const key of Object.keys(target)) target[key] += source[key] ?? 0;
}

/**
 * Adds a player's seasons from `from` to `to` (inclusive) into one sample.
 * @param {ReturnType<typeof newPlayer>} player
 */
export function sumSeasons(player, from, to) {
  const sum = {
    matches: 0,
    batInns: 0,
    bowlInns: 0,
    first: 0,
    last: 0,
    bat: { runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0 },
    bowl: { balls: 0, runs: 0, wkts: 0 },
    batPhase: phases(newBatSplit),
    bowlPhase: phases(newBowlSplit),
    vsPace: newBatSplit(),
    vsSpin: newBatSplit(),
    positions: /** @type {number[]} */ (Array(POSITION_SLOTS).fill(0)),
  };
  for (const year of Object.keys(player.seasons).map(Number).sort((a, b) => a - b)) {
    if (year < from || year > to) continue;
    const s = player.seasons[year];
    if (!sum.first) sum.first = year;
    sum.last = year;
    sum.matches += s.matches;
    sum.batInns += s.bat.inns;
    sum.bowlInns += s.bowl.inns;
    addInto(sum.bat, s.bat);
    addInto(sum.bowl, s.bowl);
    for (const ph of PHASES) {
      addInto(sum.batPhase[ph], s.batPhase[ph]);
      addInto(sum.bowlPhase[ph], s.bowlPhase[ph]);
    }
    addInto(sum.vsPace, s.vsPace);
    addInto(sum.vsSpin, s.vsSpin);
    s.positions.forEach((n, i) => {
      sum.positions[i] += n;
    });
  }
  return sum;
}
