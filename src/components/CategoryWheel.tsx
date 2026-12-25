'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audio } from '@/lib/audio';
import { CATEGORY_COOLDOWN, LOT_SIZE, type WheelCategoryOption } from '@/lib/engine';
import { ClickSpark, ShinyText, StarBorder } from './motion/ReactBits';

interface CategoryWheelProps {
  options: WheelCategoryOption[];
  nextLotNumber: number;
  remainingPlayers: number;
  totalPlayers: number;
  onConfirmCategory: (categoryId: string) => void;
  onSimulateRest: () => void;
}

const CX = 200;
const CY = 200;
const R = 186;

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r };
}

function wedgePath(index: number, count: number): string {
  const step = 360 / count;
  const start = index * step;
  const end = start + step;
  const p1 = polar(CX, CY, R, start);
  const p2 = polar(CX, CY, R, end);
  return `M ${CX} ${CY} L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${R} ${R} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} Z`;
}

const TIER_LABEL: Record<WheelCategoryOption['tier'], string> = {
  indian: 'Capped Indian',
  foreign: 'Capped Foreign',
  uncapped: 'Uncapped Indian',
};

/**
 * Interactive Category Spin Wheel shown after every 5-player lot finishes.
 * Greyed-out slices represent the previous 4 categories on cooldown (or empty categories)
 * so the draw stays exciting, random, and free of quick repeats.
 */
