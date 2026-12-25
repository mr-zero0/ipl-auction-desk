import { CanvasTexture, LinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { TOKENS } from './palette';

/**
 * Painted stand-ins for everything a photograph or scan is not available for.
 * Each function returns a fresh texture; the caller owns and disposes it.
 */
const FONT = "'Barlow Condensed', 'Barlow', sans-serif";

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [canvas, ctx];
}

function finish(canvas: HTMLCanvasElement, repeat = false): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

/** Close-mown turf: a tile of blades, repeated across the outfield under the mowing pattern. */
export function grassTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(256, 256);
  const rnd = seeded(11);
  ctx.fillStyle = '#47763a';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i += 1) {
    const tone = 0.74 + rnd() * 0.46;
    ctx.fillStyle = `rgb(${Math.round(66 * tone)}, ${Math.round(112 * tone)}, ${Math.round(50 * tone)})`;
    ctx.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 1.5, 1 + rnd() * 3);
  }
  return finish(canvas, true);
}

/** The strip: rolled, dry and straw-coloured, scuffed where the bowlers land and the batters stand. */
export function pitchTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(256, 2048);
  const rnd = seeded(23);
  ctx.fillStyle = '#c9b488';
  ctx.fillRect(0, 0, 256, 2048);
  // Roller streaks run the length of the pitch.
  for (let x = 0; x < 256; x += 2) {
    ctx.fillStyle = `rgba(${rnd() < 0.5 ? '120, 96, 58' : '238, 222, 180'}, ${0.03 + rnd() * 0.06})`;
    ctx.fillRect(x, 0, 2, 2048);
  }
  for (let i = 0; i < 26000; i += 1) {
    const dark = rnd() < 0.55;
    ctx.fillStyle = dark ? `rgba(104, 82, 50, ${0.05 + rnd() * 0.12})` : `rgba(246, 234, 200, ${0.05 + rnd() * 0.12})`;
    ctx.fillRect(rnd() * 256, rnd() * 2048, 1 + rnd() * 2, 1 + rnd() * 5);
  }
  // A tinge of green left on a good length, bare and dusty at each crease.
  const live = ctx.createLinearGradient(0, 0, 0, 2048);
  live.addColorStop(0, 'rgba(150, 120, 80, 0.28)');
  live.addColorStop(0.14, 'rgba(150, 120, 80, 0.05)');
  live.addColorStop(0.5, 'rgba(118, 142, 78, 0.16)');
  live.addColorStop(0.86, 'rgba(150, 120, 80, 0.05)');
  live.addColorStop(1, 'rgba(150, 120, 80, 0.28)');
  ctx.fillStyle = live;
  ctx.fillRect(0, 0, 256, 2048);
  // Footmarks beside the line of the stumps at both ends.
  for (const end of [0.13, 0.87]) {
    for (const side of [0.36, 0.64]) {
      const g = ctx.createRadialGradient(256 * side, 2048 * end, 2, 256 * side, 2048 * end, 46);
      g.addColorStop(0, 'rgba(92, 70, 42, 0.42)');
      g.addColorStop(1, 'rgba(92, 70, 42, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(256 * side - 50, 2048 * end - 90, 100, 180);
    }
  }
  return finish(canvas);
}

/** Shirts in a crowd: mostly whites, blues and darks, with a little team colour. */
const SHIRTS: [number, number, number][] = [
  [214, 210, 202], [196, 200, 208], [58, 92, 150], [44, 62, 104], [36, 40, 52], [70, 74, 86], [150, 58, 54],
  [188, 150, 74], [92, 120, 96], [120, 96, 132], [214, 210, 202], [58, 92, 150], [36, 40, 52],
];
const SKIN: [number, number, number][] = [[172, 128, 98], [128, 88, 64], [196, 156, 124]];
const SEAT: [number, number, number] = [34, 44, 66];

