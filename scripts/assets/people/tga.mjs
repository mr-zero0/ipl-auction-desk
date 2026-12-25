// Minimal Truevision TGA reader: uncompressed (type 2/3) and run-length (type 10/11) images,
// 8/24/32 bits per pixel. Returns top-down RGBA or RGB or grey pixels for sharp's raw input.

import fsp from 'node:fs/promises';

export async function readTga(file) {
  const buf = await fsp.readFile(file);
  const idLength = buf[0];
  const colourMapType = buf[1];
  const type = buf[2];
  const width = buf.readUInt16LE(12);
  const height = buf.readUInt16LE(14);
  const bpp = buf[16];
  const descriptor = buf[17];
  if (colourMapType !== 0 || ![2, 3, 10, 11].includes(type) || ![8, 24, 32].includes(bpp)) {
    throw new Error(`${file}: unsupported TGA (type ${type}, ${bpp} bpp, colour map ${colourMapType})`);
  }
  const bytesPerPixel = bpp / 8;
  const channels = bytesPerPixel === 1 ? 1 : bytesPerPixel;
  const pixelCount = width * height;
  let src = 18 + idLength;
  let raw;
  if (type === 2 || type === 3) {
    raw = buf.subarray(src, src + pixelCount * bytesPerPixel);
    if (raw.length !== pixelCount * bytesPerPixel) throw new Error(`${file}: truncated TGA`);
  } else {
    raw = Buffer.allocUnsafe(pixelCount * bytesPerPixel);
    let dst = 0;
    while (dst < raw.length) {
      const packet = buf[src];
      src += 1;
      const count = (packet & 0x7f) + 1;
      if (packet & 0x80) {
        for (let i = 0; i < count; i += 1) {
          buf.copy(raw, dst, src, src + bytesPerPixel);
          dst += bytesPerPixel;
        }
        src += bytesPerPixel;
      } else {
        buf.copy(raw, dst, src, src + count * bytesPerPixel);
        src += count * bytesPerPixel;
        dst += count * bytesPerPixel;
      }
    }
  }
  const topDown = (descriptor & 0x20) !== 0;
  const rightToLeft = (descriptor & 0x10) !== 0;
  const data = Buffer.allocUnsafe(pixelCount * channels);
  const rowBytes = width * bytesPerPixel;
  for (let y = 0; y < height; y += 1) {
    const srcRow = (topDown ? y : height - 1 - y) * rowBytes;
    const dstRow = y * rowBytes;
    for (let x = 0; x < width; x += 1) {
      const s = srcRow + (rightToLeft ? width - 1 - x : x) * bytesPerPixel;
      const d = dstRow + x * channels;
      if (channels === 1) {
        data[d] = raw[s];
      } else {
        data[d] = raw[s + 2]; // TGA stores BGR(A)
        data[d + 1] = raw[s + 1];
        data[d + 2] = raw[s];
        if (channels === 4) data[d + 3] = raw[s + 3];
      }
    }
  }
  return { width, height, channels, data };
}
