'use client';

import {
  animate, AnimatePresence, motion, MotionConfig, useMotionTemplate, useMotionValue, useSpring, useTransform,
} from 'framer-motion';
import dynamic from 'next/dynamic';
import { useEffect, useState, type CSSProperties } from 'react';
import { FRANCHISES, type FranchiseProfile } from '@/data/franchises';
import { assetFile, useManifest } from '@/lib/assets';
import { audio } from '@/lib/audio';
import { hasSavedAuction, useGame } from '@/store/game';
import { VenuePhoto } from './media/PlayerPhoto';
import { BlurText, ClickSpark, Magnet, ShinyText, StarBorder } from './motion/ReactBits';
import { TeamChip, textOn } from './ui';

const Credits = dynamic(() => import('./Credits'), {
  ssr: false,
  loading: () => (
    <p role="status" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 text-sm text-muted">Opening the credits…</p>
  ),
});

const HIGHLIGHTS: Array<{ target: number; prefix?: string; suffix?: string; label: string }> = [
  { target: 354, label: 'IPL player profiles' },
  { target: 10, label: 'Home stadiums' },
  { target: 120, prefix: '₹', suffix: ' Cr', label: 'Starting purse' },
  { target: 74, label: 'Season matches' },
];

const FEATURES = [
  '360° manual FPP 3D hall',
  'Round banquet tables & formals',
  '5-player Indian / Foreign lots',
  'Live Playing XI & liquid glass',
] as const;

// Deterministic rising stadium sparks (hydration-safe, GPU transform only).
const SPARKS = [
  { left: '8%', dur: '8.2s', delay: '0s', size: 3 },
  { left: '16%', dur: '6.8s', delay: '-2.1s', size: 2 },
  { left: '24%', dur: '9.4s', delay: '-4.2s', size: 4 },
  { left: '34%', dur: '7.1s', delay: '-1.4s', size: 2 },
  { left: '43%', dur: '8.6s', delay: '-3.6s', size: 3 },
  { left: '54%', dur: '6.4s', delay: '-0.8s', size: 2 },
  { left: '63%', dur: '9.1s', delay: '-5.0s', size: 4 },
  { left: '72%', dur: '7.7s', delay: '-2.7s', size: 3 },
  { left: '81%', dur: '8.9s', delay: '-1.9s', size: 2 },
  { left: '90%', dur: '7.3s', delay: '-4.4s', size: 3 },
];

const HERO_ITEM = {
  hidden: { opacity: 0, y: 20, filter: 'blur(6px)' },
  show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { type: 'spring' as const, stiffness: 280, damping: 24 } },
};

function CountTile({
  target, prefix = '', suffix = '', label, index,
}: {
  target: number; prefix?: string; suffix?: string; label: string; index: number;
}) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    const controls = animate(0, target, {
      duration: 1.05,
      delay: 0.25 + index * 0.08,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setVal(Math.round(latest)),
    });
    return () => controls.stop();
  }, [target, index]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.22 + index * 0.07 }}
      className="liquid-glass sheen-sweep rounded-[20px] px-3.5 py-2.5 text-center sm:text-left"
    >
      <dt className="text-[10px] font-medium uppercase tracking-widest text-muted">{label}</dt>
      <dd className="num mt-0.5 text-2xl font-bold leading-none text-text sm:text-3xl">
        {prefix}{val}{suffix}
      </dd>
    </motion.div>
  );
}

