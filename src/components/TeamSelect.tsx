'use client';

import { motion, MotionConfig } from 'framer-motion';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { FRANCHISES } from '@/data/franchises';
import { assetFile, useManifest } from '@/lib/assets';
import { audio } from '@/lib/audio';
import { hasSavedAuction, useGame } from '@/store/game';
import { VenuePhoto } from './media/PlayerPhoto';
import { TeamChip, textOn } from './ui';

const Credits = dynamic(() => import('./Credits'), {
  ssr: false,
  loading: () => (
    <p role="status" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 text-sm text-muted">Opening the credits…</p>
  ),
});

const HIGHLIGHTS = [
  ['354', 'IPL player profiles'],
  ['10', 'Home stadiums'],
  ['₹120 Cr', 'Starting purse'],
  ['74', 'Season matches'],
] as const;

const FEATURES = [
  'Manual FPP 3D hall',
  'Capped & uncapped category lots',
  'Fresh randomised bidding every run',
  'Mobile-ready controls',
] as const;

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

  return (
    <MotionConfig reducedMotion="user">
    <main className="relative mx-auto flex min-h-dvh max-w-6xl flex-col overflow-x-clip px-4 pb-32 pt-8 sm:px-8 sm:pt-10">
      <div
        aria-hidden
        className="ambient-glow absolute left-1/2 top-[-120px] h-[340px] w-[780px] rounded-full blur-[90px]"
        style={{ background: chosen ? `radial-gradient(circle, ${chosen.primaryColor}38, transparent 70%)` : 'radial-gradient(circle, rgba(232,184,75,0.22), transparent 70%)' }}
      />
      <header className="relative">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- local vector brand mark */}
            <img src="/app-icon.svg" alt="" width={44} height={44} className="h-11 w-11 rounded-xl border border-gold/40 shadow-[0_0_24px_-6px_rgba(232,184,75,.55)]" />
            <div>
              <p className="display text-2xl font-bold leading-none tracking-wider text-text sm:text-3xl">
                IPL AUCTION <span className="text-gold">DESK</span>
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-muted">Unofficial 3D Fan Simulation</p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-gold/10 px-3 py-1">
            {iplLogo ? (
              // eslint-disable-next-line @next/next/no-img-element -- local vector competition emblem
              <img src={iplLogo} alt="Indian Premier League" className="h-5 w-auto rounded bg-white/95 px-1.5 py-0.5 object-contain" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-gold urgent" aria-hidden />
            )}
            <span className="display text-xs font-semibold uppercase tracking-[0.24em] text-gold">Mega Auction · Season 2026</span>
          </div>
        </div>

        <h1 className="display mt-6 text-5xl font-bold leading-[0.94] sm:text-7xl">
          Ten tables.
          <br />
          <span className="bg-gradient-to-r from-[#fff6d6] via-gold to-[#c8962e] bg-clip-text text-transparent">₹120 crore each.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
          Take your seat in the first-person 3D auction hall with manual look controls and live glass displays.
          Compete across marquee, capped, and uncapped category lots against nine logical AI rivals, then play or simulate the full 74-match season.
        </p>

        <ul className="mt-4 flex flex-wrap gap-1.5">
          {FEATURES.map((item) => (
            <li key={item} className="rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-text/90">
              <span aria-hidden className="mr-1.5 text-gold">◆</span>{item}
            </li>
          ))}
        </ul>

        <dl className="mt-5 grid max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4">
          {HIGHLIGHTS.map(([value, label]) => (
            <div key={label} className="liquid-glass rounded-[18px] px-3 py-2 text-center sm:text-left">
              <dt className="text-[10px] uppercase tracking-widest text-muted">{label}</dt>
              <dd className="num text-2xl font-bold leading-tight text-text">{value}</dd>
            </div>
          ))}
        </dl>

        <div
          role="note"
          className="mt-4 flex max-w-2xl items-start gap-2.5 rounded-xl border border-warn/35 bg-warn/10 px-3.5 py-2.5 text-xs leading-relaxed text-text/90"
        >
          <span aria-hidden className="mt-0.5 shrink-0 rounded bg-warn px-1.5 py-0.5 display text-[10px] font-bold uppercase tracking-wider text-ink">Notice</span>
          <p>
            <strong>For fun only — unofficial fan simulation.</strong> This app is not affiliated with, endorsed by, sponsored by,
            or linked to the official IPL, BCCI, or any franchise. All prices, bids, squads, and match results are simulated for entertainment.
          </p>
        </div>
      </header>

      {saved && (
        <section aria-labelledby="resume-title" className="glass mt-6 flex flex-col gap-3 rounded-2xl p-4 sm:max-w-2xl sm:flex-row sm:items-center sm:justify-between" style={{ borderColor: 'rgba(232,184,75,.55)' }}>
          <div className="min-w-0">
            <h2 id="resume-title" className="display text-sm font-semibold uppercase tracking-widest text-gold">Saved game found</h2>
            <p className="mt-0.5 text-sm text-muted">
              {resumeFailed
                ? 'The saved game could not be read, so it cannot be resumed. Pick a franchise below to start a new auction.'
                : 'Carry on from where you stopped. Picking a franchise starts a new auction.'}
            </p>
          </div>
          {!resumeFailed && (
            <button
              onClick={() => {
                audio.unlock();
                if (!resume()) setResumeFailed(true);
              }}
              className="display flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-gold px-6 text-lg font-bold uppercase tracking-wider text-ink transition hover:brightness-110"
            >
              Resume <span aria-hidden>→</span>
            </button>
          )}
        </section>
      )}

      <div className="mt-10 flex items-baseline justify-between gap-3">
        <h2 className="display text-xl font-semibold uppercase tracking-widest text-muted">Choose your franchise</h2>
        <span className="hidden text-xs text-muted sm:inline">
          {hasTeamLogos ? 'All 10 team logos & IPL emblem loaded' : 'Original heraldic crests · Drop licensed files into assets-dropin/logos/'}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FRANCHISES.map((f, i) => {
          const active = picked === f.id;
          return (
            <motion.button
              key={f.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26, delay: i * 0.03 }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              onClick={() => setPicked(f.id)}
              aria-pressed={active}
              className={`group liquid-glass relative overflow-hidden rounded-[22px] p-4 text-left transition-all ${active ? 'ring-1' : 'hover:border-white/30'}`}
              style={{
                borderColor: active ? f.primaryColor : undefined,
                boxShadow: active ? `0 0 0 1px ${f.primaryColor}, 0 18px 46px -14px ${f.primaryColor}` : undefined,
              }}
            >
              {/* Real home ground photograph softly tinted in the franchise colours */}
              <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
                <VenuePhoto
                  venueSlug={f.venueSlug}
                  name={f.venueName}
                  className={`h-full w-full transition duration-500 ${active ? 'scale-105 opacity-32' : 'opacity-18 group-hover:scale-105 group-hover:opacity-28'}`}
                />
                <span
                  className="absolute inset-0"
                  style={{ background: `linear-gradient(108deg, rgba(6,10,19,.95) 28%, rgba(6,10,19,.74) 68%, ${f.primaryColor}${active ? '58' : '30'} 100%)` }}
                />
              </span>
              <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 transition-all" style={{ background: `linear-gradient(180deg, ${f.primaryColor}, ${f.secondaryColor})` }} />
              <span className="relative flex items-center gap-3 pl-2">
                <TeamChip id={f.id} size="lg" decorative />
                <span className="min-w-0 flex-1">
                  <span className="display block truncate text-xl font-bold leading-tight">{f.name}</span>
                  <span className="block truncate text-xs font-semibold text-gold">{f.archetype}</span>
                  <span className="block truncate text-[11px] text-muted">{f.city} · {f.venueName}</span>
                </span>
              </span>
              <span className="relative mt-3 flex items-center justify-between gap-2 pl-2 text-xs text-text/80">
                <span className="truncate">{f.target}</span>
                {active && (
                  <motion.span
                    layoutId="picked-badge"
                    transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                    className="display shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                    style={{ background: f.primaryColor, color: textOn(f.primaryColor) }}
                  >
                    Selected
                  </motion.span>
                )}
              </span>
            </motion.button>
          );
        })}
      </div>

      <footer className="mt-10 flex flex-col gap-2 border-t border-line pt-4 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl">
          <strong>IPL Auction Desk</strong> is an unofficial, fun-to-play fan simulation — not affiliated with, endorsed by, or connected to the official IPL, BCCI, or any franchise.
          Crests are original drawings unless licensed files are supplied; portraits &amp; grounds use verified free licences.
        </p>
        <button
          onClick={() => setCredits(true)}
          className="min-h-11 shrink-0 self-start rounded-xl border border-line px-4 font-semibold text-text transition-colors hover:border-gold hover:text-gold sm:self-auto"
        >
          Credits and licences
        </button>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink/90 p-3 backdrop-blur-xl sm:p-4" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        <div className="mx-auto flex max-w-6xl items-center gap-4">
          <p className="hidden flex-1 text-sm text-muted sm:block" aria-live="polite">
            {chosen
              ? <>You will run <strong className="text-text">{chosen.name}</strong> at {chosen.venueName}. The other nine AI tables bid on their own.</>
              : 'Select a franchise to take your seat in the 3D auction hall.'}
          </p>
          <button
            disabled={!chosen}
            onClick={() => {
              if (!chosen) return;
              audio.unlock();
              start(chosen.id);
            }}
            className={`display min-h-13 w-full rounded-xl px-8 text-xl font-bold uppercase tracking-wider transition hover:brightness-110 disabled:opacity-40 sm:w-auto ${chosen ? 'cta-shimmer' : ''}`}
            style={chosen
              ? { background: `linear-gradient(135deg, ${chosen.primaryColor}, ${chosen.secondaryColor})`, color: textOn(chosen.primaryColor), boxShadow: `0 12px 30px -10px ${chosen.primaryColor}` }
              : { background: '#e8b84b', color: '#060a13' }}
          >
            {chosen ? `Enter the hall as ${chosen.code} →` : 'Pick a franchise'}
          </button>
        </div>
      </div>

      {credits && <Credits onClose={() => setCredits(false)} />}
    </main>
    </MotionConfig>
  );
}
