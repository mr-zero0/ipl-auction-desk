// Refreshes scripts/data/players/wiki-snapshot.json: the public record of who is in the IPL,
// taken from English Wikipedia and Wikidata. build-players.mjs reads only that snapshot, so
// building the player pool needs no network and always gives the same result.
//
//   node --use-system-ca scripts/data/players/fetch-wiki.mjs [--refresh]
//
// What is read
//   - "List of <year> Indian Premier League personnel changes" (2025, 2026, 2027): retired,
//     traded, retained, sold (with base price, price, capped status and role) and withdrawn players.
//   - "<year> <team> season" (2025, 2026) for all ten teams: the squad tables (nationality,
//     date of birth, batting and bowling style, capped players in bold) and the released lists by role.
//   - Wikidata: the entity of every player by ESPNcricinfo id (the Cricsheet register carries
//     that id), with date of birth, country and the English Wikipedia article.
//   - The lead section of each player's article: the cricketer infobox (full name, role, styles,
//     first and last international).
//
// Licences: Wikipedia text is CC BY-SA 4.0, Wikidata is CC0. Only facts are kept (names, dates,
// nationalities, roles, prices); no prose and no images.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { aggregateMatches } from './aggregate.mjs';
import { readMatches, readRegister } from './load.mjs';
import { chunk, sparql, wikipedia } from './wiki-fetch.mjs';
import { dateOf, findTemplatesDeep, lakhsOf, linkOf, parseTables, stripNoise, textOf } from './wikitext.mjs';

const OUT = path.join(import.meta.dirname, 'wiki-snapshot.json');
const refresh = process.argv.includes('--refresh');

export const TEAMS = {
  'Chennai Super Kings': 'CSK',
  'Delhi Capitals': 'DC',
  'Gujarat Titans': 'GT',
  'Kolkata Knight Riders': 'KKR',
  'Lucknow Super Giants': 'LSG',
  'Mumbai Indians': 'MI',
  'Punjab Kings': 'PBKS',
  'Rajasthan Royals': 'RR',
  'Royal Challengers Bengaluru': 'RCB',
  'Sunrisers Hyderabad': 'SRH',
};
const PERSONNEL_YEARS = [2025, 2026, 2027];
const SQUAD_YEARS = [2025, 2026];
const personnelTitle = (year) => `List of ${year} Indian Premier League personnel changes`;
const seasonTitle = (year, team) => `${year} ${team} season`;

