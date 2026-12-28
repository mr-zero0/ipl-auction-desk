// Freely licensed player portraits and IPL home ground photographs (asset class "photos").
//
//   node --use-system-ca scripts/assets/fetch-photos.mjs
//
// Sources (strictly free licences only: CC0, Public Domain, CC BY, CC BY-SA):
//   1. Owner drop-ins: assets-dropin/photos/players/<key>.(jpg|png|webp)
//                      assets-dropin/photos/venues/<slug>.(jpg|png|webp)
//   2. English Wikipedia pageimages + Wikimedia Commons API imageinfo (verifying free licence!)
//
// Flags:
//   --dropin-only    process only owner drop-ins (works for any player key, even if absent from
//                    player-links.json) and preserve all existing portraits in index.json.
//   --missing-only   preserve existing portraits (including curated crops and non-links entries),
//                    apply any owner drop-ins, and probe free sources only for missing players.
//
// Never uses ESPNcricinfo / IPL / BCCI images or Wikipedia fair-use files.

import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  BlockedError, ROOT, USER_AGENT, download, ensureDir, exists, publicDir, writeIndex,
} from './lib.mjs';

const CLS = 'photos';
const DROPIN_PLAYERS = path.join(ROOT, 'assets-dropin', 'photos', 'players');
const DROPIN_VENUES = path.join(ROOT, 'assets-dropin', 'photos', 'venues');

const VENUES = [
  { slug: 'ma-chidambaram-stadium', wiki: 'M. A. Chidambaram Stadium', query: 'M. A. Chidambaram Stadium Chennai cricket' },
  { slug: 'wankhede-stadium', wiki: 'Wankhede Stadium', query: 'Wankhede Stadium Mumbai cricket' },
  { slug: 'm-chinnaswamy-stadium', wiki: 'M. Chinnaswamy Stadium', query: 'M. Chinnaswamy Stadium Bengaluru' },
  { slug: 'eden-gardens', wiki: 'Eden Gardens', query: 'Eden Gardens Kolkata cricket stadium' },
  { slug: 'sawai-mansingh-stadium', wiki: 'Sawai Mansingh Stadium', query: 'Sawai Mansingh Stadium Jaipur' },
  { slug: 'rajiv-gandhi-international-stadium', wiki: 'Rajiv Gandhi International Cricket Stadium', query: 'Rajiv Gandhi International Cricket Stadium Hyderabad' },
  { slug: 'narendra-modi-stadium', wiki: 'Narendra Modi Stadium', query: 'Narendra Modi Stadium Ahmedabad' },
  { slug: 'ekana-cricket-stadium', wiki: 'Bharat Ratna Shri Atal Bihari Vajpayee Ekana Cricket Stadium', query: 'Ekana Cricket Stadium Lucknow' },
  { slug: 'arun-jaitley-stadium', wiki: 'Arun Jaitley Cricket Stadium', query: 'Arun Jaitley Stadium Delhi cricket' },
  { slug: 'maharaja-yadavindra-singh-stadium', wiki: 'Maharaja Yadavindra Singh International Cricket Stadium', query: 'Maharaja Yadavindra Singh Cricket Stadium Mullanpur' },
];

