import { useEffect, useMemo, useState } from 'react';
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { FRANCHISE_BY_ID, type FranchiseProfile } from '@/data/franchises';
import { assetFile, assetUrl, findAsset, useManifest, type AssetManifest } from '@/lib/assets';
import { crestDataUrl, inkOn } from '@/lib/crest';
import type { HallBoard } from './types';

/** Everything the hall paints on a canvas: the LED wall and the printed boards on the tables. */

const DISPLAY = "'Barlow Condensed', 'Barlow', 'Arial Narrow', sans-serif";
const GOLD = '#e8b84b';
const GO = '#34d399';
const STOP = '#f87171';
const NEUTRAL = '#6f83b5';

export const WALL_PX = { width: 2048, height: 640 };
const WALL_TEX_SCALE = 1.5;

const ROLE_NAME: Record<string, string> = { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-rounder', WK: 'Wicketkeeper' };

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

/** An image for canvas drawing; null (never a rejection) when it cannot be loaded. */
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  let pending = imageCache.get(url);
  if (!pending) {
    pending = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, pending);
  }
  return pending;
}

function useImage(url: string | null): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ url: string; img: HTMLImageElement | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void loadImage(url).then((img) => {
      if (alive) setLoaded({ url, img });
    });
    return () => {
      alive = false;
    };
  }, [url]);
  return url && loaded?.url === url ? loaded.img : null;
}

export function badgeUrl(manifest: AssetManifest | null, team: FranchiseProfile): string {
  return assetFile(manifest, 'logos', team.id, 'img') ?? crestDataUrl(team);
}

