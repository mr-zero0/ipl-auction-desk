// Download the IPL ball-by-ball records that the player data and the match-engine
// benchmarks are built from, into .assets-cache/ipl-data/.
//
//   npm run data:fetch            (node --use-system-ca scripts/data/fetch-ipl-data.mjs)
//   npm run data:fetch -- --force (refresh, for example after a new season)
//
// Source: Cricsheet (https://cricsheet.org). Its zip downloads are blocked by the web
// filter on some networks, so the script falls back to the MIT-licensed mirror
// github.com/ritesh-ojha/IPL-DATASET, which republishes the same files.
//
// Then: npm run data (player list, ratings, profiles) and
//       node scripts/data/benchmarks.mjs (match-engine calibration figures).

import fsp from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { BlockedError, cacheDir, download, ensureDir, exists } from '../assets/lib.mjs';

const CLS = 'ipl-data';
const MIRROR = 'https://raw.githubusercontent.com/ritesh-ojha/IPL-DATASET/main';
const force = process.argv.includes('--force');

async function firstThatWorks(name, urls) {
  const cached = path.join(await cacheDir(CLS), name);
  if (!force && (await exists(cached))) {
    console.log(`  ${name}  (cached; --force to refresh)`);
    return cached;
  }
  let last;
  for (const url of urls) {
    try {
      const file = await download(url, { cls: CLS, name, force });
      console.log(`  ${name}  <-  ${new URL(url).host}`);
      return file;
    } catch (err) {
      last = err;
      console.log(`  ${name}: ${err instanceof BlockedError ? 'blocked' : 'failed'} at ${new URL(url).host} (${err.evidence || err.message})`);
    }
  }
  throw last;
}

const dir = await cacheDir(CLS);
console.log('IPL match records');
const zip = await firstThatWorks('ipl_json.zip', ['https://cricsheet.org/downloads/ipl_json.zip', `${MIRROR}/zip/ipl_json.zip`]);

console.log('Cricsheet register and mirror tables');
await firstThatWorks('people.csv', ['https://cricsheet.org/register/people.csv']);
await firstThatWorks('names.csv', ['https://cricsheet.org/register/names.csv']);
for (const [name, rel] of [
  ['Ball_By_Ball_Match_Data.csv', 'csv/Ball_By_Ball_Match_Data.csv'],
  ['Match_Info.csv', 'csv/Match_Info.csv'],
  ['2024_players_details.csv', 'csv/2024_players_details.csv'],
  ['teams_info.csv', 'csv/teams_info.csv'],
  ['LICENSE', 'LICENSE'],
]) {
  await firstThatWorks(name, [`${MIRROR}/${rel}`]);
}

const out = await ensureDir(path.join(dir, 'json'));
const entries = unzipSync(new Uint8Array(await fsp.readFile(zip)), { filter: (file) => /^[^/\\]+\.json$/.test(file.name) });
let latest = '';
let count = 0;
for (const [name, bytes] of Object.entries(entries)) {
  await fsp.writeFile(path.join(out, name), bytes);
  count += 1;
  const date = JSON.parse(Buffer.from(bytes).toString('utf8')).info?.dates?.[0] ?? '';
  if (date > latest) latest = date;
}
console.log(`${count} matches unpacked to .assets-cache/ipl-data/json (latest match ${latest})`);
