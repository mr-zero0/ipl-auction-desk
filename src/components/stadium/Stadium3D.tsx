'use client';

import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import {
  Component, useCallback, useEffect, useRef, useState, useSyncExternalStore,
  type ReactNode, type RefObject,
} from 'react';
import { planDelivery, type DeliveryPlan } from './flight';
import { Ground } from './Ground';
import { newPlayback, stadiumStats, type Playback } from './playback';
import { Rig } from './Rig';
import { Surroundings } from './Surroundings';
import { Tracker } from './Tracker';
import type { Stadium3DProps, TrackedBall } from './types';
import { useEquirect, useStadiumAssets } from './useStadiumAssets';
import { Wagon } from './Wagon';
import { Wickets } from './Wickets';

type Direction = [number, number, number];
/** Afternoon sun from behind the camera's left shoulder, for when no photograph says where the light is. */
const DAY_SUN: Direction = [-0.46, 0.72, 0.52];
/** At night the shadow-casting light is the first floodlight tower. */
const NIGHT_SUN: Direction = [0.632, 0.447, 0.632];

function subscribeReducedMotion(notify: () => void) {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  );
}

/** The plan of the delivery on screen; it changes only when the id of the ball does. */
function usePlan(ball: TrackedBall | null): DeliveryPlan | null {
  const [plan, setPlan] = useState<DeliveryPlan | null>(() => (ball ? planDelivery(ball) : null));
  if ((ball?.id ?? null) !== (plan?.id ?? null)) {
    const next = ball ? planDelivery(ball) : null;
    setPlan(next);
    return next;
  }
  return plan;
}

function venueNameOf(slug: string | undefined): string | null {
  if (!slug) return null;
  return slug.split('-').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
}

interface DirectorProps {
  plan: DeliveryPlan | null;
  speed: number;
  playback: RefObject<Playback>;
  onDone: (id: string) => void;
  onFrame: () => void;
}

/** Runs the clock of the delivery. Mounted first, so every other part of the scene reads the same moment. */
function Director({ plan, speed, playback, onDone, onFrame }: DirectorProps) {
  const meter = useRef({ frames: 0, time: 0 });

  useFrame((_, delta) => {
    const pb = playback.current;
    if (pb.plan !== plan) {
      pb.plan = plan;
      pb.t = 0;
      pb.done = plan === null;
    }
    if (plan && !pb.done) {
      pb.t = Math.min(plan.tEnd, pb.t + Math.min(delta, 0.1) * speed);
      if (pb.t >= plan.tEnd) {
        pb.done = true;
        onDone(plan.id);
      }
    }
    const m = meter.current;
    m.frames += 1;
    m.time += delta;
    if (m.time >= 0.5) {
      stadiumStats.fps = Math.round((m.frames / m.time) * 10) / 10;
      m.frames = 0;
      m.time = 0;
    }
    stadiumStats.frames += 1;
    stadiumStats.planId = plan?.id ?? null;
    stadiumStats.t = pb.t;
    onFrame();
  });

  // A hidden tab stops rendering; the match must not wait for it.
  useEffect(() => {
    if (!plan) return undefined;
    const pb = playback.current;
    const played = pb.plan === plan ? pb.t : 0;
    const timer = setTimeout(() => {
      if (pb.plan === plan && pb.done) return;
      pb.plan = plan;
      pb.t = plan.tEnd;
      pb.done = true;
      onDone(plan.id);
    }, ((plan.tEnd - played) / speed) * 1000 + 700);
    return () => clearTimeout(timer);
  }, [plan, speed, playback, onDone]);

  return null;
}

function Effects({ tier, night }: { tier: number; night: boolean }) {
  if (tier === 0) return null;
  return (
    <EffectComposer multisampling={tier === 2 ? 4 : 0}>
      <Bloom mipmapBlur intensity={night ? 0.85 : 0.5} luminanceThreshold={1} luminanceSmoothing={0.2} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.48} />
    </EffectComposer>
  );
}

interface SceneProps extends Pick<Stadium3DProps, 'venueSlug' | 'ball' | 'wagon'> {
  speed: number;
  view: NonNullable<Stadium3DProps['view']>;
  night: boolean;
  reducedMotion: boolean;
  tier: number;
  onDone: (id: string) => void;
  onReady: () => void;
}

