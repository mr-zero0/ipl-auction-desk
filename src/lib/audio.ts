'use client';

import { assetUrl, findAsset, loadManifest, type AssetManifest } from '@/lib/assets';
import { bidIncrement } from '@/lib/rules';

/**
 * Sound for the auction and the matches.
 *
 * Recorded samples come from the asset manifest (class "audio"). Nothing is
 * downloaded until something asks for it: the first request fetches and decodes
 * the sample, and it is kept in memory from then on. Every auction effect also
 * has a synthesised version, used whenever its sample is absent or not ready,
 * so the app is never silent for want of a file.
 */

const AUDIO_FILE = /\.(ogg|oga|opus|webm|m4a|mp4|aac|mp3|wav|flac)$/i;

const MIME: Record<string, string> = {
  ogg: 'audio/ogg; codecs="vorbis"', oga: 'audio/ogg; codecs="vorbis"', opus: 'audio/ogg; codecs="opus"',
  webm: 'audio/webm; codecs="opus"', m4a: 'audio/mp4; codecs="mp4a.40.2"', mp4: 'audio/mp4; codecs="mp4a.40.2"',
  aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac',
};

/** Samples the auction hall uses; warmed up when the hall opens so the first hammer already has its recording. */
const AUCTION_SAMPLES = ['hall-ambience', 'gavel', 'applause-short', 'applause-long', 'crowd-gasp'];
const HALL_AMBIENCE = 'hall-ambience';
const HALL_AMBIENCE_GAIN = 0.55;
const LOOP_FADE_IN_SECONDS = 0.8;
const LOOP_FADE_OUT_SECONDS = 0.5;
const LOOP_CROSSFADE_SECONDS = 2;
/** From ten crore upwards (money is in lakhs) every further five crore is a mark the room reacts to. */
const MILESTONE_FROM = 1000;
const MILESTONE_STEP = 500;
const BIG_JUMP_STEPS = 3;

const extensionOf = (path: string): string => (AUDIO_FILE.exec(path)?.[1] ?? '').toLowerCase();

/**
 * The recordings of one manifest item. Files that differ only by extension are
 * encodings of the same recording; different file names are alternative takes,
 * one of which is picked at random each time so a sound does not repeat exactly.
 */
export function sampleTakes(files: Record<string, string>): string[][] {
  const takes = new Map<string, string[]>();
  for (const path of Object.values(files)) {
    if (typeof path !== 'string' || !AUDIO_FILE.test(path)) continue;
    const stem = path.replace(AUDIO_FILE, '');
    const encodings = takes.get(stem);
    if (encodings) encodings.push(path);
    else takes.set(stem, [path]);
  }
  return [...takes.values()];
}

/** One take's encodings, those the browser says it can decode first; the given order decides between equals. */
export function orderBySupport(paths: string[], canPlay: (mime: string) => string): string[] {
  const rank = (path: string) => {
    const answer = canPlay(MIME[extensionOf(path)] ?? '');
    return answer === 'probably' ? 2 : answer === 'maybe' ? 1 : 0;
  };
  return paths.map((path, index) => ({ path, index, rank: rank(path) }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map((entry) => entry.path);
}

/**
 * Turns a recording into one that loops without a seam: its last `fade` samples
 * are blended into its first, and the result is shorter by that much. Where the
 * loop wraps, the sound carries on exactly as the recording did.
 */
export function crossfadeLoop(data: Float32Array, fade: number): Float32Array {
  if (fade <= 0 || data.length < fade * 2) return data;
  const length = data.length - fade;
  const out = data.slice(0, length);
  for (let i = 0; i < fade; i++) {
    const angle = (i / fade) * (Math.PI / 2);
    // Equal-power curves: the two halves are unrelated sound, so this keeps the loudness level through the blend.
    out[i] = data[length + i] * Math.cos(angle) + data[i] * Math.sin(angle);
  }
  return out;
}

export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

const NOVELTY_VOICE = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|fred|junior|kathy|ralph)\b/i;

function voiceScore(voice: VoiceLike): number {
  const lang = voice.lang.replace('_', '-').toLowerCase();
  let score = 0;
  // How human the voice sounds matters most.
  if (/natural|neural/i.test(voice.name)) score += 60;
  else if (/premium|enhanced|siri/i.test(voice.name)) score += 45;
  else if (/^google\b/i.test(voice.name)) score += 30;
  if (/espeak/i.test(voice.name)) score -= 40;
  if (/compact/i.test(voice.name)) score -= 10;
  if (NOVELTY_VOICE.test(voice.name)) score -= 200;
  // Then the accent: the auctioneers of this auction have been Indian and British.
  if (lang.startsWith('en-in')) score += 18;
  else if (lang.startsWith('en-gb')) score += 14;
  else if (lang.startsWith('en-au')) score += 8;
  else if (/^en-(za|nz|ie|sg)/.test(lang)) score += 6;
  else if (lang.startsWith('en-us')) score += 4;
  if (voice.localService) score += 2;
  if (voice.default) score += 1;
  return score;
}

/** The most natural English voice on offer, or null when the browser has no English voice. */
export function bestVoice<T extends VoiceLike>(voices: readonly T[]): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;
  for (const voice of voices) {
    if (!/^en([-_]|$)/i.test(voice.lang)) continue;
    const score = voiceScore(voice);
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }
  return best;
}

