// HDRI environment lighting and photographed 360° backdrops (asset class "env").
//
//   node --use-system-ca scripts/assets/fetch-env.mjs
//
// Uses Poly Haven (CC0 1.0) directly for 2K HDR lighting maps and ACES tone-mapped
// equirectangular WebP backdrops (full 2048x1024 and low 1024x512). Computes
// dominantLightDirection directly from the HDR radiance so 3D key lights and shadows
// align with the photographed room/stadium.

import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  BlockedError, download, fetchJson, publicDir, writeIndex,
} from './lib.mjs';

const CLS = 'env';

const ENVS = [
  {
    id: 'hall',
    name: 'Auction Hall Environment',
    candidates: [
      { source: 'polyhaven', assetId: 'music_hall_01', exposure: 0.9, ground: { height: 1.6, radius: 28 }, yaw: 0 },
      { source: 'polyhaven', assetId: 'ballroom', exposure: 0.72, ground: { height: 1.6, radius: 28 }, yaw: 0 },
      { source: 'polyhaven', assetId: 'dancing_hall', exposure: 0.72, ground: { height: 1.6, radius: 28 }, yaw: 0 },
    ],
  },
  {
    id: 'stadium',
    name: 'Stadium Daylight Environment',
    candidates: [
      { source: 'polyhaven', assetId: 'orlando_stadium', exposure: 0.9, ground: { height: 1.6, radius: 170 }, yaw: 0 },
      { source: 'polyhaven', assetId: 'stadium_01', exposure: 0.9, ground: { height: 1.6, radius: 170 }, yaw: 0 },
    ],
  },
  {
    id: 'stadium-night',
    name: 'Stadium Night Environment',
    candidates: [
      { source: 'polyhaven', assetId: 'stadium_01', exposure: 0.55, ground: { height: 1.6, radius: 170 }, yaw: 0, tintNight: true },
      { source: 'polyhaven', assetId: 'rooftop_night', exposure: 1.0, ground: { height: 1.6, radius: 170 }, yaw: 0 },
      { source: 'polyhaven', assetId: 'shanghai_bund', exposure: 0.95, ground: { height: 1.6, radius: 170 }, yaw: 0 },
    ],
  },
];

// Minimal Radiance RGBE (.hdr) decoder (supports run-length encoding per scanline).
function decodeHdr(buf) {
  let pos = 0;
  const readLine = () => {
    const start = pos;
    while (pos < buf.length && buf[pos] !== 0x0a) pos += 1;
    const line = buf.subarray(start, pos).toString('latin1');
    pos += 1;
    return line;
  };
  while (readLine() !== '') {
    // skip header lines
  }
  const resLine = readLine();
  const match = /-Y\s+(\d+)\s+\+X\s+(\d+)/.exec(resLine);
  if (!match) throw new Error(`Unsupported HDR resolution line: ${resLine}`);
  const height = Number(match[1]);
  const width = Number(match[2]);
  const data = new Float32Array(width * height * 3);
  const scan = new Uint8Array(width * 4);

  for (let y = 0; y < height; y += 1) {
    if (width < 8 || width > 0x7fff || buf[pos] !== 2 || buf[pos + 1] !== 2 || (buf[pos + 2] & 0x80) !== 0) {
      for (let x = 0; x < width; x += 1) {
        const r = buf[pos++]; const g = buf[pos++]; const b = buf[pos++]; const e = buf[pos++];
        const idx = (y * width + x) * 3;
        if (e) {
          const s = 2 ** (e - 128 - 8);
          data[idx] = r * s; data[idx + 1] = g * s; data[idx + 2] = b * s;
        }
      }
    } else {
      pos += 4;
      for (let c = 0; c < 4; c += 1) {
        let x = 0;
        while (x < width) {
          const code = buf[pos++];
          if (code > 128) {
            const count = code - 128;
            const val = buf[pos++];
            for (let i = 0; i < count; i += 1) scan[x++ * 4 + c] = val;
          } else {
            for (let i = 0; i < code; i += 1) scan[x++ * 4 + c] = buf[pos++];
          }
        }
      }
      for (let x = 0; x < width; x += 1) {
        const r = scan[x * 4]; const g = scan[x * 4 + 1]; const b = scan[x * 4 + 2]; const e = scan[x * 4 + 3];
        const idx = (y * width + x) * 3;
        if (e) {
          const s = 2 ** (e - 128 - 8);
          data[idx] = r * s; data[idx + 1] = g * s; data[idx + 2] = b * s;
        }
      }
    }
  }
  return { width, height, data };
}

