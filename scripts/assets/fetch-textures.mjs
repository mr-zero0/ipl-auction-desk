// Scanned PBR surface material sets (asset class "textures").
//
//   node --use-system-ca scripts/assets/fetch-textures.mjs
//
// Fetches CC0 scanned materials from Poly Haven and ambientCG, converts each set to
// 1024x1024 WebP maps (colour, OpenGL normal, roughness) and writes public/assets/textures/.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import sharp from 'sharp';
import {
  BlockedError, CACHE, download, ensureDir, exists, fetchJson, publicDir, writeIndex,
} from './lib.mjs';

const CLS = 'textures';
const SIZE = 1024;
const CACHE_DIR = path.join(CACHE, CLS, 'cc0');

const SETS = [
  {
    id: 'carpet',
    source: 'ambientcg',
    assetId: 'Carpet016',
    tileMeters: 2.0,
    description: 'Dark patterned hotel/ballroom carpet',
  },
  {
    id: 'stage-floor',
    source: 'polyhaven',
    assetId: 'black_painted_planks',
    tileMeters: 2.0,
    description: 'Dark painted stage deck planks',
  },
  {
    id: 'curtain',
    source: 'polyhaven',
    assetId: 'velour_velvet',
    tileMeters: 1.0,
    description: 'Velour velvet stage drape fabric',
  },
  {
    id: 'wood',
    source: 'polyhaven',
    assetId: 'american_walnut_veneer',
    tileMeters: 1.0,
    description: 'American walnut veneer for the lectern',
  },
  {
    id: 'tablecloth',
    source: 'polyhaven',
    assetId: 'rough_linen',
    tileMeters: 0.5,
    description: 'Woven linen cloth for delegation tables',
  },
  {
    id: 'fabric-chair',
    source: 'ambientcg',
    assetId: 'Fabric026',
    tileMeters: 0.4,
    description: 'Woven upholstery fabric for seating',
  },
  {
    id: 'grass',
    source: 'ambientcg',
    assetId: 'Grass004',
    tileMeters: 2.4,
    description: 'Manicured turf outfield grass',
  },
  {
    id: 'pitch',
    source: 'polyhaven',
    assetId: 'clay_floor_001',
    tileMeters: 2.0,
    description: 'Compacted dry clay cricket pitch',
  },
];

async function fetchPolyHavenSet(assetId) {
  const meta = await fetchJson(`https://api.polyhaven.com/files/${assetId}`);
  const info = await fetchJson(`https://api.polyhaven.com/info/${assetId}`).catch(() => ({}));
  const pickUrl = (keys) => {
    for (const k of keys) {
      const node = meta[k];
      if (!node) continue;
      for (const res of ['2k', '1k']) {
        const entry = node[res];
        if (!entry) continue;
        for (const fmt of ['png', 'jpg', 'jpeg']) {
          if (entry[fmt]?.url) return { url: entry[fmt].url, ext: fmt === 'jpeg' ? 'jpg' : fmt };
        }
      }
    }
    return null;
  };
  const color = pickUrl(['Diffuse', 'diff', 'Albedo']);
  const normal = pickUrl(['nor_gl', 'Normal']);
  const rough = pickUrl(['Rough', 'roughness']);
  if (!color) throw new Error(`Poly Haven ${assetId}: no diffuse map found`);

  const dl = async (entry, suffix) => {
    if (!entry) return null;
    return download(entry.url, { cls: `${CLS}/cc0`, name: `${assetId}-${suffix}.${entry.ext}` });
  };
  const [colorPath, normalPath, roughPath] = await Promise.all([
    dl(color, 'color'),
    dl(normal, 'normal'),
    dl(rough, 'rough'),
  ]);
  const authors = info?.authors ? Object.keys(info.authors).join(', ') : 'Poly Haven';
  return {
    colorPath,
    normalPath,
    roughPath,
    source: {
      name: `Poly Haven (${assetId})`,
      url: `https://polyhaven.com/a/${assetId}`,
      author: authors,
      licence: 'CC0 1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attribution: `${info?.name || assetId} by ${authors}, Poly Haven (CC0).`,
    },
  };
}

