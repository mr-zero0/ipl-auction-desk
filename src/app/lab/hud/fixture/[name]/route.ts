/**
 * Stand-in media for the HUD lab (/lab/hud?fixture=1): a drawn portrait and a few
 * generated sounds, so the photograph and sample code paths can be exercised before
 * (or without) the real assets. Nothing here is a real photograph or recording.
 */

const SAMPLE_RATE = 22050;

/** Small deterministic generator, so a fixture sounds the same on every request. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function wav(samples: Float32Array): ArrayBuffer {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  }
  return bytes;
}

function sound(name: string): Float32Array | null {
  const random = makeRandom(name.length * 7919);
  const fill = (seconds: number, at: (t: number, i: number) => number) => {
    const out = new Float32Array(Math.floor(seconds * SAMPLE_RATE));
    for (let i = 0; i < out.length; i++) out[i] = at(i / SAMPLE_RATE, i);
    return out;
  };
  if (name === 'gavel') {
    return fill(0.4, (t) => Math.exp(-t * 22) * (Math.sin(2 * Math.PI * (190 - 260 * t) * t) * 0.8 + (random() * 2 - 1) * 0.35 * Math.exp(-t * 60)));
  }
  if (name === 'hall-ambience') {
    let last = 0;
    return fill(6, (t) => {
      last = (last + 0.03 * (random() * 2 - 1)) / 1.03;
      // A slow swell makes a badly joined loop easy to hear.
      return last * 4 * (0.6 + 0.4 * Math.sin(2 * Math.PI * t / 6));
    });
  }
  if (name === 'applause-short' || name === 'applause-long') {
    const seconds = name === 'applause-long' ? 3.5 : 1.8;
    let level = 0;
    return fill(seconds, (t) => {
      if (random() < 260 / SAMPLE_RATE) level = 0.5 + random() * 0.5;
      level *= 0.994;
      return (random() * 2 - 1) * level * Math.min(1, t * 8) * (1 - t / seconds) ** 1.5 * 0.7;
    });
  }
  if (name === 'crowd-gasp') {
    let last = 0;
    return fill(0.7, (t) => {
      last = (last + 0.2 * (random() * 2 - 1)) / 1.2;
      return last * 3 * Math.min(1, t * 9) * Math.exp(-t * 4);
    });
  }
  return null;
}

function portrait(seed: number): string {
  const skin = ['#c68e63', '#a8744c', '#e0b08c'][seed % 3];
  const shirt = ['#1d4ed8', '#b91c1c', '#facc15'][seed % 3];
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 600" width="480" height="600">',
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c8ea8"/><stop offset="1" stop-color="#39465a"/></linearGradient></defs>',
    '<rect width="480" height="600" fill="url(#bg)"/>',
    `<path d="M60 600c0-150 70-230 180-230s180 80 180 230z" fill="${shirt}"/>`,
    `<rect x="205" y="300" width="70" height="90" rx="30" fill="${skin}"/>`,
    `<ellipse cx="240" cy="215" rx="92" ry="112" fill="${skin}"/>`,
    '<path d="M148 190c0-80 50-110 92-110s92 30 92 110c-30-40-60-52-92-52s-62 12-92 52z" fill="#1c1f26"/>',
    '<circle cx="205" cy="220" r="9" fill="#1c1f26"/><circle cx="275" cy="220" r="9" fill="#1c1f26"/>',
    '<path d="M205 272q35 22 70 0" fill="none" stroke="#1c1f26" stroke-width="7" stroke-linecap="round"/>',
    '<text x="240" y="585" text-anchor="middle" font-family="Arial, sans-serif" font-size="26" font-weight="700" fill="#ffffff" opacity=".85">LAB FIXTURE</text>',
    '</svg>',
  ].join('');
}

export async function GET(_request: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const svg = /^portrait-(\d)\.svg$/.exec(name);
  if (svg) return new Response(portrait(Number(svg[1])), { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' } });
  const audio = /^([a-z-]+)\.wav$/.exec(name);
  const samples = audio ? sound(audio[1]) : null;
  if (samples) return new Response(wav(samples), { headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store' } });
  return new Response('Not found', { status: 404 });
}