const FREE_LICENCE_RE = /^(cc0|cc[- ]?zero|cc[- ]?by([- ]?sa)?(\s+\d(\.\d)?)?|public\s*domain|pd([ -]|$)|gfdl|godl([- ]india)?|attribution)/i;
const BAD_LICENCE_RE = /non[- ]?free|fair\s*use|\bnc\b|\bnd\b|no\s*deriv|non[- ]?commercial|copyrighted|all\s+rights\s+reserved/i;
const BAD_TITLE_RE = /(flag|logo|icon|map|coat[_ ]of[_ ]arms|signature|autograph|emblem|seal|jersey|shirt|badge|diagram|stadium|ground|pitch|seating|locator|trophy|cup|poster|collage|cartoon|drawing|illustration|vector|chart|graph|scorecard|ticket|wallpaper|\.svg$|\.gif$)/i;
const OPENVERSE_FREE = new Set(['cc0', 'pdm', 'by', 'by-sa']);
const OPENVERSE_BAD_RE = /\b(logo|flag|icon|stadium|ground|pitch|crowd|cartoon|drawing|illustration|vector|meme|shirt|jersey|signature|autograph|wallpaper|trophy|poster|infographic|ticket|collage|vs\.?|match\s+scorecard|stamp|coin|car|bus|building|hotel|book|cover|newspaper)\b/i;
const ONLY_MISSING = process.argv.includes('--missing-only');
const DROPIN_ONLY = process.argv.includes('--dropin-only');
const PRESERVE_EXISTING = ONLY_MISSING || DROPIN_ONLY;