/** 3D perspective-tilt liquid-glass franchise card with cursor-tracking specular sheen. */
function FranchiseCard({
  f, index, active, onSelect,
}: {
  f: FranchiseProfile;
  index: number;
  active: boolean;
  onSelect: () => void;
}) {
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);
  const sx = useSpring(mx, { stiffness: 320, damping: 28 });
  const sy = useSpring(my, { stiffness: 320, damping: 28 });
  const rotateX = useTransform(sy, [0, 1], [6, -6]);
  const rotateY = useTransform(sx, [0, 1], [-7, 7]);
  const spotX = useTransform(sx, (v) => `${v * 100}%`);
  const spotY = useTransform(sy, (v) => `${v * 100}%`);
  const spotBg = useMotionTemplate`radial-gradient(280px circle at ${spotX} ${spotY}, ${f.primaryColor}40, transparent 70%)`;

  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / Math.max(1, r.width));
    my.set((e.clientY - r.top) / Math.max(1, r.height));
  };
  const onLeave = () => {
    mx.set(0.5);
    my.set(0.5);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 25, delay: 0.14 + index * 0.035 }}
      style={{ perspective: 900 }}
    >
      <motion.button
        type="button"
        onClick={onSelect}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        aria-pressed={active}
        whileTap={{ scale: 0.975 }}
        style={{
          rotateX,
          rotateY,
          transformStyle: 'preserve-3d',
          borderColor: active ? f.primaryColor : undefined,
          boxShadow: active
            ? `0 0 0 1.5px ${f.primaryColor}, 0 22px 54px -16px ${f.primaryColor}`
            : undefined,
        }}
        className={`group liquid-glass rb-glare relative block w-full overflow-hidden rounded-[22px] p-3 text-left transition-colors sm:rounded-[24px] sm:p-4 ${active ? '' : 'hover:border-white/32'}`}
      >
        {/* Real home ground photograph tinted in team colours */}
        <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <VenuePhoto
            venueSlug={f.venueSlug}
            name={f.venueName}
            className={`h-full w-full transition duration-700 ${active ? 'scale-110 opacity-38' : 'opacity-20 group-hover:scale-108 group-hover:opacity-32'}`}
          />
          <span
            className="absolute inset-0"
            style={{ background: `linear-gradient(112deg, rgba(6,10,19,.93) 26%, rgba(6,10,19,.68) 66%, ${f.primaryColor}${active ? '66' : '32'} 100%)` }}
          />
        </span>

        {/* Cursor-tracking liquid specular highlight */}
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ background: spotBg }}
        />

        {/* Animated team accent bar */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 transition-all duration-300"
          style={{
            width: active ? 6 : 4,
            background: `linear-gradient(180deg, ${f.primaryColor}, ${f.secondaryColor})`,
            boxShadow: active ? `0 0 18px ${f.primaryColor}` : undefined,
          }}
        />

        <span className="relative flex items-center gap-3.5 pl-2">
          <motion.span
            animate={active ? { scale: [1, 1.09, 1.04], rotate: [0, -3, 0] } : { scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 20 }}
            className="shrink-0"
          >
            <TeamChip id={f.id} size="lg" decorative />
          </motion.span>
          <span className="min-w-0 flex-1">
            <span className="display block truncate text-xl font-bold leading-tight tracking-wide">{f.name}</span>
            <span className="block truncate text-xs font-semibold text-gold">{f.archetype}</span>
            <span className="block truncate text-[11px] text-muted">{f.city} · {f.venueName}</span>
          </span>
        </span>

        <span className="relative mt-3 flex items-center justify-between gap-2 pl-2 text-xs text-text/85">
          <span className="truncate">{f.target}</span>
          {active && (
            <motion.span
              layoutId="picked-badge"
              transition={{ type: 'spring', stiffness: 460, damping: 28 }}
              className="display shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shadow-lg"
              style={{ background: f.primaryColor, color: textOn(f.primaryColor) }}
            >
              Selected
            </motion.span>
          )}
        </span>
      </motion.button>
    </motion.div>
  );
}