function acesFilm(x) {
  const a = 2.51; const b = 0.03; const c = 2.43; const d = 0.59; const e = 0.14;
  return Math.max(0, Math.min(1, (x * (a * x + b)) / (x * (c * x + d) + e)));
}

function linearToSrgbByte(x) {
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * (x ** (1 / 2.4)) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

function computeDominantLight(hdr) {
  const { width, height, data } = hdr;
  let sx = 0; let sy = 0; let sz = 0; let total = 0;
  // Upper hemisphere only, weighted by solid angle and luminance^2 so key light wins cleanly.
  const halfH = Math.floor(height * 0.55);
  for (let y = 0; y < halfH; y += 2) {
    const theta = ((y + 0.5) / height) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * 3;
      const lum = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
      const w = Math.min(lum, 60) ** 2 * sinT;
      if (w < 1e-4) continue;
      const phi = ((x + 0.5) / width) * Math.PI * 2;
      sx += -Math.sin(phi) * sinT * w;
      sy += cosT * w;
      sz += Math.cos(phi) * sinT * w;
      total += w;
    }
  }
  if (total <= 0) return [0.3, 0.85, 0.4];
  const len = Math.hypot(sx, sy, sz) || 1;
  return [+(sx / len).toFixed(4), +(sy / len).toFixed(4), +(sz / len).toFixed(4)];
}

function hdrToSrgbBuffer(hdr, exposure, tintNight = false) {
  const { width, height, data } = hdr;
  const rgba = Buffer.alloc(width * height * 3);
  const gain = tintNight ? 0.55 : 1.0;
  for (let i = 0; i < width * height; i += 1) {
    let r = data[i * 3] * exposure * gain;
    let g = data[i * 3 + 1] * exposure * gain;
    let b = data[i * 3 + 2] * exposure * gain;
    if (tintNight) {
      // Shift dusk sky toward cool floodlit night atmosphere without washing out lights.
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const isLight = lum > 1.2;
      if (!isLight) {
        r *= 0.22;
        g *= 0.32;
        b *= 0.62;
      }
    }
    rgba[i * 3] = linearToSrgbByte(acesFilm(r));
    rgba[i * 3 + 1] = linearToSrgbByte(acesFilm(g));
    rgba[i * 3 + 2] = linearToSrgbByte(acesFilm(b));
  }
  return { rgba, width, height };
}

