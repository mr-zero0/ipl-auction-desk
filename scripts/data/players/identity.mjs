// Works out who is who: joins Cricsheet identifiers ("PR Veer", 8-hex id) to the people named
// on Wikipedia's IPL squad and auction tables ("Prashant Veer").
//
// The strong join is the ESPNcricinfo player id: the Cricsheet register carries it and so does
// Wikidata. Where Wikidata has no id yet (mostly players new in 2026), a row is matched by name
// against the Cricsheet players of the same franchise and season. Pure functions.

/** Lower-case, accent-free, punctuation-free form used to compare names. */
export const normName = (name) =>
  String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Name as a scoreboard shows it: no disambiguation suffix, no periods after initials
 * ("T. Natarajan (cricketer)" becomes "T Natarajan", "K. S. Bharat" becomes "KS Bharat").
 */
export function displayName(title) {
  return String(title)
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\b([A-Z])\.\s*(?=[A-Z]\.)/g, '$1')
    .replace(/\b([A-Z])\.(\s|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when a full name and a Cricsheet scorecard name can be the same person:
 * "Prashant Veer" ~ "PR Veer", "Smaran Ravichandran" ~ "R Smaran", "Sai Sudharsan" ~ "B Sai Sudharsan".
 */
export function namesCompatible(fullName, scorecardName) {
  const full = normName(fullName);
  const card = normName(scorecardName);
  if (!full || !card) return false;
  if (full === card) return true;
  const fullTokens = full.split(' ');
  const rawTokens = String(scorecardName).trim().split(/\s+/);
  const hasInitials = rawTokens.length > 1 && /^[A-Z]{1,4}$/.test(rawTokens[0]);
  if (!hasInitials) {
    // Both are spelled out: allow extra leading names on one side ("Mohammed Arshad Khan" ~ "Arshad Khan").
    const cardTokens = card.split(' ');
    const [short, long] = cardTokens.length <= fullTokens.length ? [cardTokens, fullTokens] : [fullTokens, cardTokens];
    return short.length >= 2 && long.slice(long.length - short.length).join(' ') === short.join(' ');
  }
  const initials = rawTokens[0].toLowerCase();
  const rest = normName(rawTokens.slice(1).join(' '));
  const restTokens = rest.split(' ');
  // Family name last: the initials stand for the leading names.
  if (fullTokens.length > restTokens.length && fullTokens.slice(-restTokens.length).join(' ') === rest) {
    return fullTokens[0][0] === initials[0];
  }
  // Given name last (South Indian style): the initial stands for the trailing name.
  if (fullTokens.length > restTokens.length && fullTokens.slice(0, restTokens.length).join(' ') === rest) {
    return fullTokens[fullTokens.length - 1][0] === initials[0];
  }
  // The full name simply leaves the initial out.
  return full === rest;
}

/** [franchise, season] pairs in which a table row places its player. */
function rowContexts(row) {
  const y = row.year;
  switch (row.kind) {
    case 'squad':
    case 'replacement':
      return [[row.team, y]];
    case 'retained':
      return [[row.team, y], [row.team, y - 1]];
    case 'sold':
      return [[row.team, y], ...(row.prevTeam ? [[row.prevTeam, y - 1], [row.prevTeam, y - 2]] : [])];
    case 'released':
      return [[row.team, y - 1], [row.team, y - 2], [row.team, y - 3]];
    case 'retired':
      return [[row.team, y - 1], [row.team, y - 2]];
    case 'traded':
      return [[row.to, y], [row.from, y - 1], [row.from, y - 2]];
    case 'withdrawn':
      return [[row.team, y], [row.team, y - 1]];
    default:
      return [];
  }
}

/**
 * @param {object} input
 * @param {Iterable<any>} input.players aggregated Cricsheet players (see aggregate.mjs)
 * @param {Map<string, { cricinfo: string }>} input.register Cricsheet people register
 * @param {Map<string, string[]>} input.altNames alternative Cricsheet spellings
 * @param {Map<string, { longName: string }>} input.details2024 by ESPNcricinfo id
 * @param {any} input.snapshot wiki-snapshot.json
 * @param {Record<string, string>} input.teamCodes Cricsheet team name -> franchise code
 * @returns {{ people: any[], unmatched: any[] }} one record per person: { article, cricsheet, cricinfo, names, rows }
 */
export function linkPeople({ players, register, altNames, details2024, snapshot, teamCodes }) {
  const cricinfoToTitle = new Map();
  for (const [title, a] of Object.entries(snapshot.articles)) for (const id of a.cricinfo) cricinfoToTitle.set(id, title);

  /** @type {Set<any>} */
  const people = new Set();
  /** @type {Map<string, any>} */
  const byArticle = new Map();
  /** @type {Map<string, Set<any>>} */
  const byName = new Map();

  const addName = (p, name) => {
    const shown = displayName(name);
    if (!shown) return;
    p.names.add(shown);
    const key = normName(shown);
    const set = byName.get(key) ?? new Set();
    set.add(p);
    byName.set(key, set);
  };
  const newPerson = () => {
    const p = { article: '', cricsheet: null, cricinfo: '', names: new Set(), rows: [] };
    people.add(p);
    return p;
  };
  const code = (team) => teamCodes[team] ?? team;
  const playedFor = (c, team, year) => (c.seasons[year]?.teams ?? []).some((t) => code(t) === team);
  const matchesBefore = (c, year) => Object.entries(c.seasons).reduce((n, [y, s]) => n + (Number(y) < year ? s.matches : 0), 0);
  /** Does the IPL career in the scorecards fit what an auction row says about matches played? */
  const fitsCareer = (c, row) => {
    if (row.kind !== 'sold' || !Number.isFinite(row.iplMatches)) return true;
    // The column is not always up to date, so only a clear contradiction counts.
    return Math.abs(matchesBefore(c, row.year) - row.iplMatches) <= Math.max(4, 0.2 * row.iplMatches);
  };
  const franchises = (p) => {
    const teams = new Set(p.rows.flatMap((r) => [r.team, r.prevTeam, r.from, r.to]).filter(Boolean));
    if (p.cricsheet) for (const [y, s] of Object.entries(p.cricsheet.seasons)) if (Number(y) >= 2024) for (const t of s.teams) teams.add(code(t));
    return teams;
  };

  // 1. Everyone in the scorecards, attached to an article through the ESPNcricinfo id.
  const scorecard = [];
  for (const c of players) {
    const p = newPerson();
    p.cricsheet = c;
    p.cricinfo = register.get(c.id)?.cricinfo ?? '';
    const title = cricinfoToTitle.get(p.cricinfo) ?? '';
    if (title && !byArticle.has(title)) {
      p.article = title;
      byArticle.set(title, p);
      addName(p, title);
    }
    const label = snapshot.wikidataOnly[p.cricinfo]?.label;
    if (label) addName(p, label);
    const long = details2024.get(p.cricinfo)?.longName;
    if (long) addName(p, long);
    // Scorecard spellings that are already a full name ("Krish Bhagat", not "PR Veer").
    for (const alt of [c.name, ...(altNames.get(c.id) ?? [])]) if (/\s/.test(alt) && !/^[A-Z]{1,4}\s/.test(alt)) addName(p, alt);
    scorecard.push(p);
  }

  const merge = (into, from) => {
    if (into === from) return into;
    if (!into.cricsheet && from.cricsheet) {
      into.cricsheet = from.cricsheet;
      into.cricinfo = from.cricinfo;
    }
    if (!into.article && from.article) {
      into.article = from.article;
      byArticle.set(from.article, into);
    }
    into.rows.push(...from.rows);
    for (const n of from.names) addName(into, n);
    for (const set of byName.values()) set.delete(from);
    people.delete(from);
    return into;
  };

  // 2. Table rows: by article, else by a name already known, else a new person.
  const attach = (raw, kind, year) => {
    const row = { kind, year, ...raw };
    const names = [row.name, ...(row.article ? [displayName(row.article)] : [])];
    let p = row.article ? byArticle.get(row.article) : null;
    if (!p) {
      let known = [...new Set(names.flatMap((n) => [...(byName.get(normName(n)) ?? [])]))].filter(
        (k) => !(row.article && k.article && k.article !== row.article) && (!k.cricsheet || fitsCareer(k.cricsheet, row)),
      );
      if (known.length > 1) {
        // Namesakes: the one who has been with one of the row's franchises.
        const rowTeams = [row.team, row.prevTeam, row.from, row.to].filter(Boolean);
        known = known.filter((k) => rowTeams.some((t) => franchises(k).has(t)));
      }
      if (known.length === 1) p = known[0];
    }
    if (!p) p = newPerson();
    if (row.article && !p.article) {
      p.article = row.article;
      byArticle.set(row.article, p);
    }
    for (const n of names) addName(p, n);
    p.rows.push(row);
  };

  for (const [y, season] of Object.entries(snapshot.seasons)) for (const row of season.squad) attach(row, 'squad', Number(y));
  for (const [y, season] of Object.entries(snapshot.seasons)) for (const row of season.released) attach(row, 'released', Number(y));
  for (const [y, lists] of Object.entries(snapshot.personnel)) {
    const year = Number(y);
    for (const kind of ['retained', 'sold', 'retired', 'traded']) for (const row of lists[kind]) attach(row, kind, year);
    for (const row of lists.withdrawn) {
      attach(row, 'withdrawn', year);
      if (row.replacement) attach({ ...row.replacement, team: row.team, salary: row.replacementPrice }, 'replacement', year);
    }
  }

  // 3. The same man under two spellings ("Harnoor Singh" in the squad table, "Harnoor Pannu" in
  //    the retention table): same franchise and season, same first name, and never two rows of
  //    one table, which would make them two people.
  const tokens = (p) => [...p.names].map((n) => normName(n).split(' '));
  const sharesContext = (a, b) =>
    a.rows.some((ra) => rowContexts(ra).some(([team, year]) => b.rows.some((rb) => rowContexts(rb).some(([t, y]) => t === team && y === year))));
  for (const a of [...people]) {
    if (!people.has(a) || a.cricsheet || a.article) continue;
    const firsts = new Set(tokens(a).map((t) => t[0]));
    const lasts = new Set(tokens(a).map((t) => t[t.length - 1]));
    const candidates = [...people].filter(
      (b) =>
        b !== a &&
        !(b.cricsheet && !a.rows.every((r) => fitsCareer(b.cricsheet, r))) &&
        tokens(b).some((t) => firsts.has(t[0])) &&
        !a.rows.some((ra) => b.rows.some((rb) => ra.kind === rb.kind && ra.year === rb.year)) &&
        sharesContext(a, b),
    );
    const sameSurname = candidates.filter((b) => tokens(b).some((t) => lasts.has(t[t.length - 1])));
    const pick = sameSurname.length === 1 ? sameSurname[0] : candidates.length === 1 ? candidates[0] : null;
    if (pick) merge(pick, a);
  }

  // 4. People known only from tables: find them in the scorecards by name, inside the
  //    franchise and season their rows put them in ("Prashant Veer" is CSK's "PR Veer").
  const unmatched = [];
  for (const p of [...people]) {
    if (p.cricsheet || !people.has(p)) continue;
    const free = scorecard.filter((s) => people.has(s) && s.rows.length === 0 && p.rows.every((r) => fitsCareer(s.cricsheet, r)));
    const named = (list, test) => list.filter((s) => [...p.names].some((n) => test(n, s)));
    const exact = (n, s) => [...s.names, s.cricsheet.name].some((m) => normName(m) === normName(n));
    const loose = (n, s) => namesCompatible(n, s.cricsheet.name);
    const sameSquad = free.filter((s) => p.rows.some((r) => rowContexts(r).some(([team, year]) => playedFor(s.cricsheet, team, year))));
    const saidToHavePlayed = p.rows.some((r) => r.kind === 'sold' && r.iplMatches > 0);
    let found = null;
    for (const candidates of [named(sameSquad, exact), named(sameSquad, loose), ...(saidToHavePlayed ? [named(free, exact), named(free, loose)] : [])]) {
      if (candidates.length === 1) found = candidates[0];
      if (candidates.length) break;
    }
    if (found && !(found.article && p.article && found.article !== p.article)) merge(p, found);
    else if (saidToHavePlayed) unmatched.push({ name: [...p.names][0], rows: p.rows.map((r) => r.kind + r.year) });
  }

  return { people: [...people], unmatched };
}