export default function TeamSelect() {
  const manifest = useManifest();
  const iplLogo = assetFile(manifest, 'logos', 'ipl', 'img');
  const hasTeamLogos = (manifest?.classes.logos?.filter((item) => item.kind === 'team-logo').length ?? 0) === FRANCHISES.length;
  const start = useGame((s) => s.start);
  const resume = useGame((s) => s.resume);
  const [picked, setPicked] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [resumeFailed, setResumeFailed] = useState(false);
  const [credits, setCredits] = useState(false);

  useEffect(() => setSaved(hasSavedAuction()), []);

  const chosen = FRANCHISES.find((f) => f.id === picked);
  const accent = chosen?.primaryColor ?? '#e8b84b';
  const secondary = chosen?.secondaryColor ?? '#3b82f6';

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-dvh overflow-x-clip bg-ink">
        {/* Atmospheric Arena Backdrop: live stadium preview + sweeping floodlights + orbital rings + rising sparks */}
        <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <AnimatePresence mode="wait">
            {chosen && (
              <motion.div
                key={chosen.venueSlug}
                initial={{ opacity: 0, scale: 1.06 }}
                animate={{ opacity: 0.22, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-0"
              >
                <VenuePhoto venueSlug={chosen.venueSlug} name={chosen.venueName} className="h-full w-full object-cover blur-[1px]" />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Deep stadium vignette */}
          <div
            className="absolute inset-0 transition-colors duration-700"
            style={{
              background: `radial-gradient(90% 60% at 50% 0%, ${accent}28 0%, rgba(6,10,19,0.72) 52%, #060a13 100%)`,
            }}
          />

          {/* Sweeping floodlight cones */}
          <div
            className="hero-beam-a absolute -top-20 left-[12%] h-[580px] w-[340px]"
            style={{
              background: `conic-gradient(from 180deg at 50% 0%, transparent 0deg, ${accent}38 14deg, transparent 30deg)`,
              filter: 'blur(26px)',
            }}
          />
          <div
            className="hero-beam-b absolute -top-20 right-[12%] h-[580px] w-[340px]"
            style={{
              background: `conic-gradient(from 180deg at 50% 0%, transparent 0deg, ${secondary}32 14deg, transparent 30deg)`,
              filter: 'blur(26px)',
            }}
          />

          {/* Rotating orbital arena ring */}
          <svg
            viewBox="0 0 600 600"
            className="hero-orbit absolute right-[-180px] top-[-160px] h-[560px] w-[560px] opacity-[0.14]"
          >
            <circle cx="300" cy="300" r="260" fill="none" stroke={accent} strokeWidth="1" strokeDasharray="8 14" />
            <circle cx="300" cy="300" r="205" fill="none" stroke="#ffffff" strokeWidth="0.7" strokeDasharray="3 10" />
            <circle cx="300" cy="300" r="140" fill="none" stroke={accent} strokeWidth="1.2" />
          </svg>

          {/* Subtle rising stadium sparks */}
          {SPARKS.map((sp, i) => (
            <span
              key={i}
              className="hero-spark absolute bottom-20 rounded-full"
              style={
                {
                  left: sp.left,
                  width: sp.size,
                  height: sp.size,
                  background: i % 3 === 0 ? accent : '#f8d67a',
                  boxShadow: `0 0 10px ${i % 3 === 0 ? accent : '#f8d67a'}`,
                  '--dur': sp.dur,
                  '--delay': sp.delay,
                } as CSSProperties
              }
            />
          ))}
        </div>

        <main
          className="relative z-10 mx-auto flex min-h-dvh max-w-6xl flex-col pb-32 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8 sm:pb-36 sm:pt-9"
        >
          <motion.header
            initial="hidden"
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.08 } } }}
            className="relative"
          >
            <motion.div variants={HERO_ITEM} className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <motion.div
                  whileHover={{ rotate: -8, scale: 1.06 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 18 }}
                  className="relative"
                >
                  <span
                    aria-hidden
                    className="pulse-ring absolute -inset-1 rounded-2xl border border-gold/45"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element -- local vector brand mark */}
                  <img
                    src="/app-icon.svg"
                    alt=""
                    width={48}
                    height={48}
                    className="relative h-12 w-12 rounded-2xl border border-gold/50 shadow-[0_0_30px_-6px_rgba(232,184,75,.65)]"
                  />
                </motion.div>
                <div>
                  <p className="display text-2xl font-bold leading-none tracking-wider text-text sm:text-3xl">
                    IPL AUCTION <span className="gold-liquid-text">DESK</span>
                  </p>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-muted">Unofficial 3D Fan Simulation</p>
                </div>
              </div>

              <div className="liquid-pill inline-flex items-center gap-2 px-3.5 py-1.5">
                {iplLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local vector competition emblem
                  <img src={iplLogo} alt="Indian Premier League" className="h-5 w-auto rounded bg-white/95 px-1.5 py-0.5 object-contain" />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-gold urgent" aria-hidden />
                )}
                <span className="display text-xs font-semibold uppercase tracking-[0.22em] text-gold">
                  <ShinyText text="Season 2026 · Live Sim" speed="5.2s" />
                </span>
              </div>
            </motion.div>

            <motion.h1 variants={HERO_ITEM} className="display mt-6 text-[clamp(2.55rem,11.5vw,5.25rem)] font-bold leading-[0.9] tracking-tight sm:mt-7">
              <BlurText text="Ten tables." delay={0.08} />
              <br />
              <BlurText text="₹120 crore each." delay={0.22} highlight />
            </motion.h1>

            <motion.p variants={HERO_ITEM} className="mt-4 max-w-2xl text-sm leading-relaxed text-text/80 sm:text-base">
              Take your seat at a round franchise table inside the 360° first-person 3D hall.
              Outbid nine balanced AI rivals across 5-player Indian &amp; Foreign category lots, watch your Playing XI build live on the pitch, then run the full 74-match season.
            </motion.p>

            <motion.ul variants={HERO_ITEM} className="mt-4 flex flex-wrap gap-1.5">
              {FEATURES.map((item) => (
                <li key={item} className="liquid-pill px-3 py-1 text-[11px] font-medium text-text/95">
                  <span aria-hidden className="mr-1.5 text-gold">◆</span>{item}
                </li>
              ))}
            </motion.ul>

            <dl className="mt-6 grid max-w-2xl grid-cols-2 gap-2.5 sm:grid-cols-4">
              {HIGHLIGHTS.map((item, i) => (
                <CountTile key={item.label} {...item} index={i} />
              ))}
            </dl>

            <motion.div
              variants={HERO_ITEM}
              role="note"
              className="liquid-glass mt-5 flex max-w-2xl items-start gap-2.5 rounded-[18px] border-warn/35 px-3.5 py-2.5 text-xs leading-relaxed text-text/90"
            >
              <span aria-hidden className="display mt-0.5 shrink-0 rounded-full bg-warn px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink">Notice</span>
              <p>
                <strong>For fun only — unofficial fan simulation.</strong> Not affiliated with, endorsed by, sponsored by,
                or linked to the official IPL, BCCI, or any franchise. All prices, bids, squads, and match results are simulated for entertainment.
              </p>
            </motion.div>
          </motion.header>

          {saved && (
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.35 }}
              aria-labelledby="resume-title"
              className="liquid-glass sheen-sweep mt-6 flex flex-col gap-3 rounded-[22px] border-gold/55 p-4 sm:max-w-2xl sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <h2 id="resume-title" className="display text-sm font-semibold uppercase tracking-widest text-gold">Saved game found</h2>
                <p className="mt-0.5 text-sm text-muted">
                  {resumeFailed
                    ? 'The saved game could not be read, so it cannot be resumed. Pick a franchise below to start a new auction.'
                    : 'Carry on from where you stopped. Picking a franchise starts a new auction.'}
                </p>
              </div>
              {!resumeFailed && (
                <motion.button
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    audio.unlock();
                    if (!resume()) setResumeFailed(true);
                  }}
                  className="cta-shimmer display flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-gold px-6 text-lg font-bold uppercase tracking-wider text-ink"
                >
                  Resume <span aria-hidden>→</span>
                </motion.button>
              )}
            </motion.section>
          )}

          <div className="mt-10 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="display text-xl font-bold uppercase tracking-[0.22em] text-text/90">Choose your franchise</h2>
            <span className="liquid-pill hidden px-3 py-1 text-[11px] text-muted sm:inline">
              {hasTeamLogos ? 'All 10 team logos & IPL emblem loaded' : 'Original heraldic crests'}
              {chosen && <strong className="ml-2 text-gold">· {chosen.venueName}</strong>}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {FRANCHISES.map((f, i) => (
              <ClickSpark key={f.id} color={f.primaryColor} sparkCount={8}>
                <FranchiseCard f={f} index={i} active={picked === f.id} onSelect={() => setPicked(f.id)} />
              </ClickSpark>
            ))}
          </div>

          <footer className="mt-10 flex flex-col gap-3 border-t border-white/10 pt-5 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-2xl text-xs leading-relaxed">
              <strong>IPL Auction Desk</strong> is an unofficial, fun-to-play fan simulation — not affiliated with, endorsed by, or connected to the official IPL, BCCI, or any franchise.
              Crests are original drawings unless licensed files are supplied; portraits &amp; grounds use verified free licences.
            </p>
            <button
              onClick={() => setCredits(true)}
              className="liquid-pill min-h-11 shrink-0 self-start px-5 text-xs font-semibold text-text transition hover:border-gold hover:text-gold sm:self-auto"
            >
              Credits and licences
            </button>
          </footer>
        </main>

        {/* Floating liquid-glass capsule launch bar */}
        <div
          className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pb-[max(0.65rem,env(safe-area-inset-bottom))] pl-[max(0.65rem,env(safe-area-inset-left))] pr-[max(0.65rem,env(safe-area-inset-right))] pt-2.5 sm:p-4"
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 28, delay: 0.25 }}
            className="pointer-events-auto w-full max-w-4xl"
          >
            <StarBorder
              active={!!chosen}
              color={accent}
              secondaryColor={secondary}
              radius="9999px"
              speed="4.2s"
            >
              <div
                className="liquid-glass flex w-full items-center gap-3 rounded-full px-3 py-2 sm:px-4 sm:py-2.5"
                style={{
                  borderColor: chosen ? `${chosen.primaryColor}66` : undefined,
                  boxShadow: chosen
                    ? `inset 0 1px 1px rgba(255,255,255,.35), 0 22px 54px -18px ${chosen.primaryColor}`
                    : undefined,
                }}
              >
                <div className="hidden min-w-0 flex-1 items-center gap-3 sm:flex">
                  {chosen && <TeamChip id={chosen.id} size="md" decorative />}
                  <p className="truncate text-sm text-muted" aria-live="polite">
                    {chosen
                      ? <>Ready to lead <strong className="text-text">{chosen.name}</strong> · {chosen.venueName}</>
                      : 'Select a franchise above to take your seat in the 3D auction hall.'}
                  </p>
                </div>
                <Magnet strength={0.18} className="w-full sm:w-auto">
                  <ClickSpark color={accent} sparkCount={10} className="w-full sm:w-auto">
                    <motion.button
                      whileHover={chosen ? { scale: 1.03 } : undefined}
                      whileTap={chosen ? { scale: 0.96 } : undefined}
                      disabled={!chosen}
                      onClick={() => {
                        if (!chosen) return;
                        audio.unlock();
                        start(chosen.id);
                      }}
                      className={`display flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-7 text-lg font-bold uppercase tracking-wider transition disabled:opacity-45 sm:w-auto sm:text-xl ${chosen ? 'cta-shimmer' : ''}`}
                      style={chosen
                        ? {
                            background: `linear-gradient(135deg, ${chosen.primaryColor}, ${chosen.secondaryColor})`,
                            color: textOn(chosen.primaryColor),
                            boxShadow: `0 12px 30px -10px ${chosen.primaryColor}`,
                          }
                        : { background: '#e8b84b', color: '#060a13' }}
                    >
                      {chosen ? (
                        <>
                          <span>Enter the hall as {chosen.code}</span>
                          <motion.span
                            aria-hidden
                            animate={{ x: [0, 4, 0] }}
                            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                          >
                            →
                          </motion.span>
                        </>
                      ) : (
                        'Pick a franchise'
                      )}
                    </motion.button>
                  </ClickSpark>
                </Magnet>
              </div>
            </StarBorder>
          </motion.div>
        </div>

        {credits && <Credits onClose={() => setCredits(false)} />}
      </div>
    </MotionConfig>
  );
}