/** A stand full of people from far away: rows of seats, most of them taken. */
export function crowdTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(1024, 512);
  const rnd = seeded(37);
  ctx.fillStyle = `rgb(${SEAT.join(',')})`;
  ctx.fillRect(0, 0, 1024, 512);
  const rows = 40;
  const seats = 170;
  const rowH = 512 / rows;
  const seatW = 1024 / seats;
  const paint = (c: [number, number, number], shade: number) => `rgb(${c.map((v) => Math.round(v * shade)).join(',')})`;
  for (let r = 0; r < rows; r += 1) {
    // Blocks of the stand fill unevenly; that large-scale variation keeps the tile from reading as noise.
    for (let s = 0; s < seats; s += 1) {
      // Stairways every so often, and a few empty seats.
      if (s % 34 === 0 || s % 34 === 1) continue;
      const block = 0.82 + 0.16 * Math.sin(s * 0.11 + r * 0.05);
      if (rnd() > block) continue;
      const shade = 0.62 + rnd() * 0.3;
      ctx.fillStyle = paint(SHIRTS[Math.floor(rnd() * SHIRTS.length)], shade);
      ctx.fillRect(s * seatW + 0.7, r * rowH + rowH * 0.3, seatW - 1.4, rowH * 0.5);
      ctx.fillStyle = paint(SKIN[Math.floor(rnd() * SKIN.length)], shade);
      ctx.fillRect(s * seatW + seatW * 0.28, r * rowH + rowH * 0.1, seatW * 0.44, rowH * 0.24);
    }
    ctx.fillStyle = 'rgba(8, 12, 22, 0.42)';
    ctx.fillRect(0, r * rowH + rowH * 0.84, 1024, rowH * 0.16);
  }
  return finish(canvas, true);
}

/** Roof of the stands: metal sheeting in bays, with a gutter line. */
export function roofTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(256, 128);
  const rnd = seeded(51);
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#aeb6bf');
  g.addColorStop(1, '#8f98a3');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 8) {
    ctx.fillStyle = `rgba(40, 48, 60, ${0.06 + rnd() * 0.08})`;
    ctx.fillRect(x, 0, 1.5, 128);
  }
  ctx.fillStyle = 'rgba(30, 38, 50, 0.5)';
  ctx.fillRect(0, 0, 3, 128);
  ctx.fillRect(0, 60, 256, 2);
  ctx.fillRect(0, 122, 256, 6);
  return finish(canvas, true);
}

const SPONSORS: { text: string; bg: string; fg: string }[] = [
  { text: 'MEGA AUCTION', bg: TOKENS.gold, fg: TOKENS.ink },
  { text: 'POWERPLAY', bg: '#0b3d91', fg: '#ffffff' },
  { text: 'SUPER OVER', bg: '#f4f6fb', fg: '#0b1220' },
  { text: 'COVER DRIVE', bg: '#b3261e', fg: '#ffffff' },
  { text: 'T20 LEAGUE', bg: '#0e1626', fg: TOKENS.gold },
  { text: 'YORKER', bg: '#0f7a4a', fg: '#ffffff' },
  { text: 'SIX HITTERS', bg: '#f08a24', fg: '#0b1220' },
  { text: 'FREE HIT', bg: '#4b2a8a', fg: '#ffffff' },
];

/** Perimeter boards: a run of panels with invented names, never a real brand. */
export function boardTexture(venueName: string | null): CanvasTexture {
  const [canvas, ctx] = canvasOf(4096, 96);
  const panels = venueName ? [{ text: venueName.toUpperCase(), bg: '#0e1626', fg: '#ffffff' }, ...SPONSORS.slice(0, 7)] : SPONSORS;
  const w = 4096 / panels.length;
  panels.forEach((p, i) => {
    ctx.fillStyle = p.bg;
    ctx.fillRect(i * w, 0, w, 96);
    ctx.fillStyle = p.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let px = 70;
    do {
      ctx.font = `700 ${px}px ${FONT}`;
      px -= 4;
    } while (ctx.measureText(p.text).width > w - 60 && px > 24);
    ctx.fillText(p.text, i * w + w / 2, 52);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(i * w, 0, 3, 96);
  });
  return finish(canvas, true);
}