/** Draw a logo preserving its aspect ratio inside (x, y, w, h), with an optional white backing for contrast. */
export function drawBadgeContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  backing?: 'circle' | 'rounded',
): void {
  const nw = img.naturalWidth || w;
  const nh = img.naturalHeight || h;
  const cx = x + w / 2;
  const cy = y + h / 2;
  let pad = 0;
  if (backing === 'circle') {
    const r = Math.min(w, h) / 2;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    pad = r * 0.16;
  } else if (backing === 'rounded') {
    ctx.save();
    roundRect(ctx, x, y, w, h, Math.min(w, h) * 0.18);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    pad = Math.min(w, h) * 0.1;
  }
  const innerW = Math.max(1, w - pad * 2);
  const innerH = Math.max(1, h - pad * 2);
  const scale = Math.min(innerW / nw, innerH / nh);
  const dw = nw * scale;
  const dh = nh * scale;
  ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number, min = 40): number {
  let px = size;
  ctx.font = `${weight} ${px}px ${DISPLAY}`;
  while (ctx.measureText(text).width > maxWidth && px > min) {
    px -= 4;
    ctx.font = `${weight} ${px}px ${DISPLAY}`;
  }
  return px;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draw `img` so that it covers the box, keeping the top of a portrait (the face). */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = Math.min(img.naturalHeight - sh, (img.naturalHeight - sh) * 0.18);
  ctx.drawImage(img, sx, Math.max(0, sy), sw, sh, x, y, w, h);
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export interface WallContent {
  board: HallBoard;
  team: FranchiseProfile | null;
  urgent: boolean;
  photo: HTMLImageElement | null;
  badge: HTMLImageElement | null;
  leagueBadge?: HTMLImageElement | null;
}

/** The LED wall: the lot's photograph, name, role and country, the set, the bid and who holds it. */
export function paintWall(canvas: HTMLCanvasElement, { board, team, urgent, photo, badge, leagueBadge }: WallContent): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = WALL_PX.width;
  const h = WALL_PX.height;
  const sx = canvas.width / w;
  const sy = canvas.height / h;
  ctx.save();
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const accent = team?.primaryColor ?? NEUTRAL;
  const sold = board.status === 'SOLD';
  const unsold = board.status === 'UNSOLD';

  // Stage-graphics background: deep navy, a wash of the holder's colour, soft diagonal light.
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#050a18');
  base.addColorStop(0.55, '#0a1430');
  base.addColorStop(1, '#070d1f');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const wash = ctx.createRadialGradient(w * 0.86, h * 0.42, 30, w * 0.86, h * 0.42, w * 0.6);
  wash.addColorStop(0, `${accent}b0`);
  wash.addColorStop(0.55, `${accent}30`);
  wash.addColorStop(1, `${accent}00`);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#ffffff';
  for (let x = -h; x < w; x += 190) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h * 0.8, 0);
    ctx.lineTo(x + h * 0.8 + 70, 0);
    ctx.lineTo(x + 70, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Portrait panel.
  const px = 64;
  const py = 56;
  const pw = 424;
  const ph = h - py * 2;
  ctx.save();
  roundRect(ctx, px, py, pw, ph, 18);
  ctx.clip();
  const panel = ctx.createLinearGradient(0, py, 0, py + ph);
  panel.addColorStop(0, '#27344d');
  panel.addColorStop(1, '#0f1626');
  ctx.fillStyle = panel;
  ctx.fillRect(px, py, pw, ph);
  if (photo) {
    drawCover(ctx, photo, px, py, pw, ph);
    const shade = ctx.createLinearGradient(0, py + ph * 0.62, 0, py + ph);
    shade.addColorStop(0, 'rgba(5,10,24,0)');
    shade.addColorStop(1, 'rgba(5,10,24,0.72)');
    ctx.fillStyle = shade;
    ctx.fillRect(px, py, pw, ph);
  } else {
    ctx.fillStyle = '#3b4962';
    ctx.beginPath();
    ctx.arc(px + pw / 2, py + ph * 0.36, pw * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(px + pw / 2, py + ph * 1.02, pw * 0.42, ph * 0.42, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#b4c0d6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 92px ${DISPLAY}`;
    ctx.fillText(initialsOf(board.name), px + pw / 2, py + ph * 0.37);
  }
  ctx.restore();
  ctx.lineWidth = 5;
  ctx.strokeStyle = sold ? GO : unsold ? '#93a0bd' : GOLD;
  roundRect(ctx, px, py, pw, ph, 18);
  ctx.stroke();

  // Lot text.
  const tx = px + pw + 64;
  const right = w - 72;
  const textWidth = 760;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = GOLD;
  ctx.font = `700 40px ${DISPLAY}`;
  ctx.fillText(board.set.toUpperCase(), tx, 102);

  // Status chips (CAPPED / UNCAPPED / OVERSEAS) beside the category label.
  let tagX = tx + ctx.measureText(board.set.toUpperCase()).width + 24;
  const tags: Array<{ text: string; bg: string; fg: string }> = [];
  if (board.isCapped !== undefined) {
    tags.push(board.isCapped
      ? { text: 'CAPPED', bg: 'rgba(255,255,255,0.16)', fg: '#eaf0ff' }
      : { text: 'UNCAPPED', bg: 'rgba(56,189,248,0.22)', fg: '#7dd3fc' });
  }
  if (board.isOverseas) tags.push({ text: 'OVERSEAS', bg: 'rgba(232,184,75,0.24)', fg: GOLD });
  ctx.font = `700 24px ${DISPLAY}`;
  for (const tag of tags) {
    const tw = ctx.measureText(tag.text).width + 24;
    if (tagX + tw <= tx + textWidth) {
      roundRect(ctx, tagX, 72, tw, 36, 7);
      ctx.fillStyle = tag.bg;
      ctx.fill();
      ctx.fillStyle = tag.fg;
      ctx.fillText(tag.text, tagX + 12, 99);
      tagX += tw + 12;
    }
  }

  ctx.fillStyle = '#ffffff';
  const name = board.name.toUpperCase();
  const hasStats = !!board.stats && board.stats.length > 0;
  const size = fitFont(ctx, name, 700, hasStats ? 132 : 176, textWidth, 66);
  ctx.fillText(name, tx - 4, (hasStats ? 124 : 150) + size * 0.86);
  const detail = [board.role ? ROLE_NAME[board.role] ?? board.role : null, board.country].filter(Boolean).join('  ·  ').toUpperCase();
  if (detail) {
    ctx.fillStyle = '#a9bbe4';
    ctx.font = `600 ${hasStats ? 44 : 54}px ${DISPLAY}`;
    ctx.fillText(detail, tx, hasStats ? 314 : 396);
  }
  ctx.fillStyle = GOLD;
  ctx.fillRect(tx, hasStats ? 336 : 432, 160, 7);

  if (hasStats && board.stats) {
    // Broadcast career stat tiles right beneath the player name on the main LED wall.
    const shown = board.stats.slice(0, 5);
    const gap = 12;
    const tileW = Math.floor((textWidth - gap * (shown.length - 1)) / shown.length);
    const tileY = 362;
    const tileH = 114;
    shown.forEach((stat, i) => {
      const x = tx + i * (tileW + gap);
      roundRect(ctx, x, tileY, tileW, tileH, 10);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.stroke();
      ctx.fillStyle = GOLD;
      ctx.fillRect(x + 14, tileY, Math.max(24, tileW - 28), 3);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9db0d9';
      ctx.font = `600 25px ${DISPLAY}`;
      ctx.fillText(stat.label.toUpperCase(), x + tileW / 2, tileY + 38);
      ctx.fillStyle = '#ffffff';
      const valSize = fitFont(ctx, stat.value, 700, 52, tileW - 18, 28);
      ctx.font = `700 ${valSize}px ${DISPLAY}`;
      ctx.fillText(stat.value, x + tileW / 2, tileY + 92);
    });
    ctx.textAlign = 'left';

    // BAT / BOWL ratings bar strip + IPL badge along the lower edge.
    const drawMiniBar = (bx: number, label: string, val: number) => {
      ctx.fillStyle = '#9db0d9';
      ctx.font = `700 26px ${DISPLAY}`;
      ctx.fillText(label, bx, 542);
      const barX = bx + 56;
      const barW = 126;
      roundRect(ctx, barX, 524, barW, 18, 9);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      const fillW = Math.max(12, Math.round((Math.max(0, Math.min(100, val)) / 100) * barW));
      roundRect(ctx, barX, 524, fillW, 18, 9);
      ctx.fillStyle = val >= 85 ? GOLD : val >= 70 ? GO : '#7f8db0';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 28px ${DISPLAY}`;
      ctx.fillText(String(Math.round(val)), barX + barW + 10, 543);
    };
    if (board.bat !== undefined) drawMiniBar(tx, 'BAT', board.bat);
    if (board.bowl !== undefined) drawMiniBar(tx + 232, 'BOWL', board.bowl);

    if (leagueBadge) {
      drawBadgeContain(ctx, leagueBadge, tx + 480, 506, 98, 50, 'rounded');
      ctx.fillStyle = 'rgba(234,240,255,0.62)';
      ctx.font = `600 28px ${DISPLAY}`;
      ctx.fillText('MEGA AUCTION', tx + 590, 542);
    } else {
      ctx.fillStyle = 'rgba(234,240,255,0.55)';
      ctx.font = `600 28px ${DISPLAY}`;
      ctx.fillText('IPL MEGA AUCTION', tx + 480, 542);
    }
  } else if (leagueBadge) {
    drawBadgeContain(ctx, leagueBadge, tx, h - 108, 114, 58, 'rounded');
    ctx.fillStyle = 'rgba(234,240,255,0.62)';
    ctx.font = `600 34px ${DISPLAY}`;
    ctx.fillText('MEGA AUCTION', tx + 132, h - 68);
  } else {
    ctx.fillStyle = 'rgba(234,240,255,0.55)';
    ctx.font = `600 34px ${DISPLAY}`;
    ctx.fillText('IPL MEGA AUCTION', tx, h - 64);
  }

  // Status chip.
  ctx.textAlign = 'right';
  const chip = sold ? 'SOLD' : unsold ? 'UNSOLD' : board.status === 'UP NEXT' ? 'UP NEXT' : urgent ? 'FINAL CALL' : 'LIVE';
  const chipColor = sold ? GO : unsold ? STOP : board.status === 'UP NEXT' ? GOLD : urgent ? '#fbbf24' : '#ef4444';
  ctx.font = `700 50px ${DISPLAY}`;
  const chipW = ctx.measureText(chip).width + (chip === 'LIVE' ? 96 : 56);
  roundRect(ctx, right - chipW, 62, chipW, 76, 12);
  ctx.fillStyle = chipColor;
  ctx.fill();
  ctx.fillStyle = inkOn(chipColor);
  ctx.fillText(chip, right - 28, 119);
  if (chip === 'LIVE') {
    ctx.beginPath();
    ctx.arc(right - chipW + 40, 100, 13, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bid.
  ctx.fillStyle = '#c9d6f5';
  ctx.font = `600 44px ${DISPLAY}`;
  const label = sold ? 'SOLD FOR' : unsold ? 'BASE PRICE' : board.holder ? 'CURRENT BID' : 'BASE PRICE';
  if (board.amount) ctx.fillText(label, right, 214);
  ctx.fillStyle = sold ? '#d1fae5' : '#ffffff';
  const amountSize = fitFont(ctx, board.amount, 700, 190, w * 0.3, 80);
  ctx.fillText(board.amount, right + 4, 236 + amountSize * 0.84);

  // Holder badge.
  if (team && board.holder) {
    ctx.font = `700 76px ${DISPLAY}`;
    const codeW = ctx.measureText(board.holder).width;
    const boxH = 118;
    const boxW = codeW + (badge ? 190 : 80);
    const by = h - 62 - boxH;
    roundRect(ctx, right - boxW, by, boxW, boxH, 14);
    ctx.fillStyle = team.primaryColor;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = team.secondaryColor;
    ctx.stroke();
    ctx.fillStyle = inkOn(team.primaryColor);
    ctx.fillText(board.holder, right - 36, by + 88);
    if (badge) drawBadgeContain(ctx, badge, right - boxW + 22, by + 9, 100, 100, team.id === 'rr' ? 'circle' : undefined);
  }
  ctx.textAlign = 'left';

  // Subtle cabinet seams so the video wall reads realistically without blurring fine stats or faces.
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let x = w / 24; x < w - 1; x += w / 24) ctx.fillRect(Math.round(x), 0, 1, h);
  for (let y = h / 8; y < h - 1; y += h / 8) ctx.fillRect(0, Math.round(y), w, 1);
  ctx.restore();
}

function makeTexture(width: number, height: number, mipmaps: boolean, anisotropy = 8): { canvas: HTMLCanvasElement; texture: CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = mipmaps;
  texture.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  return { canvas, texture };
}

let fontsPromise: Promise<unknown> | null = null;
/** Ask the browser for the display face before painting: canvas text does not trigger a font load by itself. */
function fontsReady(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  if (!fontsPromise) {
    fontsPromise = Promise.all([document.fonts.load(`700 80px 'Barlow Condensed'`), document.fonts.load(`600 40px 'Barlow Condensed'`)]).catch(() => undefined);
  }
  return fontsPromise;
}

/** The live texture of the LED wall. Repaints when the lot, the bid or the holder changes. */
export function useWallTexture(manifest: AssetManifest | null, board: HallBoard, holderId: string | null, urgent: boolean, anisotropy = 8, mobile = false): CanvasTexture {
  const scale = mobile ? 1 : WALL_TEX_SCALE;
  const { canvas, texture } = useMemo(
    () => makeTexture(Math.round(WALL_PX.width * scale), Math.round(WALL_PX.height * scale), true, anisotropy),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- allocate once per device class and update anisotropy dynamically below
    [scale],
  );
  useEffect(() => {
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
  }, [texture, anisotropy]);
  const team = holderId ? FRANCHISE_BY_ID[holderId] ?? null : null;
  const photoRel = board.playerKey ? findAsset(manifest, 'photos', `player/${board.playerKey}`)?.files.img : undefined;
  const photo = useImage(photoRel ? assetUrl(photoRel) : null);
  const badge = useImage(team ? badgeUrl(manifest, team) : null);
  const leagueBadge = useImage(assetFile(manifest, 'logos', 'ipl', 'img'));
  const { set, name, amount, holder, status, role, country, playerKey, stats, bat, bowl, isCapped, isOverseas } = board;
  const statsKey = stats ? stats.map((s) => `${s.label}:${s.value}`).join('|') : '';

  useEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive) return;
      paintWall(canvas, {
        board: { set, name, amount, holder, status, role, country, playerKey, stats, bat, bowl, isCapped, isOverseas },
        team,
        urgent,
        photo,
        badge,
        leagueBadge,
      });
      texture.needsUpdate = true;
    };
    paint();
    void fontsReady().then(paint);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- statsKey serializes stats stably to avoid redundant canvas repaints
  }, [canvas, texture, set, name, amount, holder, status, role, country, playerKey, statsKey, bat, bowl, isCapped, isOverseas, team, urgent, photo, badge, leagueBadge]);

  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** The printed board on the front of a delegation table: badge, team name, franchise colours. */
function paintTableBoard(canvas: HTMLCanvasElement, team: FranchiseProfile, badge: HTMLImageElement | null, isUser: boolean): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const ink = inkOn(team.primaryColor);
  ctx.fillStyle = team.primaryColor;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = team.secondaryColor;
  ctx.beginPath();
  ctx.moveTo(w * 0.7, h);
  ctx.lineTo(w * 0.82, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = team.secondaryColor;
  ctx.fillRect(0, h - 14, w, 14);
  if (isUser) {
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, 0, w, 12);
  }
  const size = h * 0.74;
  if (badge) drawBadgeContain(ctx, badge, h * 0.16, (h - size) / 2 - 4, size, size, team.id === 'rr' ? 'circle' : undefined);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const tx = h * 0.16 + size + 34;
  const max = w * 0.72 - tx;
  const words = team.name.toUpperCase().split(' ');
  const first = words.slice(0, Math.ceil(words.length / 2)).join(' ');
  const second = words.slice(Math.ceil(words.length / 2)).join(' ');
  const fs = Math.min(fitFont(ctx, first, 700, h * 0.36, max, 30), fitFont(ctx, second || first, 700, h * 0.36, max, 30));
  ctx.font = `700 ${fs}px ${DISPLAY}`;
  if (second) {
    ctx.fillText(first, tx, h * 0.47);
    ctx.fillText(second, tx, h * 0.47 + fs * 0.98);
  } else {
    ctx.fillText(first, tx, h * 0.62);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = inkOn(team.secondaryColor);
  ctx.font = `700 ${Math.round(h * 0.34)}px ${DISPLAY}`;
  ctx.fillText(team.code, w - 34, h * 0.62);
}

/** One printed board texture per team; repainted when badges or fonts arrive. */
export function useTableBoards(manifest: AssetManifest | null, teams: FranchiseProfile[], userId: string, mobile = false): Record<string, CanvasTexture> {
  const boards = useMemo(() => {
    const w = mobile ? 512 : 1024;
    const h = mobile ? 160 : 320;
    const out: Record<string, { canvas: HTMLCanvasElement; texture: CanvasTexture }> = {};
    for (const team of teams) out[team.id] = makeTexture(w, h, true, mobile ? 4 : 8);
    return out;
  }, [teams, mobile]);

  useEffect(() => {
    let alive = true;
    const paintAll = async () => {
      await fontsReady();
      for (const team of teams) {
        const badge = await loadImage(badgeUrl(manifest, team));
        if (!alive) return;
        paintTableBoard(boards[team.id].canvas, team, badge, team.id === userId);
        boards[team.id].texture.needsUpdate = true;
      }
    };
    for (const team of teams) {
      paintTableBoard(boards[team.id].canvas, team, null, team.id === userId);
      boards[team.id].texture.needsUpdate = true;
    }
    void paintAll();
    return () => {
      alive = false;
    };
  }, [boards, manifest, teams, userId]);

  useEffect(() => () => Object.values(boards).forEach((b) => b.texture.dispose()), [boards]);
  return useMemo(() => Object.fromEntries(Object.entries(boards).map(([id, b]) => [id, b.texture])), [boards]);
}

/** The auctioneer's lectern sign. */
export function paintLecternSign(canvas: HTMLCanvasElement, leagueBadge?: HTMLImageElement | null): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.fillStyle = '#0a1226';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  if (leagueBadge) {
    drawBadgeContain(ctx, leagueBadge, w / 2 - 88, 28, 176, 86, 'rounded');
    ctx.fillStyle = GOLD;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(h * 0.27)}px ${DISPLAY}`;
    ctx.fillText('MEGA AUCTION', w / 2, h * 0.62);
    ctx.fillStyle = '#eaf0ff';
    ctx.font = `600 ${Math.round(h * 0.13)}px ${DISPLAY}`;
    ctx.fillText('PLAYER AUCTION · SEASON 2026', w / 2, h * 0.83);
  } else {
    ctx.fillStyle = GOLD;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(h * 0.34)}px ${DISPLAY}`;
    ctx.fillText('MEGA AUCTION', w / 2, h * 0.42);
    ctx.fillStyle = '#eaf0ff';
    ctx.font = `600 ${Math.round(h * 0.17)}px ${DISPLAY}`;
    ctx.fillText('PLAYER AUCTION · SEASON 2026', w / 2, h * 0.72);
  }
}

export function useLecternSign(): CanvasTexture {
  const manifest = useManifest();
  const leagueBadge = useImage(assetFile(manifest, 'logos', 'ipl', 'img'));
  const { canvas, texture } = useMemo(() => makeTexture(512, 256, true), []);
  useEffect(() => {
    paintLecternSign(canvas, leagueBadge);
    texture.needsUpdate = true;
    void fontsReady().then(() => {
      paintLecternSign(canvas, leagueBadge);
      texture.needsUpdate = true;
    });
  }, [canvas, texture, leagueBadge]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}