function writeHdr(hdr, outPath, tintNight = false) {
  // Simple uncompressed RG + BE scanlines for night-shifted IBL if needed.
  const { width, height, data } = hdr;
  const header = Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`, 'latin1');
  const body = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    let r = data[i * 3];
    let g = data[i * 3 + 1];
    let b = data[i * 3 + 2];
    if (tintNight) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum <= 1.2) {
        r *= 0.24; g *= 0.34; b *= 0.65;
      } else {
        r *= 0.9; g *= 0.92; b *= 1.05;
      }
    }
    const max = Math.max(r, g, b);
    if (max < 1e-32) continue;
    const exp = Math.ceil(Math.log2(max));
    const scale = (2 ** (-exp)) * 256;
    body[i * 4] = Math.max(0, Math.min(255, Math.floor(r * scale)));
    body[i * 4 + 1] = Math.max(0, Math.min(255, Math.floor(g * scale)));
    body[i * 4 + 2] = Math.max(0, Math.min(255, Math.floor(b * scale)));
    body[i * 4 + 3] = Math.max(0, Math.min(255, exp + 128));
  }
  return fsp.writeFile(outPath, Buffer.concat([header, body]));
}

async function fetchPolyHavenHdr(assetId) {
  const files = await fetchJson(`https://api.polyhaven.com/files/${assetId}`);
  const info = await fetchJson(`https://api.polyhaven.com/info/${assetId}`).catch(() => ({}));
  const hdrUrl = files?.hdri?.['2k']?.hdr?.url || files?.hdri?.['1k']?.hdr?.url;
  if (!hdrUrl) throw new Error(`Poly Haven ${assetId}: no 2k/1k HDR`);
  const hdrPath = await download(hdrUrl, { cls: `${CLS}/polyhaven`, name: `${assetId}_2k.hdr` });
  const authors = info?.authors ? Object.keys(info.authors).join(', ') : 'Poly Haven';
  return {
    hdrPath,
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

async function main() {
  const out = await publicDir(CLS);
  const items = [];
  const blocked = [];

  for (const spec of ENVS) {
    process.stdout.write(`  ${spec.id.padEnd(16)} `);
    let done = false;
    for (const c of spec.candidates) {
      try {
        const got = await fetchPolyHavenHdr(c.assetId);
        const buf = await fsp.readFile(got.hdrPath);
        const hdr = decodeHdr(buf);
        const dominantLightDirection = computeDominantLight(hdr);

        const lightFile = `${spec.id}-light.hdr`;
        const lightDest = path.join(out, lightFile);
        if (c.tintNight) {
          await writeHdr(hdr, lightDest, true);
        } else {
          await fsp.copyFile(got.hdrPath, lightDest);
        }

        const { rgba, width, height } = hdrToSrgbBuffer(hdr, c.exposure, Boolean(c.tintNight));
        const backdropFile = `${spec.id}-backdrop.webp`;
        const backdropLowFile = `${spec.id}-backdrop-low.webp`;
        await sharp(rgba, { raw: { width, height, channels: 3 } })
          .resize(2048, 1024, { fit: 'cover' })
          .webp({ quality: 84, effort: 5 })
          .toFile(path.join(out, backdropFile));
        await sharp(rgba, { raw: { width, height, channels: 3 } })
          .resize(1024, 512, { fit: 'cover' })
          .webp({ quality: 78, effort: 4 })
          .toFile(path.join(out, backdropLowFile));

        items.push({
          id: spec.id,
          kind: 'hdri',
          files: {
            light: `${CLS}/${lightFile}`,
            backdrop: `${CLS}/${backdropFile}`,
            backdropLow: `${CLS}/${backdropLowFile}`,
          },
          source: got.source,
          meta: {
            name: spec.name,
            ground: c.ground,
            exposure: c.exposure,
            suggestedYaw: c.yaw,
            rotationDeg: 0,
            dominantLightDirection,
            nightGrade: Boolean(c.tintNight),
          },
        });
        console.log(`OK (${c.assetId}, light=${lightFile}, dir=[${dominantLightDirection.join(', ')}])`);
        done = true;
        break;
      } catch (err) {
        if (err instanceof BlockedError) {
          blocked.push({
            what: `HDRI "${spec.id}" (${c.assetId})`,
            url: err.url,
            evidence: err.evidence,
            impact: `Environment "${spec.id}" falls back to procedural lighting.`,
            fix: 'Re-run npm run assets -- env on an open network.',
          });
        } else {
          console.log(`  try ${c.assetId} failed: ${err.message}`);
        }
      }
    }
    if (!done) console.log('FAILED');
  }

  await writeIndex(CLS, {
    generatedBy: 'scripts/assets/fetch-env.mjs',
    items,
    blocked,
    notes: [
      'All HDRIs are CC0 1.0 photographed panoramas from Poly Haven.',
      'stadium-night uses a night-graded stadium_01 HDRI to match floodlit night IPL cricket conditions.',
    ],
  });
  console.log(`env: ${items.length}/${ENVS.length} shipped, ${blocked.length} blocked`);
  if (items.length === 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