/** Boundary cushions: white foam blocks with a coloured one now and then. */
export function ropeTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(512, 8);
  const colors = ['#f4f6fb', '#f4f6fb', TOKENS.gold, '#f4f6fb', '#f4f6fb', '#0b3d91', '#f4f6fb', '#f4f6fb'];
  colors.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(i * 64, 0, 64, 8);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(i * 64, 0, 2, 8);
  });
  return finish(canvas, true);
}

/** The lamp bank at the head of a floodlight tower. */
export function floodTexture(lit: boolean): CanvasTexture {
  const [canvas, ctx] = canvasOf(160, 112);
  ctx.fillStyle = '#20252e';
  ctx.fillRect(0, 0, 160, 112);
  for (let y = 0; y < 7; y += 1) {
    for (let x = 0; x < 10; x += 1) {
      const cx = 8 + x * 16;
      const cy = 8 + y * 16;
      const g = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, 7);
      g.addColorStop(0, lit ? '#ffffff' : '#c9ced8');
      g.addColorStop(0.55, lit ? '#eef3ff' : '#8b93a1');
      g.addColorStop(1, lit ? 'rgba(200, 220, 255, 0.2)' : '#3a404b');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 7, cy - 7, 14, 14);
    }
  }
  return finish(canvas);
}

/** The big screen in the stand: the name of the ground. */
export function screenTexture(venueName: string | null): CanvasTexture {
  const [canvas, ctx] = canvasOf(1024, 512);
  const base = ctx.createLinearGradient(0, 0, 1024, 512);
  base.addColorStop(0, '#060a13');
  base.addColorStop(1, '#14213d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = TOKENS.gold;
  ctx.fillRect(64, 150, 120, 10);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 54px ${FONT}`;
  ctx.fillText('MATCH DAY', 64, 124);
  ctx.fillStyle = '#ffffff';
  const title = (venueName ?? 'The Ground').toUpperCase();
  let px = 150;
  do {
    ctx.font = `700 ${px}px ${FONT}`;
    px -= 6;
  } while (ctx.measureText(title).width > 900 && px > 40);
  ctx.fillText(title, 60, 330);
  ctx.fillStyle = TOKENS.muted;
  ctx.font = `600 46px ${FONT}`;
  ctx.fillText('T20 LEAGUE  ·  LIVE', 64, 420);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let x = 0; x < 1024; x += 6) ctx.fillRect(x, 0, 1.5, 512);
  for (let y = 0; y < 512; y += 6) ctx.fillRect(0, y, 1024, 1.5);
  return finish(canvas);
}

/** The night sky over a floodlit ground: black overhead, a haze of spilled light low down. */
export function nightSkyTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(8, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#02040a');
  g.addColorStop(0.4, '#060b17');
  g.addColorStop(0.49, '#1a2238');
  g.addColorStop(0.5, '#2a3148');
  g.addColorStop(0.56, '#10141f');
  g.addColorStop(1, '#05070c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const texture = finish(canvas);
  texture.minFilter = LinearFilter;
  return texture;
}

/** A white ball with its seam. */
export function ballTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(128, 64);
  ctx.fillStyle = '#f6f4ee';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#3d4a3a';
  ctx.fillRect(60, 0, 8, 64);
  ctx.fillStyle = '#f6f4ee';
  for (let y = 2; y < 64; y += 6) {
    ctx.fillRect(58, y, 3, 2);
    ctx.fillRect(67, y, 3, 2);
  }
  return finish(canvas);
}

/** A soft round glow, for the halo of the ball and the lamps. */
export function glowTexture(): CanvasTexture {
  const [canvas, ctx] = canvasOf(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return finish(canvas);
}
