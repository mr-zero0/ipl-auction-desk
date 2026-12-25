// Look at an asset before it ships: renders it in headless Edge on the real GPU.
//
//   node scripts/assets/preview.mjs glb  <model.glb> [--anim clips.glb] [--clip name|index]
//        [--views front,face,three-quarter] [--times 0,1.5] [--env file.hdr|exr|jpg] [--out out.png]
//   node scripts/assets/preview.mjs pano <equirect.jpg|webp|png|hdr|exr> [--yaws 0,90,180,270] [--pitch 0]
//        [--fov 70] [--ground <height>,<radius>] [--eye x,y,z] [--exposure 1] [--out out.png]
//   node scripts/assets/preview.mjs thumb <image> [--max 1600] [--out out.jpg]     (no browser; resize for viewing)
//
// Paths may be absolute or relative to the project root, and must lie inside it.
// One browser runs at a time across all callers (a lock in .assets-cache), because
// memory on the build machine is tight. Output: one PNG per view/time (or yaw),
// named <out>-<n>.png when there is more than one, plus a JSON line of asset facts.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { CACHE, ROOT, ensureDir } from './lib.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.hdr': 'application/octet-stream', '.exr': 'application/octet-stream', '.ktx2': 'image/ktx2',
};

function parseArgs(argv) {
  const [cmd, file, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i].startsWith('--')) {
      const key = rest[i].slice(2);
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = '1';
      else {
        opts[key] = next;
        i += 1;
      }
    }
  }
  return { cmd, file, opts };
}

function inRoot(p) {
  const abs = path.resolve(ROOT, p);
  const relative = path.relative(ROOT, abs);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`${p} is outside the project`);
  return abs;
}

const urlFor = (abs) => '/' + path.relative(ROOT, abs).split(path.sep).map(encodeURIComponent).join('/');

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const abs = inRoot('.' + pathname);
      const stat = await fsp.stat(abs);
      if (!stat.isFile()) throw new Error('not a file');
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(abs).pipe(res);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const LOCK = path.join(CACHE, '.browser-lock');
async function withBrowserLock(fn) {
  await ensureDir(CACHE);
  const started = Date.now();
  for (;;) {
    try {
      await fsp.mkdir(LOCK);
      break;
    } catch {
      const age = await fsp.stat(LOCK).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > 4 * 60_000) await fsp.rm(LOCK, { recursive: true, force: true });
      else if (Date.now() - started > 10 * 60_000) throw new Error('timed out waiting for the browser lock');
      else await new Promise((r) => setTimeout(r, 1500));
    }
  }
  try {
    return await fn();
  } finally {
    await fsp.rm(LOCK, { recursive: true, force: true });
  }
}

async function thumb(file, opts) {
  const sharp = (await import('sharp')).default;
  const max = Number(opts.max || 1600);
  const out = path.resolve(ROOT, opts.out || path.join('.assets-cache', 'preview', path.basename(file).replace(/\.[^.]+$/, '') + '-thumb.jpg'));
  await ensureDir(path.dirname(out));
  const meta = await sharp(file, { limitInputPixels: false }).metadata();
  await sharp(file, { limitInputPixels: false }).resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(out);
  console.log(JSON.stringify({ out, source: { width: meta.width, height: meta.height, format: meta.format, hasAlpha: meta.hasAlpha } }));
}

async function main() {
  const { cmd, file, opts } = parseArgs(process.argv.slice(2));
  if (!cmd || !file || !['glb', 'pano', 'thumb'].includes(cmd)) {
    console.error('usage: preview.mjs glb|pano|thumb <file> [options]  (see the header of this file)');
    process.exit(2);
  }
  const abs = inRoot(file);
  if (cmd === 'thumb') return thumb(abs, opts);

  const width = Number(opts.width || 1280);
  const height = Number(opts.height || 800);
  const outBase = path.resolve(ROOT, opts.out || path.join('.assets-cache', 'preview', path.basename(abs).replace(/\.[^.]+$/, '') + '.png'));
  await ensureDir(path.dirname(outBase));

  const params = new URLSearchParams({ mode: cmd });
  if (opts.exposure) params.set('exposure', opts.exposure);
  if (opts.fov) params.set('fov', opts.fov);
  let shots = [];
  if (cmd === 'glb') {
    params.set('model', urlFor(abs));
    if (opts.anim) params.set('anim', urlFor(inRoot(opts.anim)));
    if (opts.clip) params.set('clip', opts.clip);
    if (opts.env) params.set('env', urlFor(inRoot(opts.env)));
    if (opts.envbg) params.set('envbg', '1');
    if (opts.rotonly) params.set('rotonly', opts.rotonly);
    const views = (opts.views || 'three-quarter').split(',');
    const times = (opts.times || '0').split(',').map(Number);
    for (const time of times) for (const view of views) shots.push({ view, time });
  } else {
    params.set('image', urlFor(abs));
    if (opts.ground) params.set('ground', opts.ground);
    const eye = opts.eye ? opts.eye.split(',').map(Number) : null;
    const yaws = (opts.yaws || '0').split(',').map(Number);
    shots = yaws.map((yaw) => ({ yaw, pitch: Number(opts.pitch || 0), eye }));
    if (!opts.fov) params.set('fov', '70');
  }

  const { chromium } = await import('playwright-core');
  await withBrowserLock(async () => {
    const server = await startServer();
    const { port } = server.address();
    // No software-rendering flags: headless Edge uses the machine's GPU through ANGLE/D3D11.
    const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
    try {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.goto(`http://127.0.0.1:${port}/scripts/assets/viewer.html?${params}`);
      await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 120_000 });
      const failure = await page.evaluate(() => window.__error || null);
      if (failure) throw new Error(`viewer failed: ${failure}`);
      const outputs = [];
      for (let i = 0; i < shots.length; i += 1) {
        await page.evaluate((s) => window.__render(s), shots[i]);
        const out = shots.length === 1 ? outBase : outBase.replace(/\.png$/i, `-${i + 1}.png`);
        await page.screenshot({ path: out });
        outputs.push({ out, ...shots[i] });
      }
      const info = await page.evaluate(() => window.__info);
      console.log(JSON.stringify({ outputs, info, errors: errors.slice(0, 5) }));
    } finally {
      await browser.close();
      server.close();
    }
  });
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
