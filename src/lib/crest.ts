/**
 * Original broadcast-grade team crests, crafted individually per franchise from code and colours.
 *
 * Official franchise logos are registered trademarks and are not redistributed here.
 * When the owner places licensed files in assets-dropin/logos/<teamId>.svg|png|webp and runs
 * `node scripts/assets/fetch-logos.mjs && npm run assets:manifest`, those files automatically
 * replace these original emblems everywhere (UI chips, table boards, LED wall, raised paddles).
 */

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const n = parseInt(value.length === 3 ? value.replace(/./g, '$&$&') : value, 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.587 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Readable ink for text on the given background colour. */
export function inkOn(hex: string): string {
  return luminance(hex) > 0.42 ? '#0b1020' : '#ffffff';
}

export interface CrestTeam {
  id?: string;
  code: string;
  primaryColor: string;
  secondaryColor: string;
}

/** Distinct geometric shield silhouettes for visual separation across all ten franchises. */
const SHAPES: Record<string, string> = {
  CSK: 'M50 4 89 14v34c0 25-17 39-39 48C28 87 11 73 11 48V14Z',
  MI: 'M50 4 90 22l-6 44L50 96 16 66 10 22Z',
  RCB: 'M50 3 88 16v39c0 21-15 33-38 42C27 88 12 76 12 55V16Z',
  KKR: 'M50 4 91 17 85 57 50 96 15 57 9 17Z',
  RR: 'M50 4 88 15 92 48C86 73 70 86 50 96 30 86 14 73 8 48L12 15Z',
  SRH: 'M50 5 92 26 84 68 50 95 16 68 8 26Z',
  GT: 'M50 4 89 18 89 58 50 96 11 58 11 18Z',
  LSG: 'M50 4 92 20 82 64 50 96 18 64 8 20Z',
  DC: 'M50 4 90 14 88 53C84 74 68 87 50 96 32 87 16 74 12 53L10 14Z',
  PBKS: 'M50 4 88 16 86 56C81 76 66 87 50 96 34 87 19 76 14 56L12 16Z',
};

/** Subtle, 100% original heraldic motifs placed behind the team monogram. */
const MOTIFS: Record<string, (c: string) => string> = {
  CSK: (c) => `<path d="M31 32 39 18l11 9 11-9 8 14Z" fill="${c}" opacity=".95"/><circle cx="50" cy="76" r="10" fill="none" stroke="${c}" stroke-width="2.4" opacity=".6"/><path d="M38 76h24" stroke="${c}" stroke-width="2.4" opacity=".6"/>`,
  MI: (c) => `<circle cx="50" cy="50" r="30" fill="none" stroke="${c}" stroke-width="2.6" stroke-dasharray="6 4" opacity=".5"/><path d="M22 72q14-8 28 0t28 0" fill="none" stroke="${c}" stroke-width="4" opacity=".8"/><path d="M30 24h40" stroke="${c}" stroke-width="3" opacity=".65"/>`,
  RCB: (c) => `<path d="M33 29 41 16l9 8 9-8 8 13-5 6H38Z" fill="${c}" opacity=".92"/><path d="M28 74l22 12 22-12" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round" opacity=".85"/>`,
  KKR: (c) => `<path d="M50 14 60 32H40Z" fill="${c}" opacity=".85"/><path d="M22 66 50 84l28-18" fill="none" stroke="${c}" stroke-width="4" opacity=".75"/><path d="M18 32 50 20l32 12" fill="none" stroke="${c}" stroke-width="2.4" opacity=".45"/>`,
  RR: (c) => `<path d="M29 30 37 16l13 10 13-10 8 14-6 5H35Z" fill="${c}" opacity=".95"/><path d="M26 70h48M34 78h32" stroke="${c}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`,
  SRH: (c) => `<g opacity=".78" stroke="${c}" stroke-width="3.2" stroke-linecap="round"><line x1="50" y1="14" x2="50" y2="27"/><line x1="30" y1="20" x2="36" y2="30"/><line x1="70" y1="20" x2="64" y2="30"/><line x1="20" y1="33" x2="30" y2="38"/><line x1="80" y1="33" x2="70" y2="38"/></g><path d="M24 72 50 86l26-14" fill="${c}" opacity=".35"/>`,
  GT: (c) => `<path d="M56 13 38 41h13l-7 19 20-26H50Z" fill="${c}" opacity=".35"/><path d="M20 71 50 85l30-14" fill="none" stroke="${c}" stroke-width="3.5" opacity=".9"/>`,
  LSG: (c) => `<path d="M14 28q20-6 36 8 16-14 36-8-10 16-36 16T14 28Z" fill="${c}" opacity=".45"/><path d="M24 72l26 13 26-13" fill="none" stroke="${c}" stroke-width="3.4" opacity=".85"/>`,
  DC: (c) => `<path d="M24 76V36a26 26 0 0 1 52 0v40" fill="none" stroke="${c}" stroke-width="3.5" opacity=".36"/><path d="M50 16l5 10h-10Z" fill="${c}" opacity=".9"/>`,
  PBKS: (c) => `<path d="M50 14 54 24h10l-8 6 3 10-9-6-9 6 3-10-8-6h10Z" fill="${c}" opacity=".9"/><path d="M24 72q26 15 52 0" fill="none" stroke="${c}" stroke-width="3.5" opacity=".8"/>`,
};

/** SVG markup of the bespoke crest on a 100 × 100 viewBox. */
export function crestSvg(team: CrestTeam): string {
  const code = team.code.toUpperCase();
  const shape = SHAPES[code] ?? SHAPES.CSK;
  const motif = (MOTIFS[code] ?? MOTIFS.CSK)(team.secondaryColor);
  const ink = inkOn(team.primaryColor);
  const isLightInk = ink === '#ffffff';
  const fontSize = code.length >= 4 ? 24 : code.length === 3 ? 30 : 37;
  const key = code.toLowerCase();

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
    '<defs>',
    `<linearGradient id="bg-${key}" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0" stop-color="${team.primaryColor}"/>`,
    `<stop offset="0.58" stop-color="${team.primaryColor}"/>`,
    `<stop offset="1" stop-color="${team.secondaryColor}" stop-opacity="0.92"/>`,
    '</linearGradient>',
    `<linearGradient id="sheen-${key}" x1="0" y1="0" x2="0.8" y2="1">`,
    '<stop offset="0" stop-color="#ffffff" stop-opacity="0.34"/>',
    '<stop offset="0.45" stop-color="#ffffff" stop-opacity="0.06"/>',
    '<stop offset="1" stop-color="#000000" stop-opacity="0.32"/>',
    '</linearGradient>',
    `<clipPath id="clip-${key}"><path d="${shape}"/></clipPath>`,
    '</defs>',
    `<path d="${shape}" fill="url(#bg-${key})"/>`,
    `<g clip-path="url(#clip-${key})">`,
    `<path d="M-8 76 108 24v16L-8 92Z" fill="${team.secondaryColor}" opacity="0.28"/>`,
    `<path d="M-8 22 50 4l58 18v10L50 14-8 32Z" fill="${team.secondaryColor}" opacity="0.3"/>`,
    motif,
    `<path d="${shape}" fill="url(#sheen-${key})"/>`,
    '</g>',
    `<path d="${shape}" fill="none" stroke="${team.secondaryColor}" stroke-width="4.2" stroke-linejoin="round"/>`,
    `<path d="${shape}" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="1.1" stroke-linejoin="round" transform="translate(50 50) scale(0.9) translate(-50 -50)"/>`,
    `<text x="50" y="${54 + fontSize * 0.2}" text-anchor="middle" font-family="'Barlow Condensed','Arial Narrow',Arial,sans-serif" font-weight="800" font-size="${fontSize}" letter-spacing="0.8" fill="${ink}" stroke="${isLightInk ? 'rgba(6,10,19,0.75)' : 'rgba(255,255,255,0.4)'}" stroke-width="${isLightInk ? 3.2 : 1.4}" paint-order="stroke">${code}</text>`,
    '</svg>',
  ].join('');
}

/** The crest as a data URL, usable as an <img> source or a texture image. */
export function crestDataUrl(team: CrestTeam): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(crestSvg(team))}`;
}
