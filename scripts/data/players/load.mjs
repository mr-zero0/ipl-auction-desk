// Reads the raw IPL data set from .assets-cache/ipl-data (see docs/spec-hyper-realism.md, section 5).
//
// Source: Cricsheet (https://cricsheet.org), ball-by-ball match data and the people register,
// as redistributed by github.com/ritesh-ojha/IPL-DATASET (MIT). Cricsheet publishes its JSON
// match data and registers under the Open Data Commons Attribution License 1.0
// (https://cricsheet.org/licensing/, http://opendatacommons.org/licenses/by/1.0/): free to
// share, create and adapt as long as Cricsheet is attributed.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseCsvObjects } from './csv.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const RAW_DIR = path.join(ROOT, '.assets-cache', 'ipl-data');

export const DATA_SOURCE = {
  name: 'Cricsheet ball-by-ball IPL data and people register',
  url: 'https://cricsheet.org/downloads/',
  via: 'https://github.com/ritesh-ojha/IPL-DATASET (MIT)',
  licence: 'ODC-BY-1.0',
  licenceUrl: 'https://cricsheet.org/licensing/',
  attribution: 'Ball-by-ball data and player register by Cricsheet (cricsheet.org), Open Data Commons Attribution License 1.0.',
};

function requireRaw(file) {
  const abs = path.join(RAW_DIR, file);
  if (!fs.existsSync(abs)) {
    throw new Error(
      `Missing ${path.relative(ROOT, abs)}. The raw IPL data set (Cricsheet via github.com/ritesh-ojha/IPL-DATASET) ` +
        'must be unpacked into .assets-cache/ipl-data before players can be rebuilt.',
    );
  }
  return abs;
}

/** Every match file, oldest first, so that "latest name" and "last team" come out right. */
export async function* readMatches() {
  const dir = requireRaw('json');
  const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
  const matches = [];
  for (const file of files) {
    const match = JSON.parse(await fsp.readFile(path.join(dir, file), 'utf8'));
    match.id = file.replace(/\.json$/, '');
    matches.push(match);
  }
  matches.sort((a, b) => {
    const da = String(a.info.dates[0]);
    const db = String(b.info.dates[0]);
    return da < db ? -1 : da > db ? 1 : Number(a.id) - Number(b.id);
  });
  yield* matches;
}

/** Cricsheet people register: identifier -> { name, uniqueName, cricinfo }. */
export async function readRegister() {
  const rows = parseCsvObjects(await fsp.readFile(requireRaw('people.csv'), 'utf8'));
  /** @type {Map<string, { id: string, name: string, uniqueName: string, cricinfo: string }>} */
  const people = new Map();
  for (const r of rows) {
    people.set(r.identifier, { id: r.identifier, name: r.name, uniqueName: r.unique_name, cricinfo: r.key_cricinfo || r.key_cricinfo_2 || '' });
  }
  return people;
}

/** Alternative spellings Cricsheet has seen for each identifier (often the full name). */
export async function readAlternateNames() {
  const rows = parseCsvObjects(await fsp.readFile(requireRaw('names.csv'), 'utf8'));
  /** @type {Map<string, string[]>} */
  const names = new Map();
  for (const r of rows) {
    const list = names.get(r.identifier) ?? [];
    list.push(r.name);
    names.set(r.identifier, list);
  }
  return names;
}

const isoDate = (dmy) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dmy.trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
};

/**
 * 2024_players_details.csv keyed by ESPNcricinfo player id: full name, date of birth and
 * styles for the 2024 squads. The `imgUrl` column is deliberately never read: those
 * images are not freely licensed.
 */
export async function readPlayerDetails2024() {
  const rows = parseCsvObjects(await fsp.readFile(requireRaw('2024_players_details.csv'), 'utf8'));
  /** @type {Map<string, { name: string, longName: string, born: string, batting: string, bowling: string }>} */
  const details = new Map();
  for (const r of rows) {
    const cricinfo = /-(\d+)\/?$/.exec(r.espn_url ?? '')?.[1];
    if (!cricinfo) continue;
    const clean = (v) => (v && !/^na$/i.test(v.trim()) ? v.trim() : '');
    details.set(cricinfo, {
      name: r.Name,
      longName: r.longName.trim(),
      born: isoDate(r.dob ?? ''),
      batting: clean(r.longBattingStyles),
      bowling: clean(r.longBowlingStyles),
    });
  }
  return details;
}