export default function CategoryWheel({
  options,
  nextLotNumber,
  remainingPlayers,
  totalPlayers,
  onConfirmCategory,
  onSimulateRest,
}: CategoryWheelProps) {
  const reduced = useReducedMotion();
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [needleTick, setNeedleTick] = useState(0);
  const spinTimerRef = useRef<number | null>(null);
  const tickTimersRef = useRef<number[]>([]);

  const eligible = useMemo(() => options.filter((o) => !o.disabled), [options]);
  const locked = useMemo(
    () =>
      options
        .filter((o) => o.cooldownLeft > 0 && o.remainingCount > 0)
        .sort((a, b) => b.cooldownLeft - a.cooldownLeft),
    [options],
  );
  const picked = pickedId ? options.find((o) => o.id === pickedId) ?? null : null;
  const step = 360 / Math.max(1, options.length);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) window.clearTimeout(spinTimerRef.current);
      tickTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const spin = useCallback(() => {
    if (spinning || eligible.length === 0) return;
    if (picked) {
      onConfirmCategory(picked.id);
      return;
    }
    audio.unlock();
    const target = eligible[Math.floor(Math.random() * eligible.length)];
    const targetIdx = options.findIndex((o) => o.id === target.id);
    // Align target slice center directly beneath the top (12 o'clock) needle pointer.
    const centerAngle = targetIdx * step + step / 2;
    const desiredMod = (360 - centerAngle) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    const delta = (desiredMod - currentMod + 360) % 360;
    const extraSpins = reduced ? 0 : (5 + Math.floor(Math.random() * 2)) * 360;
    const jitter = reduced ? 0 : (Math.random() - 0.5) * (step * 0.45);
    const nextRotation = rotation + extraSpins + delta + jitter;

    setSpinning(true);
    setPickedId(null);
    setRotation(nextRotation);

    tickTimersRef.current.forEach((t) => window.clearTimeout(t));
    tickTimersRef.current = [];
    if (!reduced) {
      const delays = [120, 220, 330, 460, 610, 790, 1000, 1250, 1550, 1900, 2320, 2820, 3400];
      delays.forEach((ms) => {
        tickTimersRef.current.push(
          window.setTimeout(() => {
            setNeedleTick((n) => n + 1);
          }, ms),
        );
      });
    }

    const durationMs = reduced ? 120 : 4100;
    spinTimerRef.current = window.setTimeout(() => {
      setSpinning(false);
      setPickedId(target.id);
      audio.userBid();
      audio.haptic?.([40, 30, 60]);
    }, durationMs);
  }, [spinning, eligible, picked, onConfirmCategory, options, step, rotation, reduced]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== 'Enter') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'BUTTON' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      if (picked) onConfirmCategory(picked.id);
      else spin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked, onConfirmCategory, spin]);

  const drawSize = picked ? (picked.remainingCount === LOT_SIZE + 1 ? LOT_SIZE + 1 : Math.min(LOT_SIZE, picked.remainingCount)) : LOT_SIZE;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={`Spin wheel for LOT ${nextLotNumber}`}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#040812]/72 p-3 backdrop-blur-md sm:p-5"
    >
      <motion.div
        initial={{ scale: 0.92, y: 18, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.94, y: 12, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 26 }}
        className="liquid-glass scroll-thin relative max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-[28px] p-4 sm:p-6"
      >
        <header className="text-center">
          <p className="display text-xs font-bold uppercase tracking-[0.26em] text-gold">
            <ShinyText text={`LOT ${nextLotNumber} · Category Spin`} speed="4.2s" />
          </p>
          <h2 className="display mt-0.5 text-2xl font-bold leading-tight text-text sm:text-4xl">
            {picked ? picked.label : 'Spin for the next 5 players'}
          </h2>
          <p className="mt-1 text-xs text-muted sm:text-sm">
            {picked
              ? `${TIER_LABEL[picked.tier]} · ${drawSize} completely random players drawn from ${picked.remainingCount} remaining`
              : `${remainingPlayers} of ${totalPlayers} players remaining · last ${CATEGORY_COOLDOWN} categories are locked`}
          </p>
        </header>

        {/* Interactive SVG Spin Wheel */}
        <div className="relative mx-auto mt-4 flex w-full max-w-[332px] items-center justify-center sm:max-w-[360px]">
          {/* Outer glowing bezel */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full border border-gold/35 shadow-[0_0_52px_-12px_rgba(232,184,75,0.45)]"
          />

          {/* Top pointer needle */}
          <motion.div
            key={needleTick}
            animate={spinning ? { rotate: [-14, 0] } : { rotate: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 18 }}
            aria-hidden
            className="pointer-events-none absolute -top-2.5 left-1/2 z-20 -translate-x-1/2"
            style={{ transformOrigin: '50% 0%' }}
          >
            <svg width="34" height="36" viewBox="0 0 34 36">
              <path
                d="M17 34 L3 8 Q17 0 31 8 Z"
                fill="#e8b84b"
                stroke="#070d1b"
                strokeWidth="2.5"
              />
              <circle cx="17" cy="10" r="4" fill="#fff6d6" />
            </svg>
          </motion.div>

          <svg
            viewBox="0 0 400 400"
            className="h-[min(82vw,328px)] w-[min(82vw,328px)] select-none sm:h-[352px] sm:w-[352px]"
            style={{
              transform: `rotate(${rotation}deg)`,
              transition: spinning
                ? `transform ${reduced ? 0.1 : 4.05}s cubic-bezier(0.14, 0.88, 0.18, 1)`
                : undefined,
              filter: 'drop-shadow(0 18px 34px rgba(0,0,0,0.72))',
            }}
          >
            <circle cx={CX} cy={CY} r={R + 6} fill="#070d1b" stroke="#e8b84b" strokeOpacity="0.65" strokeWidth="3" />
            {options.map((opt, idx) => {
              const mid = idx * step + step / 2;
              const isWinner = pickedId === opt.id;
              const isMuted = opt.disabled && !isWinner;
              const textPos = polar(CX, CY, 118, mid);
              const countPos = polar(CX, CY, 166, mid);
              const fill = isMuted ? '#1c2333' : opt.color;
              // Flip text on the left semicircle so every slice label stays easy to read upright.
              const textRot = mid > 180 ? mid + 90 : mid - 90;
              return (
                <g key={opt.id}>
                  <path
                    d={wedgePath(idx, options.length)}
                    fill={fill}
                    fillOpacity={isMuted ? 0.62 : isWinner ? 1 : 0.92}
                    stroke={isWinner ? '#fff6d6' : 'rgba(6,10,19,0.92)'}
                    strokeWidth={isWinner ? 3.5 : 2}
                  />
                  <text
                    x={textPos.x}
                    y={textPos.y}
                    fill={isMuted ? 'rgba(155,168,196,0.52)' : '#ffffff'}
                    fontSize="10.2"
                    fontWeight="800"
                    fontFamily="'Barlow Condensed', sans-serif"
                    letterSpacing="0.04em"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${textRot}, ${textPos.x.toFixed(1)}, ${textPos.y.toFixed(1)})`}
                  >
                    {opt.shortLabel}
                  </text>
                  <text
                    x={countPos.x}
                    y={countPos.y}
                    fill={isMuted ? 'rgba(148,163,184,0.55)' : 'rgba(255,255,255,0.88)'}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="'Barlow Condensed', sans-serif"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${textRot}, ${countPos.x.toFixed(1)}, ${countPos.y.toFixed(1)})`}
                  >
                    {opt.remainingCount === 0 ? 'OUT' : opt.cooldownLeft > 0 ? `L${opt.cooldownLeft}` : opt.remainingCount}
                  </text>
                </g>
              );
            })}

            {/* Center hub */}
            <circle cx={CX} cy={CY} r={34} fill="#070d1b" stroke="#e8b84b" strokeWidth="3" />
            <text
              x={CX}
              y={CY - 5}
              textAnchor="middle"
              fill="#e8b84b"
              fontSize="11"
              fontWeight="800"
              fontFamily="'Barlow Condensed', sans-serif"
              letterSpacing="0.12em"
            >
              LOT
            </text>
            <text
              x={CX}
              y={CY + 13}
              textAnchor="middle"
              fill="#ffffff"
              fontSize="20"
              fontWeight="800"
              fontFamily="'Barlow Condensed', sans-serif"
            >
              {nextLotNumber}
            </text>
          </svg>
        </div>

        {/* Tier legend + locked cooldown chips */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-amber-500" />Capped Indian</span>
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-blue-600" />Capped Foreign</span>
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-emerald-600" />Uncapped</span>
          <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-[#1c2333] ring-1 ring-white/25" />Locked / Empty</span>
        </div>

        {locked.length > 0 && (
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted">
              Recent cooldown (greyed out)
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {locked.map((opt) => (
                <span
                  key={opt.id}
                  className="num inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-semibold text-muted/85"
                >
                  <span>{opt.shortLabel}</span>
                  <span className="rounded bg-white/10 px-1 text-[9px] text-warn">
                    {opt.cooldownLeft} left
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Primary CTA */}
        <div className="mt-4 space-y-2">
          <AnimatePresence mode="wait">
            {picked ? (
              <motion.div
                key="confirm"
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
              >
                <StarBorder color={picked.color} secondaryColor="#fff6d6" radius="9999px" speed="3.4s">
                  <ClickSpark color={picked.color} sparkCount={12}>
                    <button
                      type="button"
                      onClick={() => onConfirmCategory(picked.id)}
                      className="cta-shimmer display flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-lg font-bold uppercase tracking-wider text-white transition hover:brightness-110 sm:text-xl"
                      style={{
                        background: `linear-gradient(135deg, ${picked.color}, #e8b84b)`,
                        boxShadow: `0 12px 32px -10px ${picked.color}`,
                      }}
                    >
                      Start LOT {nextLotNumber} · {drawSize} Random Players <span aria-hidden>→</span>
                    </button>
                  </ClickSpark>
                </StarBorder>
              </motion.div>
            ) : (
              <motion.div key="spin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <StarBorder active={!spinning && eligible.length > 0} color="#e8b84b" secondaryColor="#fff6d6" radius="9999px" speed="4.2s">
                  <ClickSpark color="#e8b84b" sparkCount={10}>
                    <button
                      type="button"
                      disabled={spinning || eligible.length === 0}
                      onClick={spin}
                      className="cta-shimmer display flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gold px-6 text-lg font-bold uppercase tracking-wider text-ink transition hover:brightness-110 disabled:opacity-55 sm:text-xl"
                    >
                      {spinning ? 'Spinning wheel…' : `Spin Wheel · ${eligible.length} Categories Open`}
                    </button>
                  </ClickSpark>
                </StarBorder>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center justify-between px-1 text-[11px] text-muted">
            <span className="hidden sm:inline">Press Space to {picked ? 'start lot' : 'spin'}</span>
            <button
              type="button"
              onClick={onSimulateRest}
              className="ml-auto font-semibold text-muted underline decoration-white/25 underline-offset-2 transition hover:text-gold"
            >
              Simulate rest of auction
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
