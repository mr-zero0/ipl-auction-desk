import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuctionAudio, bestVoice, crossfadeLoop, isBigJump, orderBySupport, sampleTakes, speechText } from '@/lib/audio';

describe('sampleTakes', () => {
  it('treats files that differ only by extension as encodings of one recording', () => {
    expect(sampleTakes({ ogg: 'audio/gavel.ogg', m4a: 'audio/gavel.m4a' })).toEqual([['audio/gavel.ogg', 'audio/gavel.m4a']]);
  });

  it('treats different file names as separate takes and ignores files that are not audio', () => {
    expect(sampleTakes({ a: 'audio/clap-1.ogg', b: 'audio/clap-2.ogg', b2: 'audio/clap-2.mp3', wave: 'audio/clap.png' }))
      .toEqual([['audio/clap-1.ogg'], ['audio/clap-2.ogg', 'audio/clap-2.mp3']]);
  });

  it('is empty for an item with no audio files', () => {
    expect(sampleTakes({})).toEqual([]);
    expect(sampleTakes({ img: 'audio/cover.webp' })).toEqual([]);
  });
});

describe('orderBySupport', () => {
  it('puts the encodings the browser can decode first and keeps the given order between equals', () => {
    const canPlay = (mime: string) => (mime.startsWith('audio/mp4') ? 'probably' : mime.startsWith('audio/mpeg') ? 'maybe' : '');
    expect(orderBySupport(['a/x.ogg', 'a/x.mp3', 'a/x.m4a', 'a/x.opus'], canPlay)).toEqual(['a/x.m4a', 'a/x.mp3', 'a/x.ogg', 'a/x.opus']);
  });
});

describe('bestVoice', () => {
  const voice = (name: string, lang: string, extra: { default?: boolean; localService?: boolean } = {}) => ({ name, lang, ...extra });

  it('returns null when there is no English voice', () => {
    expect(bestVoice([])).toBeNull();
    expect(bestVoice([voice('Microsoft Hortense - French (France)', 'fr-FR', { default: true })])).toBeNull();
  });

  it('prefers a natural voice to the robotic default', () => {
    const picked = bestVoice([
      voice('Microsoft David - English (United States)', 'en-US', { default: true, localService: true }),
      voice('Microsoft Sonia Online (Natural) - English (United Kingdom)', 'en-GB'),
      voice('Microsoft Zira - English (United States)', 'en-US', { localService: true }),
    ]);
    expect(picked?.name).toMatch(/Sonia/);
  });

  it('prefers an Indian or British accent among voices of the same quality', () => {
    const natural = bestVoice([
      voice('Microsoft Aria Online (Natural) - English (United States)', 'en-US'),
      voice('Microsoft Neerja Online (Natural) - English (India)', 'en-IN'),
      voice('Microsoft Sonia Online (Natural) - English (United Kingdom)', 'en-GB'),
    ]);
    expect(natural?.name).toMatch(/Neerja/);
    const google = bestVoice([voice('Google US English', 'en-US'), voice('Google UK English Male', 'en-GB')]);
    expect(google?.name).toBe('Google UK English Male');
  });

  it('never picks a novelty voice while an ordinary one exists, and accepts underscore language tags', () => {
    const picked = bestVoice([voice('Bad News', 'en_US'), voice('Zarvox', 'en_US'), voice('Samantha', 'en_US')]);
    expect(picked?.name).toBe('Samantha');
  });
});

describe('speechText', () => {
  it('reads money the way an auctioneer says it', () => {
    expect(speechText('₹2.20 Cr with Mumbai Indians.')).toBe('2.2 crore with Mumbai Indians.');
    expect(speechText('Rashid Khan, Afghanistan. Base price ₹2.00 Cr.')).toBe('Rashid Khan, Afghanistan. Base price 2 crore.');
    expect(speechText('Base price ₹30 L.')).toBe('Base price 30 lakh.');
  });

  it('says SOLD and UNSOLD as words, not letters', () => {
    expect(speechText('SOLD to Chennai Super Kings for ₹14.25 Cr!')).toBe('Sold to Chennai Super Kings for 14.25 crore!');
    expect(speechText('Phil Salt goes UNSOLD.')).toBe('Phil Salt goes unsold.');
  });
});

describe('isBigJump', () => {
  it('is false for an opening bid and for a single step up the ladder', () => {
    expect(isBigJump(null, 200)).toBe(false);
    expect(isBigJump(200, 220)).toBe(false);
    expect(isBigJump(220, 260)).toBe(false);
  });

  it('is true for a jump of three steps or more', () => {
    expect(isBigJump(200, 260)).toBe(true);
    expect(isBigJump(500, 600)).toBe(true);
  });

  it('is true when a bid crosses a five-crore mark from ten crore upwards', () => {
    expect(isBigJump(975, 1000)).toBe(true);
    expect(isBigJump(1475, 1500)).toBe(true);
    expect(isBigJump(475, 500)).toBe(false);
    expect(isBigJump(1000, 1025)).toBe(false);
  });
});

describe('crossfadeLoop', () => {
  it('shortens the recording by the fade and makes the end run into the start', () => {
    const data = Float32Array.from({ length: 100 }, (_, i) => i);
    const out = crossfadeLoop(data, 10);
    expect(out).toHaveLength(90);
    // Where the loop wraps, the next sample after the last is the one that followed it in the recording.
    expect(out[89]).toBe(89);
    expect(out[0]).toBe(90);
    // Past the fade the recording is untouched.
    expect(out[10]).toBe(10);
    expect(out[50]).toBe(50);
  });

  it('leaves a recording that is too short for the fade alone', () => {
    const data = Float32Array.from([1, 2, 3]);
    expect(Array.from(crossfadeLoop(data, 10))).toEqual([1, 2, 3]);
  });
});

