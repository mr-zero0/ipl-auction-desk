import { describe, expect, it } from 'vitest';
import type { AssetManifest } from '@/lib/assets';
import { creditGroups, creditTotal, DATA_CREDITS, DISCLAIMER, safeHttpUrl } from './credits-data';

const manifest: AssetManifest = {
  version: 1,
  classes: {
    photos: [
      {
        id: 'player/virat-kohli', kind: 'player', files: { img: 'photos/players/virat-kohli.webp' },
        source: { name: 'Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:Kohli.jpg', author: 'Jane Doe', licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', attribution: 'Jane Doe, CC BY-SA 4.0, via Wikimedia Commons' },
        meta: { name: 'Virat Kohli' },
      },
      {
        id: 'venue/eden-gardens', kind: 'venue', files: { img: 'photos/venues/eden-gardens.webp' },
        source: { name: 'Wikimedia Commons', url: 'javascript:alert(1)', licence: 'CC BY 2.0' },
      },
    ],
    audio: [
      { id: 'gavel', kind: 'oneshot', files: { ogg: 'audio/gavel.ogg' }, source: { name: 'Example sounds', url: 'https://example.org/gavel', author: 'A. Maker', licence: 'CC0 1.0' } },
    ],
    env: [],
    zeta: [
      { id: 'odd-thing', kind: 'misc', files: {}, source: { name: 'Somewhere', url: 'https://example.org/x', licence: 'MIT' } },
    ],
  },
};

describe('creditGroups', () => {
  it('returns nothing for a missing or empty manifest', () => {
    expect(creditGroups(null)).toEqual([]);
    expect(creditGroups({ version: 1, classes: {} })).toEqual([]);
    expect(creditTotal(creditGroups(null))).toBe(0);
  });

  it('lists known classes in a fixed order, unknown ones after them, and skips empty classes', () => {
    const groups = creditGroups(manifest);
    expect(groups.map((g) => g.cls)).toEqual(['audio', 'photos', 'zeta']);
    expect(groups.map((g) => g.title)).toEqual(['Sound', 'Photographs', 'Zeta']);
    expect(creditTotal(groups)).toBe(4);
  });

  it('carries author, licence and links, and names an asset readably', () => {
    const photos = creditGroups(manifest).find((g) => g.cls === 'photos');
    expect(photos?.rows[0]).toEqual({
      id: 'player/virat-kohli',
      label: 'Virat Kohli',
      author: 'Jane Doe',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      sourceName: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Kohli.jpg',
    });
  });

  it('falls back to the source name for the author, tidies the id into a label, and drops unsafe links', () => {
    const venue = creditGroups(manifest).find((g) => g.cls === 'photos')?.rows[1];
    expect(venue).toEqual({
      id: 'venue/eden-gardens',
      label: 'Eden Gardens',
      author: 'Wikimedia Commons',
      licence: 'CC BY 2.0',
      licenceUrl: null,
      sourceName: 'Wikimedia Commons',
      sourceUrl: null,
    });
  });
});

describe('safeHttpUrl', () => {
  it('lets web links through and nothing else', () => {
    expect(safeHttpUrl('https://example.org/a b')).toBe('https://example.org/a%20b');
    expect(safeHttpUrl('http://example.org')).toBe('http://example.org/');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('/relative/path')).toBeNull();
    expect(safeHttpUrl('')).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
});

describe('fixed credits', () => {
  it('credits Cricsheet through the IPL-DATASET repository', () => {
    const urls = DATA_CREDITS.map((c) => c.url);
    expect(urls).toContain('https://cricsheet.org/');
    expect(urls).toContain('https://github.com/ritesh-ojha/IPL-DATASET');
  });

  it('states that the simulation is unofficial and names the bodies it is not tied to', () => {
    expect(DISCLAIMER).toMatch(/unofficial fan simulation/i);
    expect(DISCLAIMER).toMatch(/BCCI/);
    expect(DISCLAIMER).toMatch(/IPL/);
    expect(DISCLAIMER).toMatch(/franchise/);
    expect(DISCLAIMER).toMatch(/not affiliated with or endorsed by/i);
  });
});
