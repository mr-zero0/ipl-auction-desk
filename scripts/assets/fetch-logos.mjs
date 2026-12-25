// Team badges (class "logos").
//
// Real franchise logos are trademarks: nothing is downloaded here. The app draws its
// own crest for every team (src/lib/crest.ts). If you hold a licence for official
// artwork, drop one file per team into
//
//   assets-dropin/logos/<teamId>.svg | .png | .webp
//
// (team ids: csk mi rcb kkr rr srh gt lsg dc pbks) and run
//
//   node scripts/assets/fetch-logos.mjs && node scripts/assets/build-manifest.mjs
//
// The file is copied to public/assets/logos and replaces the drawn crest everywhere:
// team chips, table flags in the hall, the LED wall and the season screens.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { ROOT, exists, publicDir, writeIndex } from './lib.mjs';

const TEAM_IDS = ['csk', 'mi', 'rcb', 'kkr', 'rr', 'srh', 'gt', 'lsg', 'dc', 'pbks'];
const EXTRA_LOGOS = [{ id: 'ipl', kind: 'league-logo', meta: { competition: 'ipl', name: 'Indian Premier League' } }];
const DROP_IN = path.join(ROOT, 'assets-dropin', 'logos');

const out = await publicDir('logos');
const items = [];
for (const entry of [...EXTRA_LOGOS, ...TEAM_IDS.map((id) => ({ id, kind: 'team-logo', meta: { teamId: id } }))]) {
  for (const ext of ['svg', 'webp', 'png']) {
    const src = path.join(DROP_IN, `${entry.id}.${ext}`);
    if (!(await exists(src))) continue;
    const file = `${entry.id}.${ext}`;
    await fsp.copyFile(src, path.join(out, file));
    items.push({
      id: entry.id,
      kind: entry.kind,
      files: { img: `logos/${file}` },
      source: {
        name: 'FootyLogos (supplied by the owner)',
        url: 'https://www.footylogos.com/competition/indian-premier-league',
        licence: 'Supplied by the owner (trademarked; not redistributable)',
      },
      meta: entry.meta,
    });
    break;
  }
}

const missing = TEAM_IDS.filter((id) => !items.some((item) => item.id === id));
await writeIndex('logos', {
  generatedBy: 'scripts/assets/fetch-logos.mjs',
  items,
  blocked: missing.length
    ? [
        {
          what: `Official franchise logos (${missing.join(', ')})`,
          url: 'https://www.iplt20.com/teams',
          evidence: 'Trademarked artwork; the copies on Wikipedia are non-free (fair use) and may not be redistributed.',
          impact: 'Team chips, table flags, the LED wall and the season screens show an original crest drawn from the team colours instead of the real badge.',
          fix: 'Obtain a licence (or use them privately at your own responsibility), save one file per team, then run: node scripts/assets/fetch-logos.mjs && node scripts/assets/build-manifest.mjs',
          dropIn: 'assets-dropin/logos/<teamId>.svg|png|webp',
        },
      ]
    : [],
  notes: ['Nothing is downloaded by this script.'],
});
console.log(`logos: ${items.length} supplied, ${missing.length} drawn by the app`);
