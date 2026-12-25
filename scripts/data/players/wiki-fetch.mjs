// Polite, cached access to the MediaWiki action API and the Wikidata query service.
//
// Network rules (docs/spec-hyper-realism.md, section 2): generic client name, system
// certificate store (start node with --use-system-ca), one request at a time, and a
// filter page (HTTP 403) is recorded as a block, never worked around. HTTP 429 is plain
// rate limiting by Wikimedia: the server says how long to wait and we wait.

import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { BlockedError, USER_AGENT, cacheDir } from '../../assets/lib.mjs';

const MIN_GAP_MS = 1100;
const MAX_TRIES = 12;
let lastRequestAt = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function throttle() {
  const wait = lastRequestAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

/**
 * GET (or POST a form) and return the body text. Responses are cached on disk under
 * .assets-cache/players/wiki/, keyed by the request, so a re-run costs no requests.
 */
export async function politeGet(url, { form, accept = 'application/json', refresh = false, label = '', retryIf } = {}) {
  const dir = await cacheDir(path.join('players', 'wiki'));
  const key = createHash('sha1').update(url).update(form ? JSON.stringify(form) : '').digest('hex').slice(0, 20);
  const file = path.join(dir, `${label ? `${label}-` : ''}${key}.txt`);
  if (!refresh) {
    try {
      return await fsp.readFile(file, 'utf8');
    } catch {
      // not cached yet
    }
  }

  for (let attempt = 1; attempt <= MAX_TRIES; attempt += 1) {
    await throttle();
    let res;
    try {
      res = await fetch(url, {
        method: form ? 'POST' : 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept,
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        body: form ? new URLSearchParams(form).toString() : undefined,
        redirect: 'follow',
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      const cause = err?.cause?.code || err?.cause?.message || err?.message || String(err);
      if (/UNABLE_TO_GET_ISSUER_CERT|SELF_SIGNED|CERT_/i.test(cause)) {
        throw new Error(`TLS failure for ${url}: ${cause}. Start node with --use-system-ca.`);
      }
      if (attempt === MAX_TRIES) throw new BlockedError(url, `network error: ${cause}`);
      await sleep(5000 * attempt);
      continue;
    }
    if (res.status === 429 || res.status === 503) {
      const retryAfter = Number(res.headers.get('retry-after')) || 30;
      await res.arrayBuffer().catch(() => undefined);
      if (attempt === MAX_TRIES) throw new Error(`HTTP ${res.status} for ${url} after ${MAX_TRIES} tries (rate limited)`);
      process.stderr.write(`  rate limited (HTTP ${res.status}); waiting ${retryAfter}s\n`);
      await sleep((retryAfter + 1) * 1000);
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 407 || res.status === 451) {
      throw new BlockedError(url, `HTTP ${res.status}`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = await res.text();
    if (retryIf?.(text) && attempt < MAX_TRIES) {
      process.stderr.write('  server asked to retry later; waiting 10s\n');
      await sleep(10_000);
      continue;
    }
    await fsp.writeFile(file, text);
    return text;
  }
  throw new Error(`No response for ${url}`);
}

/** MediaWiki action API on English Wikipedia. Parameters are sent as a POST form to keep URLs short. */
export async function wikipedia(params, options = {}) {
  const text = await politeGet('https://en.wikipedia.org/w/api.php', {
    form: { format: 'json', formatversion: '2', maxlag: '5', ...params },
    // A lagging replica answers 200 with error code "maxlag": that is a request to come back later.
    retryIf: (body) => /"code"\s*:\s*"maxlag"/.test(body.slice(0, 400)),
    ...options,
  });
  const json = JSON.parse(text);
  if (json.error) throw new Error(`Wikipedia API: ${json.error.code}: ${json.error.info}`);
  return json;
}

/** Wikidata query service (SPARQL); returns rows as plain objects of strings. */
export async function sparql(query, options = {}) {
  const text = await politeGet('https://query.wikidata.org/sparql', {
    form: { query },
    accept: 'application/sparql-results+json',
    ...options,
  });
  const json = JSON.parse(text);
  return json.results.bindings.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v.value])));
}

export const chunk = (items, size) => {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};
