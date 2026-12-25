// Shared helpers for the asset pipeline.
//
// Every script in this folder is re-runnable and is meant to be started from the
// project root with the operating system's certificate store enabled:
//
//   node --use-system-ca scripts/assets/<script>.mjs
//
// (On networks that inspect TLS, plain `node` fails with
// UNABLE_TO_GET_ISSUER_CERT_LOCALLY. `--use-system-ca` trusts the same roots the
// browser does; it does not switch certificate checking off.)
//
// Layout
//   .assets-cache/<class>/...        raw downloads (gitignored, treated as untrusted data)
//   public/assets/<class>/...        optimised files that ship with the app
//   public/assets/<class>/index.json what was produced, its licence, and what was blocked
//   public/assets/manifest.json      merged by build-manifest.mjs, read by the app at runtime

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const require = createRequire(import.meta.url);

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const CACHE = path.join(ROOT, '.assets-cache');
export const PUBLIC_ASSETS = path.join(ROOT, 'public', 'assets');

/** Generic client name: no personal or project details go to outside services. */
export const USER_AGENT = 'asset-fetch/1.0';

/** Raised when a host answers with a filter page or refuses the request. */
export class BlockedError extends Error {
  constructor(url, evidence) {
    super(`Blocked: ${url} (${evidence})`);
    this.name = 'BlockedError';
    this.url = url;
    this.evidence = evidence;
  }
}

export const slug = (s) =>
  String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

export const cacheDir = (cls) => ensureDir(path.join(CACHE, cls));
export const publicDir = (cls) => ensureDir(path.join(PUBLIC_ASSETS, cls));

export async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function sha256File(file) {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

export async function fileBytes(file) {
  return (await fsp.stat(file)).size;
}

function looksLikeHtml(buf) {
  const head = buf.subarray(0, 512).toString('latin1').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

async function request(url, { headers = {}, timeoutMs = 120_000 } = {}) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const cause = err?.cause?.code || err?.cause?.message || err?.message || String(err);
    if (/UNABLE_TO_GET_ISSUER_CERT|SELF_SIGNED|CERT_/i.test(cause)) {
      throw new Error(`TLS failure for ${url}: ${cause}. Start node with --use-system-ca.`);
    }
    throw new BlockedError(url, `network error: ${cause}`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 407 || res.status === 451) {
    const body = await res.text().catch(() => '');
    const filter = /access denied|web filter|blocked|forbidden by policy|zscaler|forcepoint|netskope/i.test(body);
    throw new BlockedError(url, `HTTP ${res.status}${filter ? ' filter page' : ''}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
}

/**
 * Download `url` into .assets-cache/<cls>/<name> and return the absolute path.
 * A cached copy is reused unless `force` is set. A filter page returned in place
 * of a binary file raises BlockedError, so callers can record the blocker.
 */
export async function download(url, { cls, name, headers, force = false, maxBytes = 600e6, timeoutMs = 600_000 } = {}) {
  if (!cls || !name) throw new Error('download() needs { cls, name }');
  const dest = path.join(await cacheDir(cls), name);
  await ensureDir(path.dirname(dest));
  if (!force && (await exists(dest)) && (await fileBytes(dest)) > 0) return dest;

  const res = await request(url, { headers, timeoutMs });
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error(`${url} is ${declared} bytes, over the ${maxBytes} byte limit`);

  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  const size = await fileBytes(tmp);
  if (size === 0) {
    await fsp.rm(tmp, { force: true });
    throw new Error(`Empty response for ${url}`);
  }
  const expectsHtml = /\.(html?|php)$/i.test(name);
  if (!expectsHtml) {
    const fd = await fsp.open(tmp, 'r');
    const head = Buffer.alloc(512);
    await fd.read(head, 0, 512, 0);
    await fd.close();
    if (looksLikeHtml(head)) {
      await fsp.rm(tmp, { force: true });
      throw new BlockedError(url, 'an HTML page was returned in place of the file');
    }
  }
  await fsp.rename(tmp, dest);
  return dest;
}

export async function fetchJson(url, opts) {
  const res = await request(url, opts);
  return res.json();
}

export async function fetchText(url, opts) {
  const res = await request(url, opts);
  return res.text();
}

/** Run a program with arguments (no shell). Paths are always passed as arguments. */
export function run(cmd, args, { cwd = ROOT, allowFail = false, quiet = true } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d;
      if (!quiet) process.stdout.write(d);
    });
    child.stderr.on('data', (d) => {
      stderr += d;
      if (!quiet) process.stderr.write(d);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0 && !allowFail) {
        reject(new Error(`${path.basename(cmd)} exited with ${code}\n${stderr.slice(-2000)}`));
      } else {
        resolve({ code, stdout, stderr });
      }
    });
  });
}

export const tools = {
  get ffmpeg() {
    return require('@ffmpeg-installer/ffmpeg').path;
  },
  get fbx2gltf() {
    const exe = os.type() === 'Windows_NT' ? 'FBX2glTF.exe' : 'FBX2glTF';
    return path.join(ROOT, 'node_modules', 'fbx2gltf', 'bin', os.type(), exe);
  },
};

/**
 * Write public/assets/<cls>/index.json.
 *
 * items[]   { id, kind, files: { role: "<cls>/<file>" }, source: { name, url, author?, licence, licenceUrl?, attribution? }, meta? }
 * blocked[] { what, url, evidence, impact, fix, dropIn? }
 *
 * File paths are relative to public/assets. Sizes and hashes are added here.
 */
export async function writeIndex(cls, { generatedBy, items = [], blocked = [], notes = [] }) {
  const dir = await publicDir(cls);
  const out = [];
  for (const item of items) {
    const bytes = {};
    const sha256 = {};
    for (const [role, rel] of Object.entries(item.files || {})) {
      const abs = path.join(PUBLIC_ASSETS, rel);
      if (!(await exists(abs))) throw new Error(`index for "${cls}": ${rel} (${item.id}.${role}) does not exist`);
      bytes[role] = await fileBytes(abs);
      sha256[role] = await sha256File(abs);
    }
    if (!item.source?.licence) throw new Error(`index for "${cls}": item ${item.id} has no source.licence`);
    out.push({ ...item, bytes, sha256 });
  }
  const index = { class: cls, generatedBy, items: out, blocked, notes };
  await fsp.writeFile(path.join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}

export async function readIndex(cls) {
  const file = path.join(PUBLIC_ASSETS, cls, 'index.json');
  if (!(await exists(file))) return null;
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

export const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');
export const relAsset = (abs) => path.relative(PUBLIC_ASSETS, abs).split(path.sep).join('/');

export const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;
