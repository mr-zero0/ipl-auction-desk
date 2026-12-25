// Texture preparation for Rocketbox avatars: TGA -> resized WebP buffers.
//
// The source maps are 2048x2048 Phong-era textures: <id>_body|head_color, _normal, _specular and an
// RGBA <id>_opacity_color for the hair and eyelash cards. glTF wants base colour, an OpenGL-convention
// normal map (the Rocketbox maps already are: green points up in the image) and a roughness map,
// which is derived here from the specular map plus two masks rasterised from the mesh (eyes, hands).

import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ensureDir, exists } from '../lib.mjs';
import { readTga } from './tga.mjs';

sharp.cache(false);
sharp.concurrency(2);

const raw = (img) => sharp(img.data, { raw: { width: img.width, height: img.height, channels: img.channels } });

/** Cache an encoded texture in the work folder, keyed by the source file stamp and the settings. */
async function cached(workDir, role, sources, settings, make) {
  const stamps = [];
  for (const file of sources) {
    const st = await fsp.stat(file);
    stamps.push(`${path.basename(file)}:${st.size}`);
  }
  const key = createHash('sha1').update(JSON.stringify([role, stamps, settings])).digest('hex').slice(0, 12);
  const file = path.join(await ensureDir(workDir), `${role}-${key}.webp`);
  if (await exists(file)) return fsp.readFile(file);
  const buf = await make();
  await fsp.writeFile(file, buf);
  return buf;
}

/** Plain colour map (sRGB). */
export function colourTexture(workDir, role, file, { size, quality }) {
  const settings = { v: 1, size, quality };
  return cached(workDir, role, [file], settings, async () => {
    const img = await readTga(file);
    return raw(img)
      .removeAlpha()
      .resize(size, size, { kernel: 'lanczos3', fit: 'fill' })
      .webp({ quality, effort: 6, smartSubsample: true })
      .toBuffer();
  });
}

/** Tangent-space normal map. Values are data, not colour: resized as-is, then renormalised. */
export function normalTexture(workDir, role, file, { size, quality, flipGreen = false }) {
  const settings = { v: 3, size, quality, flipGreen };
  return cached(workDir, role, [file], settings, async () => {
    const img = await readTga(file);
    const w = size;
    const h = Math.round(size / (img.width / img.height));
    const { data } = await raw(img).removeAlpha().resize(w, h, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 3) {
      const x = data[i] / 127.5 - 1;
      const y = (data[i + 1] / 127.5 - 1) * (flipGreen ? -1 : 1);
      const z = data[i + 2] / 127.5 - 1;
      const len = Math.hypot(x, y, z) || 1;
      data[i] = Math.round((x / len + 1) * 127.5);
      data[i + 1] = Math.round((y / len + 1) * 127.5);
      data[i + 2] = Math.round((z / len + 1) * 127.5);
    }
    return sharp(data, { raw: { width: w, height: h, channels: 3 } }).webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
  });
}

/**
 * Roughness map (grey; glTF reads the green channel) from a Phong specular map.
 *   roughness = clamp(base - gain * specular, min, max), then per-mask overrides.
 * `masks` is a list of { mask: Uint8Array(size*size) 0..255, value } blended in order.
 */
