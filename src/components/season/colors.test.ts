import { describe, expect, it } from 'vitest';
import { FRANCHISES } from '@/data/franchises';
import { CHART_SURFACE, fitToDarkSurface, separation, seriesPair, teamSeries } from './colors';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('chart series colours', () => {
  it('keeps the two innings of every possible fixture apart, for normal and colour-blind vision', () => {
    for (const a of FRANCHISES) {
      for (const b of FRANCHISES) {
        if (a.id === b.id) continue;
        const [first, second] = seriesPair(a.id, b.id);
        const s = separation(first, second);
        expect(s.normal, `${a.id} v ${b.id}: ${first} ${second}`).toBeGreaterThanOrEqual(15);
        expect(s.cvd, `${a.id} v ${b.id}: ${first} ${second}`).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('gives every team a mark that stands out from the chart surface', () => {
    for (const team of FRANCHISES) {
      expect(contrast(teamSeries(team.id), CHART_SURFACE), team.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('rejects colours too grey to carry identity and keeps a hue when it steps the lightness', () => {
    expect(fitToDarkSurface('#334155')).toBeNull();
    const yellow = fitToDarkSurface('#FACC15');
    expect(yellow).not.toBeNull();
    expect(separation(yellow ?? '#000000', '#FACC15').normal).toBeLessThan(25);
  });

  it('is stable: the same fixture always gets the same colours', () => {
    expect(seriesPair('mi', 'dc')).toEqual(seriesPair('mi', 'dc'));
    expect(seriesPair('mi', 'dc')[0]).toBe(teamSeries('mi'));
  });
});
