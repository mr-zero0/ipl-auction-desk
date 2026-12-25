// Run every fetch script, then rebuild the manifest and credits.
//
//   npm run assets            (same as: node --use-system-ca scripts/assets/fetch-all.mjs)
//   npm run assets -- env     only the named classes
//
// Each script tries the best source first. On a network without the web filter the
// blocked sources succeed, so re-running this upgrades the assets with no code change.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from './lib.mjs';

const dir = import.meta.dirname;
const wanted = process.argv.slice(2);

function runNode(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--use-system-ca', script], { cwd: ROOT, stdio: 'inherit', windowsHide: true });
    child.on('close', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

const scripts = (await fsp.readdir(dir))
  .filter((f) => /^fetch-[a-z-]+\.mjs$/.test(f) && f !== 'fetch-all.mjs')
  .filter((f) => !wanted.length || wanted.includes(f.replace(/^fetch-|\.mjs$/g, '')))
  .sort();

const failed = [];
for (const file of scripts) {
  console.log(`\n=== ${file} ===`);
  const code = await runNode(path.join(dir, file));
  if (code !== 0) failed.push(file);
}

console.log('\n=== manifest ===');
await runNode(path.join(dir, 'build-manifest.mjs'));
if (failed.length) {
  console.log(`\nFailed: ${failed.join(', ')}`);
  process.exitCode = 1;
}
