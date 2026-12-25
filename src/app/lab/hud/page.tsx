'use client';

import { useEffect, useState } from 'react';
import { ClosedCard, PlayerCard } from '@/components/AuctionScreen';
import Credits, { CreditsBody, type CreditsLoad } from '@/components/Credits';
import { SquadList, TeamChip } from '@/components/ui';
import { FRANCHISES } from '@/data/franchises';
import type { AssetItem, AssetManifest } from '@/lib/assets';
import { audio, bestVoice } from '@/lib/audio';
import type { Player } from '@/lib/types';

/**
 * HUD lab: the auction interface's pieces on their own, in every state.
 *
 *   /lab/hud                  the real asset manifest, whatever it holds
 *   /lab/hud?fixture=1        stand-in portraits and sounds (see ./fixture), to exercise the photograph and sample paths
 *   /lab/hud?fixture=slow     the manifest never arrives: loading states
 *   /lab/hud?fixture=error    the manifest fails: error states
 *
 * The career figures on this page are placeholders for checking the layout, not records.
 */

const FIXTURE_SOURCE = {
  name: 'Lab fixture', url: 'https://example.org/lab-fixture', author: 'Lab fixture (not a real photograph or recording)',
  licence: 'CC0 1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
};
const fixtureFile = (name: string) => `../lab/hud/fixture/${name}`;
const fixturePhoto = (key: string, n: number): AssetItem => ({
  id: `player/${key}`, kind: 'player', files: { img: fixtureFile(`portrait-${n}.svg`) },
  source: { ...FIXTURE_SOURCE, attribution: 'Lab fixture, CC0 1.0, not a real photograph' },
});
const fixtureSound = (id: string, kind: string): AssetItem => ({ id, kind, files: { wav: fixtureFile(`${id}.wav`) }, source: FIXTURE_SOURCE });

const FIXTURE: AssetManifest = {
  version: 1,
  classes: {
    photos: [fixturePhoto('virat-kohli', 0), fixturePhoto('jake-fraser-mcgurk', 1), fixturePhoto('rashid-khan', 2)],
    audio: [
      fixtureSound('hall-ambience', 'loop'), fixtureSound('gavel', 'oneshot'), fixtureSound('applause-short', 'oneshot'),
      fixtureSound('applause-long', 'oneshot'), fixtureSound('crowd-gasp', 'oneshot'),
    ],
  },
};

/** Answer the app's manifest request from this page instead of the server. Must run before anything asks for the manifest. */
function installFixture(mode: string) {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.endsWith('/assets/manifest.json')) return real(input, init);
    if (mode === 'slow') return new Promise<Response>(() => {});
    if (mode === 'error') return Promise.resolve(new Response('', { status: 500 }));
    return Promise.resolve(new Response(JSON.stringify(FIXTURE), { headers: { 'content-type': 'application/json' } }));
  };
}

const player = (fields: Record<string, unknown>): Player => fields as unknown as Player;

const PLAYERS: Player[] = [
  player({
    id: 'lab-1', name: 'Virat Kohli', country: 'India', isOverseas: false, isCapped: true, role: 'BAT', basePrice: 200, bat: 95, bowl: 15, set: 'Marquee Set 1',
    stats: { matches: 267, runs: 8661, strikeRate: 132.86, wickets: 4, economy: 8.8, average: 39.55, highest: 113, highestNotOut: true, fifties: 63, hundreds: 8, fours: 771, sixes: 291 },
    age: 38, battingStyle: 'Right hand Bat', bowlingStyle: 'Right arm Medium', lastTeam: 'Royal Challengers Bengaluru', soldPrice: 2100,
  }),
  player({
    id: 'lab-2', name: 'Jasprit Bumrah', country: 'India', isOverseas: false, isCapped: true, role: 'BOWL', bowlingType: 'PACE', basePrice: 200, bat: 20, bowl: 97, set: 'Marquee Set 1',
    stats: { matches: 133, runs: 68, strikeRate: 85, wickets: 165, economy: 7.3 }, soldPrice: 1800,
  }),
  player({
    id: 'lab-3', name: 'Jake Fraser-McGurk', country: 'Australia', isOverseas: true, isCapped: true, role: 'AR', bowlingType: 'SPIN', basePrice: 150, bat: 77, bowl: 52, set: 'All-Rounders 2',
    stats: { matches: 15, runs: 385, strikeRate: 199.48, wickets: 3, economy: 9.75, average: 25.67, highest: 84, fifties: 4, hundreds: 0, fours: 34, sixes: 30, bestBowling: '2/18' },
    age: 24, battingStyle: 'Right hand Bat', bowlingStyle: 'Legbreak', iplTeams: ['Delhi Capitals'], soldPrice: 900,
  }),
  player({
    id: 'lab-4', name: 'Kabir Kashyap', country: 'India', isOverseas: false, isCapped: false, role: 'WK', basePrice: 30, bat: 61, bowl: 5, set: 'Uncapped Wicketkeepers 1',
    stats: { matches: 0, runs: 0, strikeRate: 0, wickets: 0, economy: 0 }, soldPrice: 30,
  }),
];

