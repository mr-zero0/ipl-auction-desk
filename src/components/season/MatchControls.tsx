'use client';

import PlayerPhoto from '@/components/media/PlayerPhoto';
import { oversText } from './format';
import { PLAY_SPEEDS, type BowlerOption, type IntentOption, type PlaySpeed } from './types';

const SPEED_LABEL: Record<string, string> = { 1: '1x', 2: '2x', 4: '4x', max: 'Max' };

export function SpeedControl({ speed, onSpeed }: { speed: PlaySpeed; onSpeed: (speed: PlaySpeed) => void }) {
  return (
    <div role="group" aria-label="Playback speed" className="flex rounded-xl border border-line p-0.5">
      {PLAY_SPEEDS.map((option) => (
        <button
          key={option} type="button" aria-pressed={speed === option} onClick={() => onSpeed(option)}
          className={`num min-h-11 min-w-11 flex-1 rounded-[10px] px-2 text-sm font-bold ${speed === option ? 'bg-white/20 text-text' : 'text-muted hover:bg-white/5'}`}
        >
          {SPEED_LABEL[String(option)]}
        </button>
      ))}
    </div>
  );
}

interface MatchControlsProps {
  playing: boolean;
  speed: PlaySpeed;
  /** Nothing can be bowled right now: a ball is in the air, a choice is pending, or the innings is over. */
  disabled?: boolean;
  onTogglePlay: () => void;
  onNextBall: () => void;
  onNextOver: () => void;
  onSpeed: (speed: PlaySpeed) => void;
  onFinishInnings: () => void;
  onFinishMatch: () => void;
}

/** Transport for a live match: step, auto-play at a chosen speed, or simulate ahead. */
export default function MatchControls({ playing, speed, disabled = false, onTogglePlay, onNextBall, onNextOver, onSpeed, onFinishInnings, onFinishMatch }: MatchControlsProps) {
  const step = 'min-h-11 rounded-xl border border-line px-2 text-xs font-semibold hover:bg-white/5 disabled:opacity-40 sm:min-h-12 sm:px-3 sm:text-sm';
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        <button
          type="button" onClick={onTogglePlay} aria-pressed={playing}
          className="display min-h-11 whitespace-nowrap rounded-xl bg-gold px-2 text-sm font-bold uppercase tracking-wider text-ink sm:min-h-12 sm:px-3 sm:text-lg"
        >
          {playing ? '❚❚ Pause' : '▶ Auto-play'}
        </button>
        <button type="button" onClick={onNextBall} disabled={disabled || playing} className={step}>Next ball</button>
        <button type="button" onClick={onNextOver} disabled={disabled || playing} className={step}>Next over</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-40 flex-1"><SpeedControl speed={speed} onSpeed={onSpeed} /></div>
        <button type="button" onClick={onFinishInnings} className={`${step} flex-1 whitespace-nowrap`}>Sim innings</button>
        <button type="button" onClick={onFinishMatch} className={`${step} flex-1 whitespace-nowrap`}>Sim match</button>
      </div>
    </div>
  );
}

/** How hard the user's batters go. The engine reads the game itself on "Auto". */
export function IntentControl({ options, value, onChange }: { options: IntentOption[]; value: string; onChange: (intent: string) => void }) {
  const current = options.find((o) => o.id === value);
  return (
    <div>
      <div role="group" aria-label="Batting intent" className="flex rounded-xl border border-line p-0.5">
        {options.map((option) => (
          <button
            key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)}
            className={`display min-h-11 flex-1 rounded-[10px] px-2 text-base font-semibold ${value === option.id ? 'bg-white/20 text-text' : 'text-muted hover:bg-white/5'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {current && <p className="mt-1.5 text-xs text-muted" role="status">{current.hint}</p>}
    </div>
  );
}

interface BowlerPickerProps {
  /** Over about to start, 1-based. */
  over: number;
  options: BowlerOption[];
  onPick: (bowlerId: string) => void;
  /** Hand the choice back to the captain for this over. */
  onAuto: () => void;
}

/** Shown before an over when the user has chosen to pick the bowlers. */
export function BowlerPicker({ over, options, onPick, onAuto }: BowlerPickerProps) {
  return (
    <section aria-label={`Choose the bowler for over ${over}`} className="glass rounded-2xl p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="display text-lg font-semibold">Who bowls over {over}?</h3>
        <button type="button" onClick={onAuto} className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-white/5">Captain decides</button>
      </div>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {options.map((bowler) => (
          <li key={bowler.id}>
            <button
              type="button" onClick={() => onPick(bowler.id)} disabled={!!bowler.blocked}
              className={`flex min-h-14 w-full items-center gap-2.5 rounded-xl border px-2 py-1.5 text-left disabled:opacity-45 ${bowler.suggested ? 'border-gold/70 bg-gold/10' : 'border-line bg-white/[0.04] hover:bg-white/[0.08]'}`}
            >
              <PlayerPhoto player={bowler} className="h-10 w-10 rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{bowler.name}</span>
                <span className="block truncate text-xs text-muted">
                  {bowler.blocked ?? `${bowler.bowlingType === 'SPIN' ? 'Spin' : 'Pace'}${bowler.suggested ? ' · captain’s pick' : ''}`}
                </span>
              </span>
              <span className="num shrink-0 text-right text-sm font-semibold">
                {bowler.wickets}/{bowler.runs}
                <span className="block text-xs font-normal text-muted">{oversText(bowler.balls)} ov</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {options.length === 0 && <p className="py-4 text-center text-sm text-muted">Nobody is free to bowl this over.</p>}
    </section>
  );
}