const keySlug = (v) => String(v ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

async function listDropIns(dir) {
  const out = new Map();
  const files = await fsp.readdir(dir).catch(() => []);
  for (const file of files.sort()) {
    const ext = path.extname(file).toLowerCase();
    if (!['.webp', '.jpg', '.jpeg', '.png'].includes(ext)) continue;
    const key = path.basename(file, ext);
    if (!out.has(key)) out.set(key, path.join(dir, file));
  }
  return out;
}

function titleFromKey(key) {
  return key.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

const normTitle = (s) => String(s ?? '').replace(/_/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stripHtml = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function isFreeLicence(shortName) {
  const s = stripHtml(shortName);
  if (!s) return false;
  if (BAD_LICENCE_RE.test(s)) return false;
  return FREE_LICENCE_RE.test(s);
}

async function fetchJsonSafe(url, tries = 4) {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 429 || res.status === 503) {
      await sleep(2500 * attempt);
      continue;
    }
    if (res.status === 403 || res.status === 401) throw new BlockedError(url, `HTTP ${res.status}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (/too many requests/i.test(text)) {
      await sleep(3000 * attempt);
      continue;
    }
    return JSON.parse(text);
  }
  throw new Error(`Rate limited for ${url}`);
}

async function findDropIn(dir, key) {
  for (const ext of ['webp', 'jpg', 'jpeg', 'png']) {
    const p = path.join(dir, `${key}.${ext}`);
    if (await exists(p)) return p;
  }
  return null;
}

/** Query Commons imageinfo for exact File: titles and return free-licensed high-res image metadata. */
async function commonsImageInfo(fileTitles, thumbWidth = 960) {
  const clean = [...new Set(fileTitles.map(normTitle).filter((t) => t && !BAD_TITLE_RE.test(t)))];
  if (!clean.length) return {};
  const url = `https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=${thumbWidth}&titles=${encodeURIComponent(clean.join('|'))}&format=json`;
  const data = await fetchJsonSafe(url);
  const out = {};
  for (const page of Object.values(data.query?.pages || {})) {
    const info = page.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) continue;
    const title = normTitle(page.title);
    if (title && BAD_TITLE_RE.test(title)) continue;
    const ext = info.extmetadata || {};
    const licence = stripHtml(ext.LicenseShortName?.value || '');
    if (!isFreeLicence(licence)) continue;
    const imgUrl = info.thumburl || info.url;
    if (!imgUrl) continue;
    const author = stripHtml(ext.Artist?.value || '') || 'Wikimedia Commons contributor';
    const licenceUrl = stripHtml(ext.LicenseUrl?.value || '') || undefined;
    out[title] = {
      title,
      url: imgUrl,
      pageUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      width: info.thumbwidth || info.width,
      height: info.thumbheight || info.height,
      source: {
        name: 'Wikimedia Commons',
        url: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
        author: author.slice(0, 120),
        licence,
        licenceUrl,
        attribution: `${author.slice(0, 80)}, ${licence}, via Wikimedia Commons`,
      },
    };
  }
  return out;
}

/** Batch English Wikipedia pageimages to get primary File: names for up to 40 titles per request. */
async function wikipediaPageImages(titles) {
  const map = {};
  for (let i = 0; i < titles.length; i += 40) {
    const batch = titles.slice(i, i + 40);
    const url = `https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=pageimages&piprop=name|original&titles=${encodeURIComponent(batch.join('|'))}&format=json`;
    const data = await fetchJsonSafe(url);
    const norm = new Map();
    for (const r of data.query?.normalized || []) norm.set(r.from, r.to);
    const redir = new Map();
    for (const r of data.query?.redirects || []) redir.set(r.from, r.to);
    const byTitle = new Map();
    for (const p of Object.values(data.query?.pages || {})) {
      if (p.pageimage && !BAD_TITLE_RE.test(p.pageimage)) {
        byTitle.set(p.title, normTitle(`File:${p.pageimage}`));
      }
    }
    for (const orig of batch) {
      let t = norm.get(orig) || orig;
      t = redir.get(t) || t;
      const file = byTitle.get(t);
      if (file) map[orig] = file;
    }
    await sleep(350);
  }
  return map;
}

/** Query Wikidata P18 images via English Wikipedia wikibase_item pageprops. */
async function wikidataP18Files(titles) {
  const titleToQ = {};
  for (let i = 0; i < titles.length; i += 40) {
    const batch = titles.slice(i, i + 40);
    const url = `https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=pageprops&ppprop=wikibase_item&titles=${encodeURIComponent(batch.join('|'))}&format=json`;
    const data = await fetchJsonSafe(url).catch(() => null);
    if (!data) continue;
    const norm = new Map((data.query?.normalized || []).map((r) => [r.from, r.to]));
    const redir = new Map((data.query?.redirects || []).map((r) => [r.from, r.to]));
    const byTitle = new Map();
    for (const p of Object.values(data.query?.pages || {})) {
      if (p.pageprops?.wikibase_item) byTitle.set(p.title, p.pageprops.wikibase_item);
    }
    for (const orig of batch) {
      let t = norm.get(orig) || orig;
      t = redir.get(t) || t;
      const q = byTitle.get(t);
      if (q) titleToQ[orig] = q;
    }
    await sleep(300);
  }
  const qids = [...new Set(Object.values(titleToQ))];
  const qToFile = {};
  for (let i = 0; i < qids.length; i += 40) {
    const batch = qids.slice(i, i + 40);
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(batch.join('|'))}&props=claims&format=json`;
    const data = await fetchJsonSafe(url).catch(() => null);
    if (!data) continue;
    for (const [q, ent] of Object.entries(data.entities || {})) {
      const val = ent.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if (typeof val === 'string' && !BAD_TITLE_RE.test(val)) qToFile[q] = normTitle(`File:${val}`);
    }
    await sleep(300);
  }
  const out = {};
  for (const [t, q] of Object.entries(titleToQ)) {
    if (qToFile[q]) out[t] = qToFile[q];
  }
  return out;
}

/** Collect candidate non-icon image filenames directly from English Wikipedia articles that mention the player's surname. */
async function wikipediaArticleImages(entries) {
  const byWiki = new Map();
  for (const [key, e] of entries) {
    if (e.wikipedia) byWiki.set(e.wikipedia, { key, name: e.name });
  }
  const titles = [...byWiki.keys()];
  const out = {};
  for (let i = 0; i < titles.length; i += 20) {
    const batch = titles.slice(i, i + 20);
    const url = `https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=images&imlimit=40&titles=${encodeURIComponent(batch.join('|'))}&format=json`;
    const data = await fetchJsonSafe(url).catch(() => null);
    if (!data) continue;
    const norm = new Map((data.query?.normalized || []).map((r) => [r.from, r.to]));
    const redir = new Map((data.query?.redirects || []).map((r) => [r.from, r.to]));
    const byTitle = new Map();
    for (const p of Object.values(data.query?.pages || {})) {
      if (Array.isArray(p.images)) byTitle.set(p.title, p.images.map((im) => normTitle(im.title)));
    }
    for (const orig of batch) {
      let t = norm.get(orig) || orig;
      t = redir.get(t) || t;
      const imgs = byTitle.get(t) || [];
      const info = byWiki.get(orig);
      if (!info) continue;
      const tokens = info.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
      const last = tokens[tokens.length - 1] || '';
      const first = tokens[0] || '';
      if (!last) continue;
      const candidates = imgs.filter((fn) => {
        const lower = fn.toLowerCase();
        if (!/\.(jpe?g|png|webp)$/.test(lower)) return false;
        if (BAD_TITLE_RE.test(lower)) return false;
        if (/(commons-logo|cricketball|medal|pmo|narendra|modi|team|squad|group|family|run_?out)/i.test(lower)) {
          // Allow PMO/run-out photos ONLY if no solo portrait is found later; mark lower score.
          return lower.includes(last);
        }
        return lower.includes(last);
      });
      candidates.sort((a, b) => {
        const score = (fn) => {
          const l = fn.toLowerCase();
          return (first && l.includes(first) ? 10 : 0) + (/cropped|portrait|headshot/i.test(l) ? 4 : 0) - (/family|modi|run out|group|squad|team|celebrat/i.test(l) ? 6 : 0) - fn.length / 40;
        };
        return score(b) - score(a);
      });
      if (candidates[0]) out[orig] = candidates[0];
    }
    await sleep(300);
  }
  return out;
}

/** Search Openverse for strictly free-licensed (CC0 / PDM / CC BY / CC BY-SA) real photos of a player. */
async function searchOpenversePlayer(name) {
  const cleanName = name.replace(/\s+/g, ' ').trim();
  const tokens = cleanName.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
  if (tokens.length < 2) return null;
  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(`${cleanName} cricket`)}&license_type=commercial,modification&page_size=10`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res || !res.ok) return null;
  const data = await res.json().catch(() => null);
  const results = Array.isArray(data?.results) ? data.results : [];
  const scored = [];
  for (const r of results) {
    const lic = String(r.license || '').toLowerCase();
    if (!OPENVERSE_FREE.has(lic)) continue;
    const title = String(r.title || '').trim();
    const tags = Array.isArray(r.tags) ? r.tags.map((t) => String(t.name || '').toLowerCase()).join(' ') : '';
    const hay = `${title.toLowerCase()} ${tags}`;
    if (OPENVERSE_BAD_RE.test(title)) continue;
    const hasFirst = title.toLowerCase().includes(first);
    const hasLast = title.toLowerCase().includes(last);
    const cricketCtx = /(cricket|ipl|t20|odi|test match|batsman|batter|bowler|wicketkeeper|bcci|icc|stadium)/i.test(hay);
    // Strict identity guard: require full name in title, OR surname + cricket context.
    if (!((hasFirst && hasLast) || (hasLast && cricketCtx))) continue;
    if (r.width && r.height) {
      if (r.width < 280 || r.height < 280) continue;
      const ratio = r.width / r.height;
      if (ratio < 0.42 || ratio > 2.15) continue;
    }
    const dlUrl = r.url;
    if (!dlUrl || !/^https:\/\//i.test(dlUrl)) continue;
    const srcName = r.source === 'wikimedia' ? 'Wikimedia Commons' : r.source === 'flickr' ? 'Flickr' : (r.source || 'Openverse');
    const licLabel = lic === 'cc0' ? 'CC0 1.0' : lic === 'pdm' ? 'Public Domain' : `CC ${lic.toUpperCase()} ${r.license_version || ''}`.trim();
    const author = String(r.creator || srcName).slice(0, 100);
    const score = (hasFirst && hasLast ? 20 : 0) + (r.source === 'wikimedia' ? 8 : 2) + (cricketCtx ? 5 : 0) + ((r.width && r.height && r.height >= r.width) ? 4 : 0) - (/group|squad|team|modi|family|run out|match/i.test(title) ? 8 : 0);
    scored.push({
      score,
      url: dlUrl,
      source: {
        name: srcName,
        url: r.foreign_landing_url || dlUrl,
        author,
        licence: licLabel,
        licenceUrl: r.license_url || undefined,
        attribution: `${author}, ${licLabel}, via ${srcName}`,
      },
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

/** Search Wikimedia Commons directly for a better photo (venues or fallback players). */
async function searchCommonsPhoto(query, thumbWidth, preferLandscape = false) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=${thumbWidth}&format=json`;
  const data = await fetchJsonSafe(url);
  const candidates = [];
  for (const page of Object.values(data.query?.pages || {})) {
    const info = page.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) continue;
    if (!page.title || BAD_TITLE_RE.test(page.title)) continue;
    if (info.width < 400 || info.height < 300) continue;
    const ext = info.extmetadata || {};
    const licence = stripHtml(ext.LicenseShortName?.value || '');
    if (!isFreeLicence(licence)) continue;
    const ratio = info.width / Math.max(1, info.height);
    if (preferLandscape && ratio < 1.15) continue;
    const score = (preferLandscape ? Math.abs(ratio - 1.6) * -10 : Math.abs(ratio - 0.8) * -10) + Math.min(info.width, 2000) / 500;
    const author = stripHtml(ext.Artist?.value || '') || 'Wikimedia Commons contributor';
    candidates.push({
      score,
      url: info.thumburl || info.url,
      source: {
        name: 'Wikimedia Commons',
        url: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
        author: author.slice(0, 120),
        licence,
        licenceUrl: stripHtml(ext.LicenseUrl?.value || '') || undefined,
        attribution: `${author.slice(0, 80)}, ${licence}, via Wikimedia Commons`,
      },
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

async function savePortrait(src, dest) {
  await sharp(src)
    .rotate()
    .resize(480, 600, { fit: 'cover', position: 'top' })
    .webp({ quality: 86, effort: 4 })
    .toFile(dest);
}

async function saveLandscape(src, dest) {
  await sharp(src)
    .rotate()
    .resize(1280, 720, { fit: 'cover', position: 'centre' })
    .webp({ quality: 84, effort: 4 })
    .toFile(dest);
}

async function main() {
  const outRoot = await publicDir(CLS);
  const playersOut = await ensureDir(path.join(outRoot, 'players'));
  const venuesOut = await ensureDir(path.join(outRoot, 'venues'));

  const links = JSON.parse(await fsp.readFile(path.join(ROOT, 'src', 'data', 'player-links.json'), 'utf8'));
  const existingIndex = PRESERVE_EXISTING
    ? await fsp.readFile(path.join(outRoot, 'index.json'), 'utf8').then((t) => JSON.parse(t), () => null)
    : null;
  const existingById = new Map((existingIndex?.items || []).map((item) => [item.id, item]));
  const dropInPlayers = await listDropIns(DROPIN_PLAYERS);
  const dropInVenues = await listDropIns(DROPIN_VENUES);
  const items = [];
  const blocked = [];
  const missingPlayers = [];
  const missingVenues = [];

  // ------------------------------------------------------------------ venues
  if (PRESERVE_EXISTING) {
    for (const v of VENUES) {
      const dest = path.join(venuesOut, `${v.slug}.webp`);
      const drop = dropInVenues.get(v.slug);
      if (drop) {
        await saveLandscape(drop, dest);
        items.push({
          id: `venue/${v.slug}`,
          kind: 'venue',
          files: { img: `${CLS}/venues/${v.slug}.webp` },
          source: { name: 'Supplied by the owner', url: `assets-dropin/photos/venues/${path.basename(drop)}`, licence: 'Supplied by the owner' },
          meta: { name: v.wiki },
        });
        console.log(`  venue ${v.slug.padEnd(36)} OK (owner drop-in)`);
        continue;
      }
      const prev = existingById.get(`venue/${v.slug}`);
      if (prev && (await exists(dest))) {
        items.push(prev);
      } else {
        missingVenues.push(v.slug);
      }
    }
    console.log(`Venues: ${items.length}/${VENUES.length} ready (${DROPIN_ONLY ? '--dropin-only' : '--missing-only'}).`);
  } else {
  console.log('Fetching 10 IPL home ground photos...');
  const venuePageFiles = await wikipediaPageImages(VENUES.map((v) => v.wiki)).catch((err) => {
    if (err instanceof BlockedError) blocked.push({ what: 'Wikipedia venue lookup', url: err.url, evidence: err.evidence, impact: 'Venues use fallback gradients.', fix: 'Re-run npm run assets -- photos on an open network.' });
    return {};
  });
  const venueInfos = await commonsImageInfo(Object.values(venuePageFiles), 1280).catch((err) => {
    console.log(`  venue info error: ${err.message}`);
    return {};
  });

  for (const v of VENUES) {
    const dest = path.join(venuesOut, `${v.slug}.webp`);
    try {
      const drop = await findDropIn(DROPIN_VENUES, v.slug);
      if (drop) {
        await saveLandscape(drop, dest);
        items.push({
          id: `venue/${v.slug}`,
          kind: 'venue',
          files: { img: `${CLS}/venues/${v.slug}.webp` },
          source: { name: 'Supplied by the owner', url: `assets-dropin/photos/venues/${path.basename(drop)}`, licence: 'Supplied by the owner' },
          meta: { name: v.wiki },
        });
        console.log(`  venue ${v.slug.padEnd(36)} OK (owner drop-in)`);
        continue;
      }
      let picked = venueInfos[venuePageFiles[v.wiki]] || null;
      if (!picked || (picked.width / Math.max(1, picked.height)) < 1.15) {
        const searched = await searchCommonsPhoto(v.query, 1280, true).catch(() => null);
        if (searched) picked = searched;
        await sleep(220);
      }
      if (!picked) {
        missingVenues.push(v.slug);
        console.log(`  venue ${v.slug.padEnd(36)} MISSING`);
        continue;
      }
      const raw = await download(picked.url, { cls: `${CLS}/raw-venues`, name: `${v.slug}.img` });
      await saveLandscape(raw, dest);
      items.push({
        id: `venue/${v.slug}`,
        kind: 'venue',
        files: { img: `${CLS}/venues/${v.slug}.webp` },
        source: picked.source,
        meta: { name: v.wiki },
      });
      console.log(`  venue ${v.slug.padEnd(36)} OK (${picked.source.licence})`);
    } catch (err) {
      missingVenues.push(v.slug);
      console.log(`  venue ${v.slug.padEnd(36)} FAIL (${err.message})`);
    }
  }
  }

  // ------------------------------------------------------------------ players
  // Include player-links.json plus any preserved existing players or owner drop-ins (covers players absent from player-links.json).
  const entriesByKey = new Map(Object.entries(links));
  if (PRESERVE_EXISTING) {
    for (const item of existingById.values()) {
      if (item.kind !== 'player') continue;
      const key = item.id.replace(/^player\//, '');
      if (!entriesByKey.has(key)) entriesByKey.set(key, { name: item.meta?.name || titleFromKey(key) });
    }
  }
  for (const key of dropInPlayers.keys()) {
    if (!entriesByKey.has(key)) entriesByKey.set(key, { name: titleFromKey(key) });
  }
  const entries = [...entriesByKey.entries()];
  const handledKeys = new Set();

  if (PRESERVE_EXISTING) {
    for (const [key, entry] of entries) {
      const dest = path.join(playersOut, `${key}.webp`);
      const drop = dropInPlayers.get(key);
      if (drop) {
        await savePortrait(drop, dest);
        items.push({
          id: `player/${key}`,
          kind: 'player',
          files: { img: `${CLS}/players/${key}.webp` },
          source: { name: 'Supplied by the owner', url: `assets-dropin/photos/players/${path.basename(drop)}`, licence: 'Supplied by the owner' },
          meta: { name: entry.name },
        });
        handledKeys.add(key);
        console.log(`  player ${key.padEnd(28)} OK (owner drop-in)`);
        continue;
      }
      const prev = existingById.get(`player/${key}`);
      if (prev && prev.files?.img && (await exists(dest))) {
        items.push(prev);
        handledKeys.add(key);
      }
    }
  }

  const needEntries = DROPIN_ONLY ? [] : entries.filter(([key]) => !handledKeys.has(key));
  if (DROPIN_ONLY) {
    console.log(`Players: ${handledKeys.size} ready (${dropInPlayers.size} drop-in(s) processed, --dropin-only).`);
  } else if (ONLY_MISSING) {
    console.log(`Players: reusing ${handledKeys.size} existing/drop-in portraits; checking ${needEntries.length} missing via Wikidata P18 + Wikipedia images + Openverse...`);
  } else {
    console.log(`Fetching portraits for ${entries.length} players (Wikipedia + Wikidata + Openverse + drop-ins)...`);
  }

  const withWiki = needEntries.filter(([, v]) => v.wikipedia).map(([, v]) => v.wikipedia);
  const pageFileMap = withWiki.length
    ? await wikipediaPageImages(withWiki).catch((err) => {
      if (err instanceof BlockedError) blocked.push({ what: 'Wikipedia player lookup', url: err.url, evidence: err.evidence, impact: 'Players show silhouettes.', fix: 'Re-run npm run assets -- photos on an open network.' });
      return {};
    })
    : {};
  const missingAfterPage = needEntries.filter(([, v]) => v.wikipedia && !pageFileMap[v.wikipedia]);
  const wdMap = missingAfterPage.length ? await wikidataP18Files(missingAfterPage.map(([, v]) => v.wikipedia)).catch(() => ({})) : {};
  const missingAfterWd = missingAfterPage.filter(([, v]) => !wdMap[v.wikipedia]);
  const articleImgMap = missingAfterWd.length ? await wikipediaArticleImages(missingAfterWd).catch(() => ({})) : {};
  const combinedFileMap = { ...articleImgMap, ...wdMap, ...pageFileMap };

  const allFileTitles = [...new Set(Object.values(combinedFileMap))];
  if (!DROPIN_ONLY) console.log(`  found ${Object.keys(pageFileMap).length} pageimages, ${Object.keys(wdMap).length} Wikidata P18, ${Object.keys(articleImgMap).length} in-article images; verifying free licences...`);
  const fileInfoMap = {};
  for (let i = 0; i < allFileTitles.length; i += 40) {
    const batch = allFileTitles.slice(i, i + 40);
    Object.assign(fileInfoMap, await commonsImageInfo(batch, 640).catch((err) => {
      console.log(`  player info batch error: ${err.message}`);
      return {};
    }));
    await sleep(450);
  }
  if (!DROPIN_ONLY) console.log(`  verified ${Object.keys(fileInfoMap).length} free-licensed Commons portraits.`);

  let okCount = items.filter((i) => i.kind === 'player').length;
  let newCount = 0;
  let idx = 0;
  const queue = [...needEntries];
  async function worker() {
    while (queue.length) {
      const [key, entry] = queue.shift();
      idx += 1;
      const dest = path.join(playersOut, `${key}.webp`);
      try {
        const drop = await findDropIn(DROPIN_PLAYERS, key);
        if (drop) {
          await savePortrait(drop, dest);
          items.push({
            id: `player/${key}`,
            kind: 'player',
            files: { img: `${CLS}/players/${key}.webp` },
            source: { name: 'Supplied by the owner', url: `assets-dropin/photos/players/${path.basename(drop)}`, licence: 'Supplied by the owner' },
            meta: { name: entry.name },
          });
          okCount += 1;
          newCount += 1;
          continue;
        }

        const fileTitle = entry.wikipedia ? combinedFileMap[entry.wikipedia] : null;
        let picked = fileTitle ? fileInfoMap[fileTitle] : null;
        if (!picked) {
          picked = await searchOpenversePlayer(entry.name).catch(() => null);
          await sleep(140);
        }
        if (!picked) {
          missingPlayers.push(key);
          continue;
        }

        let raw;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            raw = await download(picked.url, { cls: `${CLS}/raw-players`, name: `${key}.img` });
            break;
          } catch (dlErr) {
            if (attempt < 3 && /429|503|rate/i.test(String(dlErr.message))) {
              await sleep(2000 * attempt);
              continue;
            }
            throw dlErr;
          }
        }
        await savePortrait(raw, dest);
        items.push({
          id: `player/${key}`,
          kind: 'player',
          files: { img: `${CLS}/players/${key}.webp` },
          source: picked.source,
          meta: { name: entry.name },
        });
        okCount += 1;
        newCount += 1;
        await sleep(140);
        if (newCount % 10 === 0) console.log(`  progress: +${newCount} new portraits (total ${okCount}, checked ${idx}/${needEntries.length})`);
      } catch (err) {
        missingPlayers.push(key);
        if (err instanceof BlockedError && blocked.length < 5) {
          blocked.push({
            what: `Player photo "${entry.name}"`,
            url: err.url,
            evidence: err.evidence,
            impact: 'Player shows a neutral silhouette.',
            fix: 'Re-run npm run assets -- photos on an open network or add a drop-in image.',
            dropIn: `assets-dropin/photos/players/${key}.jpg`,
          });
        }
      }
    }
  }
  await Promise.all([0].map(() => worker()));

  // Keep venues first, then players sorted stably by id, and compute exact pool coverage notes.
  const sortedItems = [
    ...items.filter((i) => i.kind === 'venue'),
    ...items.filter((i) => i.kind === 'player').sort((a, b) => a.id.localeCompare(b.id)),
  ];
  const shippedPlayerKeys = new Set(sortedItems.filter((i) => i.kind === 'player').map((i) => i.id.replace(/^player\//, '')));
  const playersTs = await fsp.readFile(path.join(ROOT, 'src', 'data', 'players.ts'), 'utf8');
  const rawBlock = playersTs.match(/const RAW = `([\s\S]*?)`;/)?.[1] || '';
  const rawNames = rawBlock.trim().split('\n').map((l) => l.trim().split('|')[0]).filter(Boolean);
  const rawHave = rawNames.filter((n) => shippedPlayerKeys.has(keySlug(n))).length;
  const pgRows = JSON.parse(await fsp.readFile(path.join(ROOT, 'src', 'data', 'players.generated.json'), 'utf8')).players || [];
  const pgHave = pgRows.filter((r) => shippedPlayerKeys.has(keySlug(r[0]))).length;

  await writeIndex(CLS, {
    generatedBy: 'scripts/assets/fetch-photos.mjs',
    items: sortedItems,
    blocked,
    notes: [
      `Venues: ${VENUES.length - missingVenues.length}/${VENUES.length} shipped${missingVenues.length ? ` (missing: ${missingVenues.join(', ')})` : ''}.`,
      `Players: ${shippedPlayerKeys.size} verified portraits (CC0, PD, CC BY, CC BY-SA, GODL-India, or owner drop-in).`,
      `Auction pool real players covered: ${rawHave}/${rawNames.length} (${rawNames.length - rawHave} missing).`,
      `Generated season dataset covered: ${pgHave}/${pgRows.length}.`,
    ],
  });
  console.log(`photos: ${VENUES.length - missingVenues.length}/${VENUES.length} venues, ${shippedPlayerKeys.size} players shipped (${rawHave}/${rawNames.length} auction pool, ${pgHave}/${pgRows.length} generated dataset)`);
  if (sortedItems.length === 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
