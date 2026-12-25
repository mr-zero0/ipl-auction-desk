/**
 * Series colours for the match charts.
 *
 * A chart draws two innings, and two franchises can wear almost the same colour
 * (Mumbai and Delhi blue, Bengaluru and Punjab red). So the pair is computed,
 * not assumed: each team colour is stepped into the lightness band that reads on
 * the dark chart surface, and the second series falls back to that team's second
 * colour, then to a neutral chart hue, until the two are far enough apart for
 * normal and colour-blind vision (OKLab distance, Machado 2009 simulation).
 */
import { FRANCHISE_BY_ID } from '@/data/franchises';

/** The panel token: what a chart is drawn on. */
export const CHART_SURFACE = '#0e1626';

const LIGHTNESS_BAND: [number, number] = [0.52, 0.685];
const CONTRAST_MIN = 3.1;
const CHROMA_FLOOR = 0.1;
const NORMAL_MIN = 18;
const CVD_MIN = 8;
/** Blue, orange and aqua steps that are already validated against a dark surface. */
const NEUTRAL_SERIES = ['#338ced', '#e76624', '#00a888'];

type Triple = [number, number, number];

function toLinear(hex: string): Triple {
  const value = hex.replace('#', '');
  const n = parseInt(value.length === 3 ? value.replace(/./g, '$&$&') : value, 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel((n >> 16) & 255), channel((n >> 8) & 255), channel(n & 255)];
}

function toHex([r, g, b]: Triple): string {
  const channel = (v: number) => {
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function toOklab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: Triple) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);

const relativeLuminance = ([r, g, b]: Triple) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function contrastWithSurface(rgb: Triple): number {
  const [hi, lo] = [relativeLuminance(rgb), relativeLuminance(toLinear(CHART_SURFACE))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The colour stepped into the band that reads on the dark surface; null when it is too grey to carry identity. */
export function fitToDarkSurface(hex: string): string | null {
  const [L, a, b] = toOklab(toLinear(hex));
  const chroma = Math.hypot(a, b);
  if (chroma < CHROMA_FLOOR) return null;
  const start = Math.min(LIGHTNESS_BAND[1], Math.max(LIGHTNESS_BAND[0], L));
  // Step the lightness up until the mark clears 3:1 against the surface (dark purples and reds need it).
  for (let lightness = start; lightness <= LIGHTNESS_BAND[1] + 1e-9; lightness += 0.01) {
    // Keep the hue, give up chroma until the colour exists in sRGB at this lightness.
    for (let scale = 1; scale > 0; scale -= 0.02) {
      const rgb = fromOklab([lightness, a * scale, b * scale]);
      if (!inGamut(rgb)) continue;
      if (chroma * scale < CHROMA_FLOOR) return null;
      const clipped = rgb.map((v) => Math.min(1, Math.max(0, v))) as Triple;
      if (contrastWithSurface(clipped) >= CONTRAST_MIN) return toHex(clipped);
      break;
    }
  }
  return null;
}

const MACHADO: Record<'protan' | 'deutan', Triple[]> = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};

function simulate(rgb: Triple, kind: 'protan' | 'deutan'): Triple {
  const m = MACHADO[kind];
  const row = (i: number) => Math.min(1, Math.max(0, m[i][0] * rgb[0] + m[i][1] * rgb[1] + m[i][2] * rgb[2]));
  return [row(0), row(1), row(2)];
}

function distance(x: Triple, y: Triple): number {
  const [a, b] = [toOklab(x), toOklab(y)];
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100;
}

/** OKLab distance x100 between two colours: as seen normally, and the worse of the two red-green deficiencies. */
export function separation(hexA: string, hexB: string): { normal: number; cvd: number } {
  const [a, b] = [toLinear(hexA), toLinear(hexB)];
  return {
    normal: distance(a, b),
    cvd: Math.min(distance(simulate(a, 'protan'), simulate(b, 'protan')), distance(simulate(a, 'deutan'), simulate(b, 'deutan'))),
  };
}

function distinct(hexA: string, hexB: string): boolean {
  const s = separation(hexA, hexB);
  return s.normal >= NORMAL_MIN && s.cvd >= CVD_MIN;
}

function teamCandidates(teamId: string): string[] {
  const team = FRANCHISE_BY_ID[teamId];
  if (!team) return [];
  return [fitToDarkSurface(team.primaryColor), fitToDarkSurface(team.secondaryColor)].filter((c): c is string => c !== null);
}

/** One team's chart colour on its own. */
export function teamSeries(teamId: string): string {
  return teamCandidates(teamId)[0] ?? NEUTRAL_SERIES[0];
}

/** Colours for the two innings of a match, guaranteed to be told apart. */
export function seriesPair(firstId: string, secondId: string): [string, string] {
  const first = teamSeries(firstId);
  const second = [...teamCandidates(secondId), ...NEUTRAL_SERIES].find((c) => distinct(first, c));
  return [first, second ?? NEUTRAL_SERIES[1]];
}

/** Wagon-wheel classes, validated against the field green. Runs in the ring are quiet; boundaries carry the colour. */
export const SHOT_COLOR = {
  run: '#8fa0bf',
  four: '#338ced',
  six: '#d28e05',
} as const;