function Scene({ venueSlug, ball, wagon, speed, view, night, reducedMotion, tier, onDone, onReady }: SceneProps) {
  const playback = useRef<Playback>(newPlayback());
  const plan = usePlan(ball);
  const assets = useStadiumAssets(night, tier < 2);
  const env = assets.env;
  const shared = env !== null && env.light === env.backdrop;
  const light = useEquirect(env?.light ?? null);
  const separate = useEquirect(shared ? null : env?.backdrop ?? null);
  const backdrop = shared ? light : separate;
  const photographic = env !== null && backdrop.value !== null;
  const sun = night ? NIGHT_SUN : photographic && env?.sun ? env.sun : DAY_SUN;
  const venueName = venueNameOf(venueSlug);

  const [surfaces, setSurfaces] = useState(false);
  const settled = assets.resolved && light.state !== 'loading' && backdrop.state !== 'loading' && surfaces;
  const frames = useRef(0);
  const announced = useRef(false);
  const onFrame = useCallback(() => {
    frames.current += 1;
    if (!announced.current && settled && frames.current > 2) {
      announced.current = true;
      onReady();
    }
  }, [settled, onReady]);
  const onSurfaces = useCallback(() => setSurfaces(true), []);

  useEffect(() => {
    stadiumStats.photographic = photographic;
    stadiumStats.tier = tier;
  }, [photographic, tier]);

  return (
    <>
      <Director plan={plan} speed={speed} playback={playback} onDone={onDone} onFrame={onFrame} />
      <Rig
        view={view}
        playback={playback}
        reducedMotion={reducedMotion}
        speed={speed}
        dome={photographic && env?.ground ? env.ground.radius : null}
      />
      <Surroundings
        env={env}
        light={light.value}
        backdrop={backdrop.value}
        night={night}
        venueName={venueName}
        sun={sun}
        reducedMotion={reducedMotion}
      />
      <Ground grass={assets.grass} pitch={assets.pitch} venueName={venueName} night={night} onSettled={onSurfaces} />
      <Wickets playback={playback} />
      {wagon && wagon.length > 0 && <Wagon shots={wagon} playback={playback} />}
      <Tracker plan={plan} playback={playback} sun={sun} />
      <Effects tier={tier} night={night} />
    </>
  );
}

/** Keeps the match moving when the 3D view cannot run: each delivery is reported after a short pause. */
function useDeliveryTimer(active: boolean, ball: TrackedBall | null, speed: number, onDone: (id: string) => void) {
  const id = ball?.id ?? null;
  useEffect(() => {
    if (!active || id === null) return undefined;
    const timer = setTimeout(() => onDone(id), 900 / speed);
    return () => clearTimeout(timer);
  }, [active, id, speed, onDone]);
}

class Boundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('The 3D ground could not be drawn', error);
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function startingTier(): number {
  if (typeof navigator === 'undefined') return 2;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  if (cores <= 2 || memory <= 2) return 0;
  return cores <= 4 || memory <= 4 ? 1 : 2;
}

/**
 * The ground in 3D with a ball-tracking replay of each delivery.
 *
 * Give it a ball and it plays the delivery, then calls onBallDone; a new id cuts to the new
 * ball. The photographed stadium, scanned turf and pitch come from the asset manifest when
 * they exist; without them the ground, stands, sky and lights are built in.
 */
export default function Stadium3D({
  venueSlug, ball, speed = 1, view = 'broadcast', wagon, night = false, onBallDone, className = '',
}: Stadium3DProps) {
  const frame = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [tier, setTier] = useState(startingTier);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(true);
  const rate = Math.min(16, Math.max(0.1, Number.isFinite(speed) ? speed : 1));

  const report = useRef(onBallDone);
  useEffect(() => {
    report.current = onBallDone;
  });
  const onDone = useCallback((id: string) => report.current?.(id), []);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => setFailed(true), []);
  const onDecline = useCallback(() => setTier((t) => Math.max(0, t - 1)), []);

  // Stop drawing while the ground is scrolled out of sight; the hidden-tab timer still ends deliveries.
  useEffect(() => {
    const node = frame.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.01 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Never leave the visitor looking at a spinner because one file is slow.
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 7000);
    return () => clearTimeout(timer);
  }, []);

  useDeliveryTimer(failed, ball, rate, onDone);

  const label = `The ground in 3D, ${view === 'top' ? 'seen from above' : view === 'side' ? 'seen square on' : 'seen from behind the bowler'}${night ? ', under lights' : ''}`;

  return (
    <div ref={frame} role="img" aria-label={label} className={`relative isolate min-h-48 overflow-hidden bg-[#0b1220] ${className}`}>
      {failed ? (
        <div className="absolute inset-0 grid place-items-center bg-gradient-to-b from-[#0e1a2b] to-[#143023] p-6 text-center">
          <p className="max-w-xs text-sm text-muted">
            <span className="display mb-1 block text-lg font-semibold text-text">3D view unavailable</span>
            This device could not start the 3D ground. The match carries on in the scorecard and commentary.
          </p>
        </div>
      ) : (
        <Boundary onError={onError}>
          <Canvas
            shadows
            frameloop={visible ? 'always' : 'never'}
            dpr={tier === 2 ? [1, 1.5] : 1}
            camera={{ fov: 12, near: 1.5, far: 5000, position: [0, 17, 96] }}
            gl={{ antialias: tier === 0, powerPreference: 'high-performance' }}
          >
            <PerformanceMonitor ms={300} iterations={8} bounds={() => [30, 58]} flipflops={2} onDecline={onDecline} />
            <Scene
              venueSlug={venueSlug}
              ball={ball}
              wagon={wagon}
              speed={rate}
              view={view}
              night={night}
              reducedMotion={reducedMotion}
              tier={tier}
              onDone={onDone}
              onReady={onReady}
            />
          </Canvas>
        </Boundary>
      )}
      {!ready && !failed && (
        <div role="status" className="absolute inset-0 grid place-items-center bg-[#0b1220]">
          <p className="display text-sm font-semibold uppercase tracking-[0.2em] text-muted">Preparing the ground…</p>
        </div>
      )}
    </div>
  );
}
