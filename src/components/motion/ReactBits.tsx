'use client';

import { motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

interface ClickSparkProps {
  children: ReactNode;
  color?: string;
  sparkCount?: number;
  className?: string;
}

interface Burst {
  id: number;
  x: number;
  y: number;
}

/**
 * React Bits-style ClickSpark: emits a crisp radial burst of sparks at the pointer tap location.
 * Uses pure GPU CSS transforms with zero idle rAF loop or canvas memory.
 */
export function ClickSpark({ children, color = '#e8b84b', sparkCount = 8, className = '' }: ClickSparkProps) {
  const reduced = useReducedMotion();
  const [bursts, setBursts] = useState<Burst[]>([]);
  const nextId = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
    },
    [],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const id = nextId.current++;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setBursts((prev) => [...prev.slice(-3), { id, x, y }]);
    const timer = window.setTimeout(() => {
      setBursts((prev) => prev.filter((b) => b.id !== id));
    }, 520);
    timers.current.push(timer);
  };

  return (
    <div className={`relative ${className}`} onPointerDown={onPointerDown}>
      {children}
      {bursts.map((burst) => (
        <span
          key={burst.id}
          aria-hidden
          className="pointer-events-none absolute z-30 h-0 w-0"
          style={{ left: burst.x, top: burst.y }}
        >
          {Array.from({ length: sparkCount }, (_, i) => {
            const angle = (i / sparkCount) * 360 + (burst.id % 2 ? 18 : 0);
            return (
              <span
                key={i}
                className="rb-spark absolute left-0 top-0 block h-[2px] w-[14px] origin-left rounded-full"
                style={
                  {
                    '--rb-angle': `${angle}deg`,
                    background: `linear-gradient(90deg, #ffffff, ${color})`,
                    boxShadow: `0 0 8px ${color}`,
                  } as CSSProperties
                }
              />
            );
          })}
        </span>
      ))}
    </div>
  );
}

interface StarBorderProps {
  children: ReactNode;
  color?: string;
  secondaryColor?: string;
  radius?: string;
  speed?: string;
  active?: boolean;
  className?: string;
}

/**
 * React Bits-style StarBorder: a glowing comet beam orbits cleanly around the element outline.
 * Pure CSS transform + mask — zero JS work per frame.
 */
export function StarBorder({
  children,
  color = '#e8b84b',
  secondaryColor = '#ffffff',
  radius = '9999px',
  speed = '4.5s',
  active = true,
  className = '',
}: StarBorderProps) {
  return (
    <div className={`relative p-[1.5px] ${className}`} style={{ borderRadius: radius }}>
      {active && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{ borderRadius: radius }}
        >
          <span
            className="rb-star-spin absolute left-1/2 top-1/2 h-[260%] w-[260%] -translate-x-1/2 -translate-y-1/2"
            style={
              {
                '--rb-speed': speed,
                background: `conic-gradient(from 0deg, transparent 0deg, transparent 275deg, ${color} 325deg, ${secondaryColor} 348deg, transparent 360deg)`,
              } as CSSProperties
            }
          />
        </span>
      )}
      <div className="relative h-full w-full" style={{ borderRadius: `calc(${radius} - 1.5px)` }}>
        {children}
      </div>
    </div>
  );
}

interface ShinyTextProps {
  text: string;
  className?: string;
  speed?: string;
}

/** React Bits-style ShinyText: smooth sweeping specular sheen across crisp display typography. */
export function ShinyText({ text, className = '', speed = '4.8s' }: ShinyTextProps) {
  return (
    <span
      className={`rb-shiny-text ${className}`}
      style={{ '--rb-shiny-speed': speed } as CSSProperties}
    >
      {text}
    </span>
  );
}

interface BlurTextProps {
  text: string;
  className?: string;
  delay?: number;
  highlight?: boolean;
}

/** React Bits-style BlurText: word-by-word deblur spring entrance (fires once, reduced-motion safe). */
export function BlurText({ text, className = '', delay = 0, highlight = false }: BlurTextProps) {
  const reduced = useReducedMotion();
  const words = text.split(' ');
  if (reduced) {
    return <span className={`${highlight ? 'gold-liquid-text' : ''} ${className}`}>{text}</span>;
  }
  return (
    <span className={`inline-flex flex-wrap gap-x-[0.22em] ${className}`}>
      {words.map((word, i) => (
        <motion.span
          key={`${word}-${i}`}
          initial={{ opacity: 0, y: 14, filter: 'blur(10px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ type: 'spring', stiffness: 280, damping: 24, delay: delay + i * 0.055 }}
          className={`inline-block ${highlight ? 'gold-liquid-text' : ''}`}
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
}

const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

interface DecryptedTextProps {
  text: string;
  className?: string;
  /** Re-runs the brief scramble whenever this value changes (e.g., player ID). */
  triggerKey?: string;
}

/**
 * React Bits-style DecryptedText: brief broadcast glyph scramble resolving smoothly left-to-right.
 * Automatically disabled under prefers-reduced-motion.
 */
export function DecryptedText({ text, className = '', triggerKey }: DecryptedTextProps) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(text);

  useEffect(() => {
    if (reduced || !text) {
      setDisplay(text);
      return;
    }
    let step = 0;
    const total = Math.max(6, Math.min(11, Math.ceil(text.length * 0.65)));
    const id = window.setInterval(() => {
      step += 1;
      const revealed = Math.floor((step / total) * text.length);
      if (step >= total) {
        setDisplay(text);
        window.clearInterval(id);
        return;
      }
      let next = '';
      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (i < revealed || ch === ' ' || ch === '·' || ch === '₹') {
          next += ch;
        } else {
          next += SCRAMBLE_CHARS[(i * 7 + step * 13) % SCRAMBLE_CHARS.length];
        }
      }
      setDisplay(next);
    }, 34);
    return () => window.clearInterval(id);
  }, [text, triggerKey, reduced]);

  return <span className={className}>{display}</span>;
}

interface MagnetProps {
  children: ReactNode;
  strength?: number;
  className?: string;
}

/** React Bits-style Magnet: subtle mouse-only cursor attraction on primary CTAs (disabled on touch). */
export function Magnet({ children, strength = 0.22, className = '' }: MagnetProps) {
  const reduced = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 320, damping: 22 });
  const sy = useSpring(y, { stiffness: 320, damping: 22 });

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - (r.left + r.width / 2)) * strength);
    y.set((e.clientY - (r.top + r.height / 2)) * strength);
  };
  const onLeave = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <motion.div className={className} style={{ x: sx, y: sy }} onPointerMove={onMove} onPointerLeave={onLeave}>
      {children}
    </motion.div>
  );
}
