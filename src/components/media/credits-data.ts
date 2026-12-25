import type { AssetItem, AssetManifest } from '@/lib/assets';
import { safeHttpUrl } from './safe-url';

export { safeHttpUrl };

/**
 * What the credits screen shows: one group per asset class in the manifest, plus
 * the fixed credits that are not files under /assets (match data, typefaces).
 * The manifest is built from downloaded indexes, so every link in it is treated
 * as data and only http(s) addresses are ever turned into links.
 */
export interface CreditRow {
  id: string;
  label: string;
  author: string;
  licence: string;
  licenceUrl: string | null;
  sourceName: string;
  sourceUrl: string | null;
}

export interface CreditGroup {
  cls: string;
  title: string;
  blurb: string;
  rows: CreditRow[];
}

export interface FixedCredit {
  title: string;
  detail: string;
  author: string;
  licence: string;
  licenceUrl: string;
  url: string;
}

const CLASS_ORDER = ['env', 'textures', 'props', 'people', 'audio', 'photos', 'logos'];

const CLASS_TEXT: Record<string, { title: string; blurb: string }> = {
  env: { title: 'Environments and lighting', blurb: 'Photographed 360° panoramas that light the auction hall and the stadium.' },
  textures: { title: 'Surface materials', blurb: 'Scanned materials on floors, walls, cloth, grass and the pitch.' },
  props: { title: 'Furniture and set models', blurb: 'Chairs, tables, the lectern, the gavel and the other set pieces.' },
  people: { title: 'People and motion capture', blurb: 'Rigged figures and motion-capture clips for the delegations and the auctioneer.' },
  audio: { title: 'Sound', blurb: 'Recorded room tone, applause, crowd and bat-on-ball sounds.' },
  photos: { title: 'Photographs', blurb: 'Portraits of players and pictures of the home grounds.' },
  logos: { title: 'Team artwork', blurb: 'Artwork supplied under licence by the operator of this copy.' },
};

const clean = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function labelOf(item: AssetItem): string {
  const named = clean(item.meta?.name) || clean(item.meta?.title);
  if (named) return named;
  const tail = item.id.slice(item.id.lastIndexOf('/') + 1);
  return tail.split(/[-_]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ') || item.id;
}

function rowOf(item: AssetItem): CreditRow {
  const sourceName = clean(item.source?.name) || 'Unknown source';
  return {
    id: item.id,
    label: labelOf(item),
    author: clean(item.source?.author) || sourceName,
    licence: clean(item.source?.licence) || 'Licence not recorded',
    licenceUrl: safeHttpUrl(item.source?.licenceUrl),
    sourceName,
    sourceUrl: safeHttpUrl(item.source?.url),
  };
}

/** Every asset in the manifest, grouped by class: the known classes in a fixed order, then any others by name. */
export function creditGroups(manifest: AssetManifest | null): CreditGroup[] {
  const classes = manifest?.classes ?? {};
  const names = [
    ...CLASS_ORDER.filter((cls) => cls in classes),
    ...Object.keys(classes).filter((cls) => !CLASS_ORDER.includes(cls)).sort(),
  ];
  return names
    .filter((cls) => Array.isArray(classes[cls]) && classes[cls].length > 0)
    .map((cls) => ({
      cls,
      title: CLASS_TEXT[cls]?.title ?? cls[0].toUpperCase() + cls.slice(1),
      blurb: CLASS_TEXT[cls]?.blurb ?? '',
      rows: classes[cls].map(rowOf),
    }));
}

export const creditTotal = (groups: CreditGroup[]): number => groups.reduce((sum, group) => sum + group.rows.length, 0);

export const DISCLAIMER =
  'This is an unofficial fan simulation. It is not affiliated with or endorsed by the Board of Control for Cricket in India (BCCI), '
  + 'the Indian Premier League (IPL) or any franchise. Team and player names are used only to identify them. '
  + 'The crests are original drawings made for this simulation; any official artwork on screen has been supplied under licence by the operator of this copy. '
  + 'Career figures come from public ball-by-ball records. Prices, bids, squads and results are simulated.';

export const DATA_CREDITS: FixedCredit[] = [
  {
    title: 'Cricsheet',
    detail: 'Ball-by-ball records of every IPL match from 2008 to 2026. Every career figure, player profile and match-engine calibration is computed from them.',
    author: 'Stephen Rushe, Cricsheet',
    licence: 'Open Data Commons Attribution License 1.0',
    licenceUrl: 'https://opendatacommons.org/licenses/by/1-0/',
    url: 'https://cricsheet.org/',
  },
  {
    title: 'IPL-DATASET',
    detail: 'The collected Cricsheet match files and player details, as published on GitHub, through which the records were obtained.',
    author: 'Ritesh Ojha',
    licence: 'MIT',
    licenceUrl: 'https://opensource.org/license/mit',
    url: 'https://github.com/ritesh-ojha/IPL-DATASET',
  },
];

export const TYPE_CREDIT: FixedCredit = {
  title: 'Barlow and Barlow Condensed',
  detail: 'The typefaces used throughout.',
  author: 'Jeremy Tribby',
  licence: 'SIL Open Font License 1.1',
  licenceUrl: 'https://openfontlicense.org/open-font-license-official-text/',
  url: 'https://github.com/jpt/barlow',
};

/** Open-source libraries the app is built with, all under permissive licences. */
export const BUILT_WITH = 'Next.js, React, three.js, React Three Fiber, drei, postprocessing, Zustand, Immer, Motion and Tailwind CSS';