/** A callout rewritten for speech: money in words, and SOLD said as a word rather than spelled out. */
export function speechText(callout: string): string {
  return callout
    .replace(/₹\s?(\d+(?:\.\d+)?)\s?Cr\b/g, (_, amount: string) => `${parseFloat(amount)} crore`)
    .replace(/₹\s?(\d+(?:\.\d+)?)\s?L\b/g, (_, amount: string) => `${parseFloat(amount)} lakh`)
    .replace(/₹/g, '')
    .replace(/\bUNSOLD\b/g, 'unsold')
    .replace(/\bSOLD\b/g, 'Sold');
}

/**
 * Whether a bid is one the room reacts to: a jump of three or more steps of the
 * ladder, or a bid that crosses a five-crore mark from ten crore upwards.
 */
export function isBigJump(previous: number | null, amount: number): boolean {
  if (previous === null) return false;
  const crossesMark = amount >= MILESTONE_FROM && Math.floor(amount / MILESTONE_STEP) > Math.floor(previous / MILESTONE_STEP);
  return crossesMark || amount - previous >= BIG_JUMP_STEPS * bidIncrement(previous);
}

function decode(ctx: AudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    // Older Safari only has the callback form; everything else also returns a promise.
    const pending = ctx.decodeAudioData(bytes, resolve, reject) as Promise<AudioBuffer> | undefined;
    if (pending && typeof pending.then === 'function') pending.then(resolve, reject);
  });
}

function canPlay(mime: string): string {
  if (typeof Audio === 'undefined' || !mime) return 'maybe';
  return new Audio().canPlayType(mime);
}

interface LoopVoice {
  source: AudioBufferSourceNode | null;
  amp: GainNode | null;
  gain: number;
}

