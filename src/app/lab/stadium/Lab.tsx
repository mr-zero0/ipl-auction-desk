'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RUNS_LEGEND } from '@/components/stadium/palette';
import { stadiumStats } from '@/components/stadium/playback';
import { SAMPLE_DELIVERIES, SAMPLE_WAGON } from '@/components/stadium/samples';
import Stadium3D from '@/components/stadium/Stadium3D';
import type { StadiumView, TrackedBall } from '@/components/stadium/types';

declare global {
  interface Window {
    /** Live numbers of the stadium lab, for scripts that measure it. */
    __stadium?: { fps: number; frames: number; tier: number; shot: string; ball: string | null; t: number; photographic: boolean; played: number };
  }
}

const VIEWS: { id: StadiumView; label: string }[] = [
  { id: 'broadcast', label: 'Broadcast' },
  { id: 'side', label: 'Side' },
  { id: 'top', label: 'Top' },
];
const SPEEDS = [0.25, 0.5, 1, 2, 4];

interface Settings {
  view: StadiumView;
  night: boolean;
  wagon: boolean;
  auto: boolean;
  speed: number;
  index: number | null;
}

/** Start-up settings can come from the address, so a script can open the lab in any state: ?view=side&night=1&ball=4&speed=0.2&auto=0 */
function settingsFromAddress(): Settings {
  const q = new URLSearchParams(window.location.search);
  const ball = q.get('ball');
  const speed = Number(q.get('speed'));
  return {
    view: VIEWS.find((v) => v.id === q.get('view'))?.id ?? 'broadcast',
    night: q.get('night') === '1',
    wagon: q.get('wagon') === '1',
    auto: q.get('auto') !== '0',
    speed: Number.isFinite(speed) && speed > 0 ? speed : 1,
    index: ball === 'none' ? null : Math.min(SAMPLE_DELIVERIES.length - 1, Math.max(0, Number(ball) || 0)),
  };
}

const chip = 'min-h-11 rounded-xl border px-3.5 text-sm font-semibold transition-colors';
const chipOn = 'border-gold bg-gold text-ink';
const chipOff = 'border-line bg-white/5 text-text hover:bg-white/10';