export function roughnessTexture(workDir, role, file, { size, quality, base, gain, min, max, masks = [], maskKey = '' }) {
  const settings = { v: 3, size, quality, base, gain, min, max, maskKey };
  return cached(workDir, role, [file], settings, async () => {
    const img = await readTga(file);
    const { data, info } = await raw(img).removeAlpha().greyscale().resize(size, size, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const step = info.channels;
    const out = Buffer.alloc(size * size);
    for (let i = 0; i < out.length; i += 1) {
      let r = Math.min(max, Math.max(min, base - gain * (data[i * step] / 255)));
      for (const { mask, value } of masks) {
        const m = mask[i] / 255;
        if (m > 0) r = r * (1 - m) + value * m;
      }
      out[i] = Math.round(r * 255);
    }
    return sharp(out, { raw: { width: size, height: size, channels: 1 } }).webp({ quality, effort: 6 }).toBuffer();
  });
}

/**
 * Spread the colour of visible texels into the transparent area, so that bilinear filtering and
 * mipmaps never pull black into the edge of a hair card. Works in place on RGBA pixels.
 */
function bleedColour(data, width, height, passes) {
  const n = width * height;
  const filled = new Uint8Array(n);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sw = 0;
  for (let i = 0; i < n; i += 1) {
    const a = data[i * 4 + 3];
    if (a >= 96) filled[i] = 1;
    if (a > 0) {
      sr += data[i * 4] * a;
      sg += data[i * 4 + 1] * a;
      sb += data[i * 4 + 2] * a;
      sw += a;
    }
  }
  const mean = sw > 0 ? [sr / sw, sg / sw, sb / sw] : [128, 128, 128];
  let frontier = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (filled[i]) continue;
      if ((x > 0 && filled[i - 1]) || (x < width - 1 && filled[i + 1]) || (y > 0 && filled[i - width]) || (y < height - 1 && filled[i + width])) frontier.push(i);
    }
  }
  for (let pass = 0; pass < passes && frontier.length; pass += 1) {
    const colours = new Float32Array(frontier.length * 3);
    for (let f = 0; f < frontier.length; f += 1) {
      const i = frontier[f];
      const x = i % width;
      const y = (i - x) / width;
      let r = 0;
      let g = 0;
      let b = 0;
      let k = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          const j = yy * width + xx;
          if (!filled[j]) continue;
          r += data[j * 4];
          g += data[j * 4 + 1];
          b += data[j * 4 + 2];
          k += 1;
        }
      }
      colours[f * 3] = r / k;
      colours[f * 3 + 1] = g / k;
      colours[f * 3 + 2] = b / k;
    }
    const next = [];
    for (let f = 0; f < frontier.length; f += 1) {
      const i = frontier[f];
      data[i * 4] = colours[f * 3];
      data[i * 4 + 1] = colours[f * 3 + 1];
      data[i * 4 + 2] = colours[f * 3 + 2];
      filled[i] = 1;
    }
    for (let f = 0; f < frontier.length; f += 1) {
      const i = frontier[f];
      const x = i % width;
      const y = (i - x) / width;
      if (x > 0 && !filled[i - 1]) { filled[i - 1] = 2; next.push(i - 1); }
      if (x < width - 1 && !filled[i + 1]) { filled[i + 1] = 2; next.push(i + 1); }
      if (y > 0 && !filled[i - width]) { filled[i - width] = 2; next.push(i - width); }
      if (y < height - 1 && !filled[i + width]) { filled[i + width] = 2; next.push(i + width); }
    }
    for (const i of next) filled[i] = 0;
    frontier = next;
  }
  for (let i = 0; i < n; i += 1) {
    if (filled[i]) continue;
    data[i * 4] = mean[0];
    data[i * 4 + 1] = mean[1];
    data[i * 4 + 2] = mean[2];
  }
  return mean;
}

/**
 * RGBA card texture (hair, eyelashes, spectacle frames). Colour is bled under the transparent area
 * and alpha is kept above zero everywhere, so the encoder cannot discard the bled colour.
 * `alphaGain` > 1 thickens fine strands a little: mipmaps average alpha, which thins alpha-tested hair.
 */
export function cardTexture(workDir, role, file, { maxSize, quality, alphaQuality = 90, alphaGain = 1, bleed = 24 }) {
  const settings = { v: 4, maxSize, quality, alphaQuality, alphaGain, bleed };
  return cached(workDir, role, [file], settings, async () => {
    const img = await readTga(file);
    if (img.channels !== 4) throw new Error(`${file}: expected an RGBA card texture`);
    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    // sharp premultiplies around the resize, so edge colour is weighted by coverage.
    const { data } = await raw(img).resize(w, h, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    bleedColour(data, w, h, bleed);
    for (let i = 3; i < data.length; i += 4) {
      data[i] = Math.max(1, Math.min(255, Math.round(data[i] * alphaGain)));
    }
    return sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ quality, alphaQuality, effort: 6, smartSubsample: true }).toBuffer();
  });
}

/** Fill the UV triangles selected by `pick(triangleIndex)` into a size x size coverage mask (0/255). */
export function rasteriseUvMask({ uv, indices, size, pick, grow = 2, blur = 1.5 }) {
  const mask = new Uint8Array(size * size);
  const triCount = indices.length / 3;
  for (let t = 0; t < triCount; t += 1) {
    if (!pick(t)) continue;
    const ia = indices[t * 3];
    const ib = indices[t * 3 + 1];
    const ic = indices[t * 3 + 2];
    const ax = uv[ia * 2] * size;
    const ay = uv[ia * 2 + 1] * size;
    const bx = uv[ib * 2] * size;
    const by = uv[ib * 2 + 1] * size;
    const cx = uv[ic * 2] * size;
    const cy = uv[ic * 2 + 1] * size;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) mask[y * size + x] = 255;
      }
    }
  }
  return { mask, grow, blur, size };
}

/** Grow (covers UV seams) and soften a raster mask. */
export async function finishMask({ mask, grow, blur, size }) {
  let current = mask;
  for (let pass = 0; pass < grow; pass += 1) {
    const next = new Uint8Array(current);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = y * size + x;
        if (current[i]) continue;
        if ((x > 0 && current[i - 1]) || (x < size - 1 && current[i + 1]) || (y > 0 && current[i - size]) || (y < size - 1 && current[i + size])) next[i] = 255;
      }
    }
    current = next;
  }
  if (!(blur > 0)) return current;
  const { data, info } = await sharp(Buffer.from(current.buffer, current.byteOffset, current.length), { raw: { width: size, height: size, channels: 1 } })
    .blur(blur)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i += 1) out[i] = data[i * info.channels];
  return out;
}