describe('sample playback', () => {
  const manifest = {
    version: 1,
    classes: {
      audio: [
        { id: 'gavel', kind: 'oneshot', files: { ogg: 'audio/gavel.ogg' }, source: { name: 'Test', url: 'https://example.org', licence: 'CC0 1.0' } },
        { id: 'hall-ambience', kind: 'loop', files: { ogg: 'audio/hall.ogg' }, source: { name: 'Test', url: 'https://example.org', licence: 'CC0 1.0' } },
        { id: 'broken', kind: 'oneshot', files: { ogg: 'audio/broken.ogg' }, source: { name: 'Test', url: 'https://example.org', licence: 'CC0 1.0' } },
      ],
    },
  };

  const started: Array<{ loop: boolean }> = [];
  let decodes = 0;
  const requested: string[] = [];

  class FakeParam {
    value = 1;
    setValueAtTime() {}
    setTargetAtTime() {}
    linearRampToValueAtTime() {}
    exponentialRampToValueAtTime() {}
    cancelScheduledValues() {}
  }
  class FakeNode {
    gain = new FakeParam();
    frequency = new FakeParam();
    type = '';
    buffer: unknown = null;
    loop = false;
    connect<T>(next: T): T { return next; }
    disconnect() {}
    start() { started.push({ loop: this.loop }); }
    stop() {}
  }
  class FakeContext {
    currentTime = 0;
    sampleRate = 8000;
    destination = new FakeNode();
    resume() { return Promise.resolve(); }
    createGain() { return new FakeNode(); }
    createBufferSource() { return new FakeNode(); }
    createBiquadFilter() { return new FakeNode(); }
    createOscillator() { return new FakeNode(); }
    createBuffer(channels: number, length: number, sampleRate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c] };
    }
    decodeAudioData(bytes: ArrayBuffer) {
      decodes += 1;
      if (bytes.byteLength === 1) return Promise.reject(new Error('cannot decode'));
      return Promise.resolve(this.createBuffer(1, 16000, 8000));
    }
  }

  beforeEach(() => {
    started.length = 0;
    requested.length = 0;
    decodes = 0;
    vi.stubGlobal('window', { AudioContext: FakeContext });
    vi.stubGlobal('fetch', (url: string) => {
      requested.push(url);
      if (url === '/assets/manifest.json') return Promise.resolve({ ok: true, json: () => Promise.resolve(manifest) });
      if (url.endsWith('broken.ogg')) return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) });
      if (url.startsWith('/assets/audio/')) return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(64)) });
      return Promise.resolve({ ok: false, status: 404 });
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('returns false before the audio context has been unlocked', () => {
    const audio = new AuctionAudio();
    expect(audio.play('gavel')).toBe(false);
    expect(audio.loop('hall-ambience', true)).toBe(false);
  });

  it('returns false while a sample is still loading, then plays it from the cache', async () => {
    const audio = new AuctionAudio();
    audio.unlock();
    expect(audio.play('gavel')).toBe(false);
    await audio.preload(['gavel']);
    expect(audio.play('gavel')).toBe(true);
    expect(audio.play('gavel', { gain: 0.5 })).toBe(true);
    expect(started).toHaveLength(2);
    expect(decodes).toBe(1);
    expect(requested.filter((url) => url.endsWith('gavel.ogg'))).toHaveLength(1);
  });

  it('returns false for a sample the manifest does not have, and for one that cannot be decoded', async () => {
    const audio = new AuctionAudio();
    audio.unlock();
    await audio.preload(['nope', 'broken']);
    expect(audio.play('nope')).toBe(false);
    expect(audio.play('broken')).toBe(false);
    expect(audio.loop('nope', true)).toBe(false);
    expect(audio.has('nope')).toBe(false);
    expect(audio.has('broken')).toBe(false);
    expect(started).toHaveLength(0);
  });

  it('starts a loop once and stops it again', async () => {
    const audio = new AuctionAudio();
    audio.unlock();
    await audio.preload(['hall-ambience']);
    expect(audio.loop('hall-ambience', true, { gain: 0.4 })).toBe(true);
    expect(audio.loop('hall-ambience', true)).toBe(true);
    expect(started).toEqual([{ loop: true }]);
    expect(audio.loop('hall-ambience', false)).toBe(true);
    expect(audio.loop('hall-ambience', false)).toBe(false);
  });

  it('starts a loop that was asked for while its sample was still loading', async () => {
    const audio = new AuctionAudio();
    audio.unlock();
    await audio.preload([]);
    expect(audio.loop('hall-ambience', true)).toBe(true);
    expect(started).toHaveLength(0);
    await audio.preload(['hall-ambience']);
    expect(started).toEqual([{ loop: true }]);
  });

  it('does not start a pending loop that was cancelled before its sample arrived', async () => {
    const audio = new AuctionAudio();
    audio.unlock();
    await audio.preload([]);
    expect(audio.loop('hall-ambience', true)).toBe(true);
    audio.loop('hall-ambience', false);
    await audio.preload(['hall-ambience']);
    expect(started).toHaveLength(0);
  });

  it('uses the recorded gavel for the hammer when it is there, and synthesis when it is not', async () => {
    const withSample = new AuctionAudio();
    withSample.unlock();
    await withSample.preload(['gavel']);
    withSample.gavel();
    expect(started).toHaveLength(1);

    started.length = 0;
    const without = new AuctionAudio();
    without.unlock();
    await without.preload(['applause-short']);
    without.applause();
    // The synthesised applause is a noise burst: one buffer source and no sample request.
    expect(started.length).toBeGreaterThan(0);
    expect(requested.some((url) => url.includes('applause'))).toBe(false);
  });
});
