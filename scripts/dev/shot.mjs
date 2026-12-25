// Drive the running app in headless Edge (real GPU) and take screenshots.
//
//   node scripts/dev/shot.mjs [--base http://localhost:3417] [--width 1440 --height 900 | --mobile]
//        --goto lab/hall --wait 4000 --shot .assets-cache/shots/hall.png      (no leading slash: Git Bash would rewrite it)
//        [--click "text=Raise paddle"] [--press Space] [--wait-for "css or text= selector"]
//        [--eval "js expression; its JSON result is printed"] [--shot another.png] ...
//
// Steps run in the order given, so one browser session can walk a whole flow.
// Console errors and failed requests are printed at the end. One browser runs at a
// time across every caller (shared lock with scripts/assets/preview.mjs).

import fsp from 'node:fs/promises';
import path from 'node:path';
import { CACHE, ROOT, ensureDir } from '../assets/lib.mjs';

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
      else if (Date.now() - started > 12 * 60_000) throw new Error('timed out waiting for the browser lock');
      else await new Promise((r) => setTimeout(r, 1500));
    }
  }
  const beat = setInterval(() => fsp.utimes(LOCK, new Date(), new Date()).catch(() => {}), 30_000);
  try {
    return await fn();
  } finally {
    clearInterval(beat);
    await fsp.rm(LOCK, { recursive: true, force: true });
  }
}

// Git Bash rewrites an argument that starts with a slash into a Windows path
// ("/lab/hall" arrives as "C:/Program Files/Git/lab/hall"). Undo that, and accept
// the route without its leading slash, which is the form to prefer: --goto lab/hall
function routeOf(value) {
  const route = value.replace(/^[A-Za-z]:[\\/].*?[\\/]Git(?=[\\/]|$)/, '').replace(/\\/g, '/');
  return route.startsWith('/') ? route : '/' + route;
}

function parse(argv) {
  const cfg = { base: 'http://localhost:3417', width: 1440, height: 900, mobile: false, timeout: 60_000 };
  const steps = [];
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    switch (flag) {
      case '--base': cfg.base = value; i += 1; break;
      case '--width': cfg.width = Number(value); i += 1; break;
      case '--height': cfg.height = Number(value); i += 1; break;
      case '--timeout': cfg.timeout = Number(value); i += 1; break;
      case '--mobile': cfg.mobile = true; break;
      case '--reduced-motion': cfg.reducedMotion = true; break;
      case '--goto': case '--wait': case '--wait-for': case '--click': case '--press': case '--eval': case '--shot': case '--fill':
        steps.push({ op: flag.slice(2), value });
        i += 1;
        break;
      default:
        throw new Error(`unknown argument ${flag}`);
    }
  }
  if (!steps.length) throw new Error('nothing to do; see the header of scripts/dev/shot.mjs');
  return { cfg, steps };
}

async function main() {
  const { cfg, steps } = parse(process.argv.slice(2));
  const { chromium } = await import('playwright-core');
  await withBrowserLock(async () => {
    const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
    const problems = [];
    try {
      const context = await browser.newContext({
        viewport: cfg.mobile ? { width: 390, height: 844 } : { width: cfg.width, height: cfg.height },
        deviceScaleFactor: cfg.mobile ? 2 : 1,
        isMobile: cfg.mobile,
        hasTouch: cfg.mobile,
        reducedMotion: cfg.reducedMotion ? 'reduce' : 'no-preference',
      });
      const page = await context.newPage();
      page.setDefaultTimeout(cfg.timeout);
      page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
      page.on('console', (m) => {
        if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 400)}`);
      });
      page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url().slice(0, 200)} ${r.failure()?.errorText || ''}`));
      page.on('response', (r) => {
        if (r.status() >= 400) problems.push(`http ${r.status()}: ${r.url().slice(0, 200)}`);
      });

      for (const step of steps) {
        if (step.op === 'goto') {
          await page.goto(step.value.startsWith('http') ? step.value : cfg.base + routeOf(step.value), { waitUntil: 'load' });
        } else if (step.op === 'wait') {
          await page.waitForTimeout(Number(step.value));
        } else if (step.op === 'wait-for') {
          await page.locator(step.value).first().waitFor({ state: 'visible' });
        } else if (step.op === 'click') {
          await page.locator(step.value).first().click();
        } else if (step.op === 'fill') {
          const [selector, text] = step.value.split('=>');
          await page.locator(selector.trim()).first().fill((text || '').trim());
        } else if (step.op === 'press') {
          await page.keyboard.press(step.value);
        } else if (step.op === 'eval') {
          const result = await page.evaluate(step.value);
          console.log(`eval: ${JSON.stringify(result)}`);
        } else if (step.op === 'shot') {
          const out = path.resolve(ROOT, step.value);
          await ensureDir(path.dirname(out));
          await page.screenshot({ path: out });
          console.log(`shot: ${out}`);
        }
      }
    } finally {
      await browser.close();
      const unique = [...new Set(problems)];
      console.log(unique.length ? `problems (${unique.length}):\n  ${unique.slice(0, 25).join('\n  ')}` : 'no console errors or failed requests');
    }
  });
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