const teamCode = (text) => {
  for (const [name, code] of Object.entries(TEAMS)) if (text.includes(name)) return code;
  return '';
};
const num = (text) => {
  const n = Number(String(text).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && /\d/.test(String(text)) ? n : null;
};
const person = (cell) => ({ name: textOf(cell).replace(/[†‡*]/g, '').trim(), link: linkOf(cell) });
const col = (table, pattern) => table.headers.findIndex((h) => pattern.test(h));

/** Role and capped status that a sold-players table states in its caption, e.g. "Set 9: uncapped fast bowlers (UFA1)". */
function setInfo(caption) {
  const c = caption.toLowerCase();
  const role = /wicket-?keeper/.test(c) ? 'WK' : /all-?rounder/.test(c) ? 'AR' : /batter|batsm/.test(c) ? 'BAT' : /bowler/.test(c) ? 'BOWL' : '';
  const bowlingType = /fast bowler/.test(c) ? 'PACE' : /spin bowler/.test(c) ? 'SPIN' : '';
  const capped = /uncapped/.test(c) ? false : /capped/.test(c) ? true : null;
  return { role, bowlingType, capped };
}
const roleOf = (text) => {
  const t = text.toLowerCase();
  return /keeper/.test(t) ? 'WK' : /all-?rounder/.test(t) ? 'AR' : /bat/.test(t) ? 'BAT' : /bowl/.test(t) ? 'BOWL' : '';
};

function readPersonnel(year, wikitext) {
  const out = { retired: [], traded: [], retained: [], sold: [], withdrawn: [] };
  for (const t of parseTables(wikitext)) {
    if (/^Retired players/i.test(t.caption)) {
      for (const r of t.rows) out.retired.push({ ...person(r.cells[1]), date: textOf(r.cells[0]), team: teamCode(textOf(r.cells[2])) });
    } else if (/^Traded players/i.test(t.caption)) {
      const from = col(t, /^From/i);
      const to = col(t, /^To/i);
      for (const r of t.rows) out.traded.push({ ...person(r.cells[1]), from: teamCode(textOf(r.cells[from])), to: teamCode(textOf(r.cells[to])), salary: lakhsOf(r.cells[2]) });
    } else if (t.section === 'Retained players' && teamCode(t.caption)) {
      const nat = col(t, /Nationality/i);
      const salary = col(t, /Salary/i);
      for (const r of t.rows) {
        out.retained.push({ ...person(r.cells[1]), team: teamCode(t.caption), nat: nat === -1 ? '' : textOf(r.cells[nat]), salary: salary === -1 ? null : lakhsOf(r.cells[salary]) });
      }
    } else if (t.section === 'Sold players') {
      const set = setInfo(t.caption);
      const c = {
        name: col(t, /^Name/i), nat: col(t, /Country/i), role: col(t, /^Role/i), category: col(t, /Category/i), matches: col(t, /IPL matches/i),
        base: col(t, /Base price/i), price: col(t, /Auctioned price/i), team: col(t, new RegExp(`^${year} IPL team`)), prev: col(t, new RegExp(`^${year - 1} IPL team`)),
      };
      for (const r of t.rows) {
        const category = c.category === -1 ? '' : textOf(r.cells[c.category]).toLowerCase();
        out.sold.push({
          ...person(r.cells[c.name]),
          lot: num(textOf(r.cells[0])),
          nat: textOf(r.cells[c.nat]),
          role: c.role === -1 ? set.role : roleOf(textOf(r.cells[c.role])),
          bowlingType: set.bowlingType,
          capped: category ? !/uncapped/.test(category) : set.capped,
          iplMatches: num(textOf(r.cells[c.matches])) ?? 0,
          base: num(textOf(r.cells[c.base])),
          price: num(textOf(r.cells[c.price])),
          team: teamCode(textOf(r.cells[c.team])),
          prevTeam: c.prev === -1 ? '' : teamCode(textOf(r.cells[c.prev])),
          set: t.caption,
        });
      }
    } else if (/^Withdrawn players/i.test(t.caption)) {
      const rep = col(t, /^Replacement player$/i);
      const repPrice = col(t, /Replacement player's price/i);
      for (const r of t.rows) {
        const replacement = rep === -1 || !linkOf(r.cells[rep] ?? '') ? null : person(r.cells[rep]);
        out.withdrawn.push({
          ...person(r.cells[0]),
          team: teamCode(textOf(r.cells[1])),
          price: lakhsOf(r.cells[2]),
          reason: textOf(r.cells[3]),
          replacement,
          replacementPrice: replacement && repPrice !== -1 ? lakhsOf(r.cells[repPrice]) : null,
        });
      }
    }
  }
  return out;
}

/** Bullet-list cell ("* [[A]]\n* [[B]]") to people. */
function listPeople(cell) {
  return cell
    .split('\n')
    .map((line) => line.replace(/^\s*\*+\s*/, '').trim())
    .filter((line) => line && !/^\{\{\s*n\/a/i.test(line))
    .map(person)
    .filter((p) => p.name);
}

function readSeason(year, team, wikitext) {
  const out = { squad: [], released: [] };
  for (const t of parseTables(wikitext)) {
    if (/squad for the/i.test(t.caption)) {
      const c = {
        name: col(t, /^Name/i), nat: col(t, /Nationality/i), born: col(t, /Birth/i), bat: col(t, /Batting/i), bowl: col(t, /Bowling/i),
        salary: col(t, /Salary/i), notes: col(t, /Notes/i),
      };
      for (const r of t.rows) {
        const cell = r.cells[c.name] ?? '';
        const p = person(cell);
        if (!p.name) continue;
        const notes = c.notes === -1 ? '' : textOf(r.cells[c.notes] ?? '');
        out.squad.push({
          ...p,
          team,
          nat: textOf(r.cells[c.nat] ?? ''),
          born: dateOf(r.cells[c.born] ?? ''),
          batting: textOf(r.cells[c.bat] ?? ''),
          bowling: textOf(r.cells[c.bowl] ?? ''),
          salary: c.salary === -1 ? null : lakhsOf(r.cells[c.salary] ?? ''),
          /** Bold on the page: has played international cricket. */
          intl: r.bold[c.name],
          overseas: /overseas/i.test(notes),
          withdrawn: /†/.test(textOf(cell)) || /withdrawn/i.test(notes),
          replacement: /replacement/i.test(notes),
        });
      }
    } else if (/^Released players/i.test(t.caption)) {
      for (const r of t.rows) {
        r.cells.forEach((cell, i) => {
          const header = t.headers[i] ?? '';
          const role = roleOf(header);
          const bowlingType = /fast/i.test(header) ? 'PACE' : /spin/i.test(header) ? 'SPIN' : '';
          for (const p of listPeople(cell)) out.released.push({ ...p, team, role, bowlingType });
        });
      }
    }
  }
  return out;
}

/** The cricketer infobox of an article's lead section, reduced to the fields the pool uses. */
function readInfobox(wikitext) {
  // Usually the first template of the article; for a few people it sits inside another infobox.
  const box = findTemplatesDeep(stripNoise(wikitext)).find((t) => /^infobox (cricketer|cricket player)/i.test(t.name));
  if (!box) return null;
  // Parameter names come in two spellings: "test_debut_year" and "testdebutyear".
  const f = Object.fromEntries(Object.entries(box.named).map(([key, value]) => [key.replace(/[_ ]/g, ''), value]));
  const text = (key) => (f[key] ? textOf(f[key]) : '');
  const year = (key) => {
    const m = /\b(19|20)\d{2}\b/.exec(text(key));
    return m ? Number(m[0]) : null;
  };
  const span = (debut, last) => {
    const from = year(debut);
    return from ? [from, year(last) ?? from] : null;
  };
  return {
    fullName: text('fullname'),
    born: dateOf(f.birthdate ?? ''),
    batting: text('batting'),
    bowling: text('bowling'),
    role: text('role'),
    country: text('country'),
    test: span('testdebutyear', 'lasttestyear'),
    odi: span('odidebutyear', 'lastodiyear'),
    t20i: span('t20idebutyear', 'lastt20iyear'),
  };
}

async function fetchPages(titles) {
  /** @type {Record<string, { title: string, revid: number, timestamp: string, wikitext: string }>} */
  const pages = {};
  for (const part of chunk(titles, 8)) {
    const json = await wikipedia(
      { action: 'query', prop: 'revisions', rvprop: 'content|ids|timestamp', rvslots: 'main', titles: part.join('|') },
      { label: 'pages', refresh },
    );
    for (const p of json.query.pages) {
      const rev = p.revisions?.[0];
      if (p.missing || !rev) throw new Error(`Wikipedia page not found or not returned: ${p.title}`);
      pages[p.title] = { title: p.title, revid: rev.revid, timestamp: rev.timestamp, wikitext: rev.slots.main.content };
    }
  }
  return pages;
}

/** Resolves link targets to article titles (following redirects), Wikidata ids and infoboxes. */
async function fetchArticles(titles) {
  /** @type {Map<string, { title: string, qid: string, infobox: ReturnType<typeof readInfobox>, disambiguation: boolean } | null>} */
  const byLink = new Map();
  for (const part of chunk([...new Set(titles)].sort(), 40)) {
    const json = await wikipedia(
      { action: 'query', prop: 'pageprops|revisions', ppprop: 'wikibase_item|disambiguation', rvprop: 'content', rvslots: 'main', rvsection: '0', redirects: '1', titles: part.join('|') },
      { label: 'articles', refresh },
    );
    if (json.continue) throw new Error('Article batch was cut short; lower the batch size');
    const hop = new Map();
    for (const n of json.query.normalized ?? []) hop.set(n.from, n.to);
    const redirect = new Map();
    for (const r of json.query.redirects ?? []) redirect.set(r.from, r.to);
    const pages = new Map(json.query.pages.map((p) => [p.title, p]));
    for (const link of part) {
      const normal = hop.get(link) ?? link;
      const title = redirect.get(normal) ?? normal;
      const page = pages.get(title);
      if (!page || page.missing || page.invalid) {
        byLink.set(link, null);
        continue;
      }
      const content = page.revisions?.[0]?.slots?.main?.content ?? '';
      byLink.set(link, {
        title,
        qid: page.pageprops?.wikibase_item ?? '',
        infobox: readInfobox(content),
        disambiguation: page.pageprops?.disambiguation !== undefined,
      });
    }
  }
  return byLink;
}

const articleTitle = (url) => decodeURIComponent(url.replace(/^https?:\/\/en\.wikipedia\.org\/wiki\//, '')).replace(/_/g, ' ');
const qidOf = (uri) => uri.replace(/^.*\//, '');

async function wikidataPeople(variable, where, values, label) {
  const rows = [];
  for (const part of chunk(values, 120)) {
    rows.push(
      ...(await sparql(
        `SELECT ?item ?itemLabel ?cricinfo ?dob ?countryLabel ?sportCountryLabel ?article WHERE {
  VALUES ?${variable} { ${part.join(' ')} }
  ${where}
  OPTIONAL { ?item wdt:P2697 ?cricinfo }
  OPTIONAL { ?item wdt:P569 ?dob }
  OPTIONAL { ?item wdt:P27 ?country }
  OPTIONAL { ?item wdt:P1532 ?sportCountry }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
}`,
        { label, refresh },
      )),
    );
  }
  /** @type {Map<string, { qid: string, label: string, cricinfo: string[], born: string, countries: string[], sportCountries: string[], title: string }>} */
  const people = new Map();
  for (const r of rows) {
    const qid = qidOf(r.item);
    const p = people.get(qid) ?? { qid, label: r.itemLabel ?? '', cricinfo: [], born: '', countries: [], sportCountries: [], title: '' };
    const add = (list, value) => {
      if (value && !list.includes(value)) list.push(value);
    };
    add(p.cricinfo, r.cricinfo);
    add(p.countries, r.countryLabel);
    add(p.sportCountries, r.sportCountryLabel);
    // Keep the earliest full date: some entities carry both a year-only and a full value.
    const born = r.dob ? r.dob.slice(0, 10) : '';
    if (born && (!p.born || (/-01-01$/.test(p.born) && !/-01-01$/.test(born)))) p.born = born;
    if (r.article) p.title = articleTitle(r.article);
    people.set(qid, p);
  }
  return people;
}

async function main() {
  // 1. Who has played in the IPL recently, and their ESPNcricinfo ids.
  const matches = [];
  for await (const match of readMatches()) matches.push(match);
  const store = aggregateMatches(matches);
  const register = await readRegister();
  const recent = [...store.players.values()].filter((p) => p.lastSeason >= 2022);
  const cricinfoIds = [...new Set(recent.map((p) => register.get(p.id)?.cricinfo).filter(Boolean))].sort();
  console.log(`IPL players since 2022: ${recent.length} (${cricinfoIds.length} ESPNcricinfo ids)`);

  // 2. The pages.
  const titles = [
    ...PERSONNEL_YEARS.map(personnelTitle),
    ...SQUAD_YEARS.flatMap((year) => Object.keys(TEAMS).map((team) => seasonTitle(year, team))),
  ];
  const pages = await fetchPages(titles);
  console.log(`Pages read: ${Object.keys(pages).length}`);

  const personnel = {};
  for (const year of PERSONNEL_YEARS) personnel[year] = readPersonnel(year, pages[personnelTitle(year)].wikitext);
  const seasons = {};
  for (const year of SQUAD_YEARS) {
    seasons[year] = { squad: [], released: [] };
    for (const [team, code] of Object.entries(TEAMS)) {
      const s = readSeason(year, code, pages[seasonTitle(year, team)].wikitext);
      if (s.squad.length < 18) throw new Error(`${seasonTitle(year, team)}: only ${s.squad.length} squad rows were read`);
      seasons[year].squad.push(...s.squad);
      seasons[year].released.push(...s.released);
    }
  }

  // 3. Wikidata entities of the recent players.
  const people = await wikidataPeople('v', '?item wdt:P2697 ?v .', cricinfoIds.map((id) => `"${id}"`), 'sparql-cricinfo');
  console.log(`Wikidata entities by ESPNcricinfo id: ${people.size}`);

  // 4. Articles: everyone linked from a table, plus the articles of the recent players.
  const rows = [
    ...Object.values(personnel).flatMap((p) => [...p.retired, ...p.traded, ...p.retained, ...p.sold, ...p.withdrawn, ...p.withdrawn.map((w) => w.replacement).filter(Boolean)]),
    ...Object.values(seasons).flatMap((s) => [...s.squad, ...s.released]),
  ];
  const links = new Set(rows.map((r) => r.link).filter(Boolean));
  for (const p of people.values()) if (p.title) links.add(p.title);
  const articles = await fetchArticles([...links]);
  const found = [...articles.values()].filter(Boolean);
  console.log(`Links: ${links.size}, articles found: ${found.length}, with infobox: ${found.filter((a) => a.infobox).length}`);

  // 5. Wikidata entities of linked people who were not reached through an ESPNcricinfo id.
  const extraQids = [...new Set(found.map((a) => a.qid).filter((q) => q && !people.has(q)))].sort();
  const extra = await wikidataPeople('item', '', extraQids.map((q) => `wd:${q}`), 'sparql-qid');
  for (const [qid, p] of extra) people.set(qid, p);
  console.log(`Wikidata entities by article: ${extra.size}`);

  // 6. Write the snapshot: tables with links resolved to article titles, and one record per article.
  // Several links on those pages point at a namesake (a nawab, a film director, a list page).
  // An article counts as the player's only if it has a cricketer infobox or an ESPNcricinfo id.
  const isPlayer = (a) => Boolean(a) && !a.disambiguation && (Boolean(a.infobox) || (people.get(a.qid)?.cricinfo.length ?? 0) > 0);
  const resolve = (row) => {
    const a = row.link ? articles.get(row.link) : null;
    const { link, ...rest } = row;
    return isPlayer(a) ? { ...rest, article: a.title } : { ...rest, article: '', ...(link ? { deadLink: link } : {}) };
  };
  const resolveAll = (list) => list.map((row) => (row.replacement ? { ...resolve(row), replacement: resolve(row.replacement) } : resolve(row)));

  const byTitle = {};
  for (const a of found) {
    if (!isPlayer(a)) continue;
    const wd = a.qid ? people.get(a.qid) : null;
    byTitle[a.title] = {
      qid: a.qid,
      label: wd?.label ?? '',
      cricinfo: wd?.cricinfo ?? [],
      born: a.infobox?.born || wd?.born || '',
      countries: wd?.sportCountries?.length ? wd.sportCountries : (wd?.countries ?? []),
      ...(a.infobox ? { infobox: a.infobox } : {}),
    };
  }
  // Entities without an English article still carry a name, a birth date and a country.
  const noArticle = {};
  for (const p of people.values()) {
    if (p.title && byTitle[p.title]) continue;
    for (const id of p.cricinfo) noArticle[id] = { qid: p.qid, label: p.label, born: p.born, countries: p.sportCountries.length ? p.sportCountries : p.countries };
  }

  const sortKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  const snapshot = {
    about: 'Facts about IPL squads and players taken from English Wikipedia (CC BY-SA 4.0) and Wikidata (CC0) by scripts/data/players/fetch-wiki.mjs. Generated file: re-run the script instead of editing.',
    sources: Object.values(pages)
      .map((p) => ({ title: p.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`, revid: p.revid, timestamp: p.timestamp }))
      .sort((a, b) => a.title.localeCompare(b.title)),
    personnel: Object.fromEntries(
      Object.entries(personnel).map(([year, p]) => [year, Object.fromEntries(Object.entries(p).map(([key, list]) => [key, resolveAll(list)]))]),
    ),
    seasons: Object.fromEntries(
      Object.entries(seasons).map(([year, s]) => [year, { squad: resolveAll(s.squad), released: resolveAll(s.released) }]),
    ),
    articles: sortKeys(byTitle),
    wikidataOnly: sortKeys(noArticle),
  };
  await fsp.writeFile(OUT, stringifyRows(snapshot));
  const size = (await fsp.stat(OUT)).size;
  console.log(`Wrote ${path.relative(process.cwd(), OUT)} (${(size / 1024).toFixed(0)} KB): ${Object.keys(byTitle).length} articles, ${Object.keys(noArticle).length} Wikidata-only people`);
}

/** JSON with one record per line: small enough to commit, and a re-fetch shows up as a readable diff. */
function stringifyRows(value, depth = 0) {
  const pad = ' '.repeat(depth);
  const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x === null || typeof x !== 'object' || JSON.stringify(x).length < 400);
  if (Array.isArray(value)) {
    if (value.length === 0 || value.every((v) => v === null || typeof v !== 'object')) return JSON.stringify(value);
    return `[\n${value.map((v) => `${pad} ${isRecord(v) ? JSON.stringify(v) : stringifyRows(v, depth + 1)}`).join(',\n')}\n${pad}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const body = entries.map(([k, v]) => {
      const flat = v === null || typeof v !== 'object' || (depth >= 1 && isRecord(v));
      return `${pad} ${JSON.stringify(k)}: ${flat ? JSON.stringify(v) : stringifyRows(v, depth + 1)}`;
    });
    return `{\n${body.join(',\n')}\n${pad}}${depth === 0 ? '\n' : ''}`;
  }
  return JSON.stringify(value);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