const CREDIT_STATES: Array<[string, CreditsLoad]> = [
  ['Loading', { state: 'loading' }],
  ['Error', { state: 'error' }],
  ['Empty', { state: 'ready', groups: [] }],
];

const SAMPLE_IDS = ['hall-ambience', 'gavel', 'applause-short', 'applause-long', 'crowd-gasp', 'stadium-ambience', 'crowd-cheer', 'crowd-roar-big', 'crowd-groan', 'bat-hit', 'stumps'];
const BUTTON = 'min-h-11 rounded-lg border border-line px-3 text-sm font-semibold transition-colors hover:border-gold';
const HEADING = 'display mb-3 text-xl font-semibold uppercase text-gold';

function SoundBench() {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ambient, setAmbient] = useState(false);
  const [log, setLog] = useState('Nothing played yet.');
  const [voiceName, setVoiceName] = useState('not chosen yet');

  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') {
      setVoiceName('this browser has no speech synthesis');
      return;
    }
    const update = () => {
      const voices = speechSynthesis.getVoices();
      setVoiceName(bestVoice(voices)?.name ?? (voices.length ? 'no English voice' : 'the browser has not listed its voices yet'));
    };
    update();
    speechSynthesis.addEventListener?.('voiceschanged', update);
    return () => speechSynthesis.removeEventListener?.('voiceschanged', update);
  }, []);

  const unlock = async () => {
    setBusy(true);
    audio.unlock();
    await audio.preload(SAMPLE_IDS);
    setBusy(false);
    setReady(true);
  };

  return (
    <section aria-labelledby="lab-sound">
      <h2 id="lab-sound" className={HEADING}>Sound</h2>
      <div className="flex flex-wrap gap-2">
        <button className={`${BUTTON} bg-gold text-ink`} onClick={unlock} disabled={busy} data-lab="unlock">{busy ? 'Loading samples…' : 'Unlock audio and load samples'}</button>
        <button className={BUTTON} onClick={() => audio.gavel()}>Hammer</button>
        <button className={BUTTON} onClick={() => audio.applause(false)}>Applause</button>
        <button className={BUTTON} onClick={() => audio.applause(true)}>Long applause</button>
        <button className={BUTTON} onClick={() => audio.gasp()}>Gasp</button>
        <button className={BUTTON} onClick={() => audio.unsold()}>Unsold</button>
        <button className={BUTTON} onClick={() => audio.userBid()}>Bid</button>
        <button
          className={BUTTON}
          aria-pressed={ambient}
          onClick={() => {
            if (ambient) audio.stopAmbient();
            else audio.startAmbient();
            setAmbient(!ambient);
          }}
        >
          Hall ambience {ambient ? 'on' : 'off'}
        </button>
        <button className={BUTTON} onClick={() => audio.speak('SOLD to Chennai Super Kings for ₹14.25 Cr!')}>Auctioneer voice</button>
      </div>
      <p className="mt-2 text-sm text-muted">Auctioneer voice: <span className="text-text" data-lab="voice">{voiceName}</span></p>
      <p className="mt-1 text-sm text-muted" role="status" data-lab="log">{log}</p>
      {!ready ? (
        <p className="mt-2 text-sm text-muted">Unlock audio to see which recorded samples this copy has. Without one, each effect is synthesised.</p>
      ) : (
        <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {SAMPLE_IDS.map((id) => {
            const has = audio.has(id);
            return (
              <li key={id} className="flex items-center gap-2 rounded-lg bg-white/5 py-1 pl-3 pr-1 text-sm" data-sample={id} data-state={has ? 'sample' : 'missing'}>
                <span className="num flex-1">{id}</span>
                <span className={has ? 'text-go' : 'text-muted'}>{has ? 'recorded' : 'no sample'}</span>
                <button className={BUTTON} onClick={() => setLog(`${id}: ${audio.play(id) ? 'played the recorded sample' : 'no sample, the caller would synthesise'}`)}>Play</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function HudLab() {
  const [mode, setMode] = useState<string | null>(null);
  const [credits, setCredits] = useState(false);

  useEffect(() => {
    const fixture = new URLSearchParams(window.location.search).get('fixture') ?? '';
    if (fixture) installFixture(fixture);
    setMode(fixture || 'live');
  }, []);

  // Nothing that reads the manifest may render before the fixture is in place.
  if (mode === null) return <p role="status" className="p-6 text-sm text-muted">Preparing the lab…</p>;

  return (
    <main className="mx-auto max-w-6xl space-y-10 px-3 py-6 sm:px-6">
      <header>
        <p className="display text-sm font-semibold uppercase text-gold">Lab · auction interface</p>
        <h1 className="display text-4xl font-bold sm:text-5xl">HUD pieces and states</h1>
        <p className="mt-1 text-sm text-muted">
          Manifest: <span className="text-text">{mode === 'live' ? 'the real one' : `fixture (${mode})`}</span>. The figures on this page are placeholders for checking the layout.
        </p>
        <nav className="mt-3 flex flex-wrap gap-2" aria-label="Manifest to use">
          {[['Real manifest', '/lab/hud'], ['Fixture media', '/lab/hud?fixture=1'], ['Manifest loading', '/lab/hud?fixture=slow'], ['Manifest error', '/lab/hud?fixture=error']].map(([label, href]) => (
            <a key={href} href={href} className={`${BUTTON} inline-flex items-center`}>{label}</a>
          ))}
        </nav>
      </header>

      <section aria-labelledby="lab-crests">
        <h2 id="lab-crests" className={HEADING}>Team identity</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FRANCHISES.map((f) => (
            <li key={f.id} className="glass flex items-center gap-2 rounded-xl p-2">
              <TeamChip id={f.id} size="lg" />
              <TeamChip id={f.id} decorative />
              <TeamChip id={f.id} size="sm" decorative />
              <span className="display text-sm font-semibold">{f.code}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="lab-cards">
        <h2 id="lab-cards" className={HEADING}>Player card</h2>
        <div className="space-y-3">
          {PLAYERS.map((p) => (
            <div key={p.id} className="flex rounded-2xl bg-[radial-gradient(80%_120%_at_50%_0%,#1c2a4a,#060a13)] p-3">
              <PlayerCard player={p} />
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="lab-squad">
        <h2 id="lab-squad" className={HEADING}>Squad list</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="glass rounded-2xl p-3"><SquadList squad={PLAYERS} /></div>
          <div className="glass rounded-2xl p-3"><SquadList squad={[]} /></div>
        </div>
      </section>

      <section aria-labelledby="lab-closed">
        <h2 id="lab-closed" className={HEADING}>Auction closed</h2>
        <div className="stage relative h-[30rem] overflow-hidden rounded-2xl bg-[radial-gradient(80%_60%_at_50%_30%,#16213a,#060a13)]">
          <ClosedCard sold={184} allocated={21} />
        </div>
      </section>

      <SoundBench />

      <section aria-labelledby="lab-credits">
        <h2 id="lab-credits" className={HEADING}>Credits</h2>
        <button className={`${BUTTON} bg-gold text-ink`} onClick={() => setCredits(true)}>Open the credits dialog</button>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {CREDIT_STATES.map(([label, load]) => (
            <div key={label} className="rounded-2xl border border-line bg-panel p-4">
              <p className="display mb-3 text-sm font-semibold uppercase text-muted">{label} state</p>
              <CreditsBody load={load} onRetry={() => {}} />
            </div>
          ))}
        </div>
      </section>

      {credits && <Credits onClose={() => setCredits(false)} />}
    </main>
  );
}