export default function Lab() {
  const [settings, setSettings] = useState(settingsFromAddress);
  const [seq, setSeq] = useState(0);
  const [played, setPlayed] = useState(0);
  const [status, setStatus] = useState<'playing' | 'done' | 'idle'>(settings.index === null ? 'idle' : 'playing');
  const [fps, setFps] = useState(0);
  const next = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { view, night, wagon, auto, speed, index } = settings;

  const sample = index === null ? null : SAMPLE_DELIVERIES[index];
  // Replaying a sample needs a fresh id: the stadium starts a delivery when the id changes.
  const ball = useMemo<TrackedBall | null>(() => (sample ? { ...sample.ball, id: `${sample.ball.id}#${seq}` } : null), [sample, seq]);

  const play = useCallback((i: number | null) => {
    if (next.current) clearTimeout(next.current);
    setSettings((s) => ({ ...s, index: i }));
    setSeq((n) => n + 1);
    setStatus(i === null ? 'idle' : 'playing');
  }, []);

  const onBallDone = useCallback((id: string) => {
    if (id !== ball?.id) return;
    setPlayed((n) => n + 1);
    setStatus('done');
    if (auto && index !== null) {
      next.current = setTimeout(() => play((index + 1) % SAMPLE_DELIVERIES.length), 700);
    }
  }, [ball?.id, auto, index, play]);

  useEffect(() => () => {
    if (next.current) clearTimeout(next.current);
  }, []);

  useEffect(() => {
    const publish = () => {
      setFps(stadiumStats.fps);
      window.__stadium = {
        fps: stadiumStats.fps,
        frames: stadiumStats.frames,
        tier: stadiumStats.tier,
        shot: stadiumStats.shot,
        ball: stadiumStats.planId,
        t: stadiumStats.t,
        photographic: stadiumStats.photographic,
        played,
      };
    };
    publish();
    const timer = setInterval(publish, 250);
    return () => clearInterval(timer);
  }, [played]);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const speeds = SPEEDS.includes(speed) ? SPEEDS : [...SPEEDS, speed].sort((a, b) => a - b);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1400px] flex-col gap-4 p-3 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <p className="display text-xs font-semibold uppercase tracking-[0.25em] text-gold">Lab</p>
          <h1 className="display text-3xl font-bold leading-none sm:text-4xl">Stadium and ball tracker</h1>
        </div>
        <p className="num text-sm text-muted" aria-live="off">
          <span className="text-2xl font-bold text-text">{fps ? fps.toFixed(0) : '–'}</span> fps
          <span className="mx-2 text-line">|</span>
          {stadiumStats.photographic ? 'photographed surroundings' : 'built-in surroundings'}
        </p>
      </header>

      <section className="stage relative overflow-hidden rounded-2xl" aria-label="3D ground">
        <Stadium3D
          className="aspect-[4/3] max-h-[74dvh] w-full sm:aspect-video"
          venueSlug="wankhede-stadium"
          ball={ball}
          speed={speed}
          view={view}
          night={night}
          wagon={wagon ? SAMPLE_WAGON : undefined}
          onBallDone={onBallDone}
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-2 p-3 sm:p-4">
          <p role="status" className="lower-third max-w-full rounded-xl px-3.5 py-2 text-sm">
            {sample ? (
              <>
                <span className="display mr-2 text-lg font-bold uppercase text-gold">{sample.label}</span>
                <span className="text-text">{sample.note}</span>
                <span className="ml-2 text-muted">{status === 'playing' ? '· in play' : '· played'}</span>
              </>
            ) : (
              <span className="text-muted">No ball in play: the ground is idle and the camera drifts.</span>
            )}
          </p>
          {wagon && (
            <ul className="lower-third flex items-center gap-3 rounded-xl px-3.5 py-2 text-sm" aria-label="Wagon wheel colours by runs">
              {RUNS_LEGEND.map((entry) => (
                <li key={entry.label} className="num flex items-center gap-1.5 font-semibold">
                  <span className="inline-block h-1 w-5 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden="true" />
                  {entry.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="glass grid gap-4 rounded-2xl p-4 lg:grid-cols-[1.6fr_1fr]" aria-label="Lab controls">
        <fieldset>
          <legend className="display mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">Delivery</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {SAMPLE_DELIVERIES.map((s, i) => (
              <button key={s.ball.id} type="button" onClick={() => play(i)} aria-pressed={index === i} className={`${chip} ${index === i ? chipOn : chipOff}`}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => set('auto', !auto)} aria-pressed={auto} className={`${chip} ${auto ? chipOn : chipOff}`}>
              Cycle through all
            </button>
            <button type="button" onClick={() => play(null)} aria-pressed={index === null} className={`${chip} ${index === null ? chipOn : chipOff}`}>
              Idle ground
            </button>
          </div>
        </fieldset>

        <div className="grid content-start gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <fieldset>
            <legend className="display mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">View</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Camera view">
              {VIEWS.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={view === v.id} onClick={() => set('view', v.id)} className={`${chip} ${view === v.id ? chipOn : chipOff}`}>
                  {v.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="display mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">Scene</legend>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => set('night', !night)} aria-pressed={night} className={`${chip} ${night ? chipOn : chipOff}`}>
                Night
              </button>
              <button type="button" onClick={() => set('wagon', !wagon)} aria-pressed={wagon} className={`${chip} ${wagon ? chipOn : chipOff}`}>
                Wagon wheel
              </button>
            </div>
          </fieldset>

          <fieldset>
            <legend className="display mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">Speed</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Playback speed">
              {speeds.map((value) => (
                <button key={value} type="button" role="radio" aria-checked={speed === value} onClick={() => set('speed', value)} className={`${chip} num min-w-14 ${speed === value ? chipOn : chipOff}`}>
                  {value}×
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </section>
    </main>
  );
}