async function fetchAmbientCGSet(assetId) {
  const api = await fetchJson(`https://ambientcg.com/api/v2/full_json?id=${encodeURIComponent(assetId)}&include=downloadData`);
  const asset = api?.foundAssets?.[0];
  if (!asset) throw new Error(`ambientCG ${assetId}: not found`);
  const zipList = asset.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads || [];
  const chosen = zipList.find((d) => d.attribute === '1K-JPG')
    || zipList.find((d) => d.attribute === '1K-PNG')
    || zipList.find((d) => d.attribute === '2K-JPG')
    || zipList[0];
  if (!chosen?.downloadLink) throw new Error(`ambientCG ${assetId}: no zip download`);

  const zipPath = await download(chosen.downloadLink, { cls: `${CLS}/cc0`, name: `${assetId}-${chosen.attribute}.zip` });
  const unzipDir = path.join(CACHE_DIR, `${assetId}-files`);
  if (!(await exists(unzipDir))) {
    await ensureDir(unzipDir);
    const files = unzipSync(new Uint8Array(await fsp.readFile(zipPath)));
    for (const [name, data] of Object.entries(files)) {
      const base = path.basename(name);
      if (!base || name.endsWith('/')) continue;
      await fsp.writeFile(path.join(unzipDir, base), data);
    }
  }
  const names = await fsp.readdir(unzipDir);
  const find = (re) => {
    const hit = names.find((n) => re.test(n));
    return hit ? path.join(unzipDir, hit) : null;
  };
  const colorPath = find(/_Color\.(jpg|jpeg|png)$/i);
  const normalPath = find(/_NormalGL\.(jpg|jpeg|png)$/i) || find(/_NormalDX\.(jpg|jpeg|png)$/i);
  const roughPath = find(/_Roughness\.(jpg|jpeg|png)$/i);
  if (!colorPath) throw new Error(`ambientCG ${assetId}: no Color map in archive`);
  return {
    colorPath,
    normalPath,
    roughPath,
    source: {
      name: `ambientCG (${assetId})`,
      url: `https://ambientcg.com/view?id=${assetId}`,
      author: 'Lennart Demes (ambientCG)',
      licence: 'CC0 1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attribution: `${assetId} by Lennart Demes, ambientCG (CC0).`,
    },
  };
}

async function writeWebp(src, dest, { quality, isData }) {
  let img = sharp(src).resize(SIZE, SIZE, { fit: 'cover', kernel: 'lanczos3' });
  if (isData) img = img.toColourspace('b-w');
  await img.webp({ quality, effort: 5, smartSubsample: !isData }).toFile(dest);
}

async function main() {
  const out = await publicDir(CLS);
  await ensureDir(CACHE_DIR);
  const items = [];
  const blocked = [];

  for (const spec of SETS) {
    process.stdout.write(`  ${spec.id.padEnd(14)} `);
    try {
      const got = spec.source === 'polyhaven'
        ? await fetchPolyHavenSet(spec.assetId)
        : await fetchAmbientCGSet(spec.assetId);

      const files = {};
      const colorName = `${spec.id}-color.webp`;
      await writeWebp(got.colorPath, path.join(out, colorName), { quality: 86, isData: false });
      files.color = `${CLS}/${colorName}`;

      if (got.normalPath) {
        const normalName = `${spec.id}-normal.webp`;
        await sharp(got.normalPath).resize(SIZE, SIZE, { fit: 'cover', kernel: 'lanczos3' }).webp({ quality: 92, effort: 5 }).toFile(path.join(out, normalName));
        files.normal = `${CLS}/${normalName}`;
      }
      if (got.roughPath) {
        const roughName = `${spec.id}-roughness.webp`;
        await writeWebp(got.roughPath, path.join(out, roughName), { quality: 84, isData: true });
        files.roughness = `${CLS}/${roughName}`;
      }

      items.push({
        id: spec.id,
        kind: 'pbr',
        files,
        source: got.source,
        meta: {
          name: spec.description,
          tileMeters: spec.tileMeters,
          tileMetres: spec.tileMeters,
          size: SIZE,
        },
      });
      console.log(`OK (${spec.source}:${spec.assetId}, ${Object.keys(files).join('+')})`);
    } catch (err) {
      if (err instanceof BlockedError) {
        blocked.push({
          what: `PBR material "${spec.id}" (${spec.source}:${spec.assetId})`,
          url: err.url,
          evidence: err.evidence,
          impact: `Surface "${spec.id}" falls back to a procedural colour/material.`,
          fix: 'Re-run npm run assets -- textures on an open network.',
        });
      }
      console.log(`FAIL: ${err.message}`);
    }
  }

  await writeIndex(CLS, {
    generatedBy: 'scripts/assets/fetch-textures.mjs',
    items,
    blocked,
    notes: ['All textures are CC0 1.0 scanned PBR sets from Poly Haven and ambientCG, optimised to 1024 px WebP.'],
  });
  console.log(`textures: ${items.length}/${SETS.length} shipped, ${blocked.length} blocked`);
  if (items.length === 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
