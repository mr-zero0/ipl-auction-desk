// Where the people assets come from, and a small bounded-parallel downloader.
//
// Source: Microsoft Rocketbox avatar library (MIT), https://github.com/microsoft/Microsoft-Rocketbox
// Files are read straight from raw.githubusercontent.com; api.github.com is never called.

import path from 'node:path';
import { download } from '../lib.mjs';

export const CLASS = 'people';
export const REPO_URL = 'https://github.com/microsoft/Microsoft-Rocketbox';
export const RAW_BASE = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/';

export const SOURCE = {
  name: 'Microsoft Rocketbox',
  url: REPO_URL,
  author: 'Microsoft Corporation (Rocketbox Studios GmbH)',
  licence: 'MIT',
  licenceUrl: 'https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE.md',
  attribution: 'Avatars and motion capture: Microsoft Rocketbox avatar library, © Microsoft Corporation, MIT licence.',
};

/** Raw URL of a repository path below Assets/ (segments are percent-encoded: some file names contain spaces). */
export const rawUrl = (repoPath) => RAW_BASE + repoPath.split('/').map(encodeURIComponent).join('/');

/** Download `repoPath` into .assets-cache/people/dl/<cachePath> (cached). */
export const fetchSource = (repoPath, cachePath) =>
  download(rawUrl(repoPath), { cls: CLASS, name: path.posix.join('dl', cachePath) });

/** Run `fn` over `items`, at most `limit` at a time (the build machine is short of memory and bandwidth). */
export async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