export class AuctionAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private listener = { x: 0, z: 10, yaw: Math.PI };
  /** Synthesised room tone, used only when there is no recorded hall ambience. */
  private ambient: AudioBufferSourceNode | null = null;
  private ambientWanted = false;
  private muted = false;

  private manifest: AssetManifest | null = null;
  private samples = new Map<string, AudioBuffer[]>();
  private loading = new Map<string, Promise<AudioBuffer[] | null>>();
  private failed = new Set<string>();
  private lastTake = new Map<string, number>();
  private loops = new Map<string, LoopVoice>();
  private loopReady = new Set<string>();

  private voice: SpeechSynthesisVoice | null | undefined;
  private voiceWatched = false;
  private rejectedVoices = new Set<string>();

  /** Must be called from a user gesture; browsers refuse to start audio otherwise. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    if (typeof window === 'undefined') return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(this.ctx.destination);
    // Lightweight procedural ballroom impulse response (~1.1s, computed once) for subtle natural acoustics.
    if (typeof this.ctx.createConvolver === 'function') {
      try {
        const rate = this.ctx.sampleRate;
        const len = Math.floor(rate * 1.1);
        const ir = this.ctx.createBuffer(2, len, rate);
        for (let ch = 0; ch < 2; ch += 1) {
          const data = ir.getChannelData(ch);
          for (let i = 0; i < len; i += 1) {
            const decay = Math.pow(1 - i / len, 3.2);
            data[i] = (Math.random() * 2 - 1) * decay;
          }
        }
        const conv = this.ctx.createConvolver();
        conv.buffer = ir;
        const send = this.ctx.createGain();
        send.gain.value = 0.16;
        conv.connect(send).connect(this.master);
        this.reverb = conv;
      } catch {
        this.reverb = null;
      }
    }
    // Learn what recordings exist now, so later calls can answer at once.
    void this.preload([]);
  }

  /** Update the FPP camera position & facing yaw so rival bids pan cleanly left/right as you look around 360°. */
  setListener(x: number, z: number, yaw: number) {
    this.listener.x = x;
    this.listener.z = z;
    this.listener.yaw = yaw;
  }

  /** Compute stereo pan (-0.85..+0.85) for a world (x, z) point relative to the user's current camera heading. */
  panFor(x: number, z: number): number {
    const dx = x - this.listener.x;
    const dz = z - this.listener.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return 0;
    // Camera looks toward (sin(yaw), cos(yaw)), so camera right vector is (-cos(yaw), sin(yaw)).
    const rightX = -Math.cos(this.listener.yaw);
    const rightZ = Math.sin(this.listener.yaw);
    const dot = (dx * rightX + dz * rightZ) / len;
    return Math.max(-0.85, Math.min(0.85, dot));
  }

  private route(node: AudioNode, pan = 0, wet = false) {
    if (!this.ctx || !this.master) return;
    let out: AudioNode = node;
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(panner);
      out = panner;
    }
    out.connect(this.master);
    if (wet && this.reverb) out.connect(this.reverb);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
    if (muted && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  private manifestReady(): Promise<AssetManifest> {
    return loadManifest().then((manifest) => {
      this.manifest = manifest;
      return manifest;
    });
  }

  private async decodeTakes(manifest: AssetManifest, id: string): Promise<AudioBuffer[]> {
    const item = findAsset(manifest, 'audio', id);
    const ctx = this.ctx;
    if (!item || !ctx) return [];
    const takes: AudioBuffer[] = [];
    for (const encodings of sampleTakes(item.files)) {
      for (const path of orderBySupport(encodings, canPlay)) {
        try {
          const response = await fetch(assetUrl(path));
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          takes.push(await decode(ctx, await response.arrayBuffer()));
          break;
        } catch (error) {
          // The next encoding of this take may still work; with none left the effect is synthesised instead.
          console.warn(`Sound sample ${path} could not be loaded`, error);
        }
      }
    }
    return takes;
  }

  private load(id: string): Promise<AudioBuffer[] | null> {
    const ready = this.samples.get(id);
    if (ready) return Promise.resolve(ready);
    if (this.failed.has(id)) return Promise.resolve(null);
    const running = this.loading.get(id);
    if (running) return running;
    const job = this.manifestReady()
      .then((manifest) => this.decodeTakes(manifest, id))
      .then((takes) => {
        this.loading.delete(id);
        if (takes.length > 0) {
          this.samples.set(id, takes);
          return takes;
        }
        // Without an audio context nothing could be decoded yet: leave the question open until there is one.
        if (this.ctx) this.failed.add(id);
        return null;
      });
    this.loading.set(id, job);
    return job;
  }

  /**
   * Fetch and decode samples ahead of their first use, for example the match sounds
   * when a match screen opens. Resolves when each is ready or known to be missing.
   */
  preload(ids: string[]): Promise<void> {
    return this.manifestReady()
      .then(() => Promise.all(ids.map((id) => this.load(id))))
      .then(() => undefined);
  }

  /** Whether a recorded sample with this id exists: decoded already, or listed in the manifest and not yet found broken. */
  has(id: string): boolean {
    if (this.samples.has(id)) return true;
    return !this.failed.has(id) && !!findAsset(this.manifest, 'audio', id);
  }

  private sampleGain(id: string): number {
    const gain = findAsset(this.manifest, 'audio', id)?.meta?.gain;
    return typeof gain === 'number' && Number.isFinite(gain) && gain > 0 ? gain : 1;
  }

  private fire(id: string, gain: number, delay: number, wet = false, pan = 0): boolean {
    if (!this.ctx || !this.master) return false;
    const takes = this.samples.get(id);
    if (!takes) {
      // Not decoded yet: start fetching it for next time and let the caller synthesise this one.
      if (!this.failed.has(id)) void this.load(id);
      return false;
    }
    let index = 0;
    if (takes.length > 1) {
      index = Math.floor(Math.random() * takes.length);
      if (index === this.lastTake.get(id)) index = (index + 1) % takes.length;
      this.lastTake.set(id, index);
    }
    const source = this.ctx.createBufferSource();
    const amp = this.ctx.createGain();
    source.buffer = takes[index];
    amp.gain.value = gain * this.sampleGain(id);
    source.connect(amp);
    this.route(amp, pan, wet);
    source.start(this.ctx.currentTime + delay);
    return true;
  }

  /**
   * Play a recorded one-shot from the asset manifest (class "audio"), for example
   * 'bat-hit', 'crowd-cheer', 'crowd-roar-big', 'crowd-groan', 'stumps', 'applause-short'.
   * Returns false when no sample with that id is available (it is missing, or still
   * being fetched after its first request), so the caller can synthesise.
   */
  play(id: string, options: { gain?: number } = {}): boolean {
    return this.fire(id, options.gain ?? 1, 0);
  }

  private seamless(id: string, buffer: AudioBuffer): AudioBuffer {
    if (!this.ctx || this.loopReady.has(id)) return buffer;
    this.loopReady.add(id);
    if (findAsset(this.manifest, 'audio', id)?.meta?.seamless === true) return buffer;
    const fade = Math.floor(Math.min(LOOP_CROSSFADE_SECONDS, buffer.duration / 4) * buffer.sampleRate);
    if (fade < buffer.sampleRate / 10) return buffer;
    const out = this.ctx.createBuffer(buffer.numberOfChannels, buffer.length - fade, buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      out.getChannelData(channel).set(crossfadeLoop(buffer.getChannelData(channel), fade));
    }
    this.samples.set(id, [out]);
    return out;
  }

  private startLoop(id: string, voice: LoopVoice, buffer: AudioBuffer) {
    if (!this.ctx || !this.master) return;
    const source = this.ctx.createBufferSource();
    const amp = this.ctx.createGain();
    const now = this.ctx.currentTime;
    source.buffer = this.seamless(id, buffer);
    source.loop = true;
    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(voice.gain * this.sampleGain(id), now + LOOP_FADE_IN_SECONDS);
    source.connect(amp).connect(this.master);
    source.start();
    voice.source = source;
    voice.amp = amp;
  }

  /**
   * Start or stop a recorded ambience loop, for example 'hall-ambience' or 'stadium-ambience'.
   * Starting returns false when there is no such sample, so the caller can synthesise; a sample
   * that is still being fetched starts by itself once it arrives. Stopping returns whether it was on.
   */
  loop(id: string, on: boolean, options: { gain?: number } = {}): boolean {
    const current = this.loops.get(id);
    if (!on) {
      if (!current) return false;
      this.loops.delete(id);
      if (current.source && current.amp && this.ctx) {
        const now = this.ctx.currentTime;
        current.amp.gain.cancelScheduledValues(now);
        current.amp.gain.setTargetAtTime(0, now, LOOP_FADE_OUT_SECONDS / 4);
        current.source.stop(now + LOOP_FADE_OUT_SECONDS);
      }
      return true;
    }
    if (!this.ctx || !this.master) return false;
    const gain = options.gain ?? 1;
    if (current) {
      current.gain = gain;
      if (current.amp) current.amp.gain.setTargetAtTime(gain * this.sampleGain(id), this.ctx.currentTime, 0.2);
      return true;
    }
    if (!this.has(id)) {
      // The manifest may simply not have arrived yet: fetch it so that a later call can succeed.
      if (!this.manifest) void this.preload([]);
      return false;
    }
    const voice: LoopVoice = { source: null, amp: null, gain };
    this.loops.set(id, voice);
    const ready = this.samples.get(id);
    if (ready) {
      this.startLoop(id, voice, ready[0]);
    } else {
      void this.load(id).then((takes) => {
        if (this.loops.get(id) !== voice) return;
        if (takes) this.startLoop(id, voice, takes[0]);
        else this.loops.delete(id);
      });
    }
    return true;
  }

  private noise(seconds: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * seconds), this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Brown noise: integrated white noise sounds like a distant crowd rather than hiss.
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    return buffer;
  }

  private tone(freq: number, start: number, duration: number, gain: number, type: OscillatorType = 'sine', endFreq?: number, pan = 0, wet = false) {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    const t = this.ctx.currentTime + start;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp);
    this.route(amp, pan, wet);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private knock(start: number) {
    if (!this.ctx || !this.master) return;
    this.tone(190, start, 0.16, 0.9, 'sine', 70);
    this.tone(900, start, 0.04, 0.25, 'triangle', 300);
    const buffer = this.noise(0.06);
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    const amp = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    src.buffer = buffer;
    amp.gain.value = 0.8;
    src.connect(filter).connect(amp).connect(this.master);
    src.start(this.ctx.currentTime + start);
  }

  /** Applause without a recording: thousands of claps are short bursts of noise, each gone in a few milliseconds. */
  private synthApplause(seconds: number, gain: number, delay: number) {
    if (!this.ctx || !this.master) return;
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, Math.floor(rate * seconds), rate);
    const data = buffer.getChannelData(0);
    const clapChance = 240 / rate;
    const clapDecay = Math.exp(-1 / (0.007 * rate));
    let level = 0;
    for (let i = 0; i < data.length; i++) {
      if (Math.random() < clapChance) level = 0.45 + Math.random() * 0.55;
      level *= clapDecay;
      const progress = i / data.length;
      const swell = Math.min(1, progress * 10) * (1 - progress) ** 1.6;
      data[i] = (Math.random() * 2 - 1) * (level + 0.05) * swell;
    }
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const amp = this.ctx.createGain();
    filter.type = 'bandpass';
    filter.frequency.value = 1900;
    src.buffer = buffer;
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(this.master);
    src.start(this.ctx.currentTime + delay);
  }

  /** The hammer: the recorded gavel when there is one, otherwise two synthesised knocks. */
  gavel() {
    if (this.fire('gavel', 1, 0, true)) return;
    this.knock(0);
    this.knock(0.16);
  }

  /** The room's answer to a sale, just after the hammer; longer and louder for a headline price. */
  applause(big = false) {
    const [first, second] = big ? ['applause-long', 'applause-short'] : ['applause-short', 'applause-long'];
    const gain = big ? 0.9 : 0.65;
    if (this.fire(first, gain, 0.25, true) || this.fire(second, gain, 0.25, true)) return;
    this.synthApplause(big ? 3.4 : 2, big ? 0.5 : 0.35, 0.25);
  }

  /** The intake of breath at a big jump. There is no convincing way to synthesise one, so without the recording there is none. */
  gasp() {
    this.fire('crowd-gasp', 0.8, 0, true);
  }

  bid(pan = 0) {
    this.tone(620, 0, 0.09, 0.18, 'triangle', 880, pan, true);
  }

  userBid() {
    this.tone(520, 0, 0.08, 0.22, 'triangle', 780);
    this.tone(780, 0.07, 0.12, 0.2, 'triangle', 1040);
  }

  warn(final: boolean) {
    this.tone(final ? 660 : 520, 0, 0.18, 0.16, 'square');
  }

  heartbeat() {
    this.tone(62, 0, 0.14, 0.9, 'sine', 40);
    this.tone(58, 0.17, 0.12, 0.6, 'sine', 38);
  }

  /** An unsold lot gets one soft tap of the gavel, or the falling tone when there is no recording. */
  unsold() {
    if (this.fire('gavel', 0.4, 0)) return;
    this.tone(300, 0, 0.3, 0.2, 'sawtooth', 140);
  }

  private startRoomTone() {
    if (!this.ctx || !this.master || this.ambient) return;
    const buffer = this.noise(4);
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const amp = this.ctx.createGain();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    amp.gain.value = 0.22;
    src.buffer = buffer;
    src.loop = true;
    src.connect(filter).connect(amp).connect(this.master);
    src.start();
    this.ambient = src;
  }

  /** The murmur of the hall: the recorded ambience when there is one, synthesised room tone otherwise. */
  startAmbient() {
    if (!this.ctx || !this.master || this.ambientWanted) return;
    this.ambientWanted = true;
    void this.preload(AUCTION_SAMPLES);
    void this.load(HALL_AMBIENCE).then(() => {
      if (!this.ambientWanted) return;
      if (!this.loop(HALL_AMBIENCE, true, { gain: HALL_AMBIENCE_GAIN })) this.startRoomTone();
    });
  }

  stopAmbient() {
    this.ambientWanted = false;
    this.loop(HALL_AMBIENCE, false);
    this.ambient?.stop();
    this.ambient = null;
  }

  private auctioneerVoice(): SpeechSynthesisVoice | null {
    if (!this.voiceWatched) {
      this.voiceWatched = true;
      // Browsers fill the voice list late, and add to it: choose again whenever it changes.
      speechSynthesis.addEventListener?.('voiceschanged', () => {
        this.voice = undefined;
      });
    }
    if (this.voice !== undefined) return this.voice;
    const voices = speechSynthesis.getVoices().filter((voice) => !this.rejectedVoices.has(voice.voiceURI));
    if (voices.length === 0) return null;
    this.voice = bestVoice(voices);
    return this.voice;
  }

  speak(text: string) {
    if (this.muted || typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(speechText(text));
    const voice = this.auctioneerVoice();
    if (voice) {
      line.voice = voice;
      line.lang = voice.lang;
      line.onerror = (event) => {
        // A network voice that cannot be reached must not silence the auctioneer for good: drop it and choose again.
        if (event.error === 'interrupted' || event.error === 'canceled') return;
        this.rejectedVoices.add(voice.voiceURI);
        this.voice = undefined;
      };
    }
    line.rate = 1.08;
    speechSynthesis.speak(line);
  }

  haptic(pattern: number | number[]) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
  }
}

export const audio = new AuctionAudio();
