'use client';

import { useState } from 'react';
import PlayerPhoto from '@/components/media/PlayerPhoto';
import type { SquadPlayerView } from './types';

export interface XICounts {
  overseas: number;
  keepers: number;
  bowlers: number;
}

interface XIPickerProps {
  squad: SquadPlayerView[];
  /** Player ids in batting order. */
  xi: string[];
  /** Why this eleven is not legal, in the engine's words; empty when it is. */
  problems: string[];
  counts: XICounts;
  onChange: (xi: string[]) => void;
  onReset: () => void;
}

function roleText(p: SquadPlayerView): string {
  if (p.role === 'WK') return 'Keeper';
  if (p.role === 'BAT') return 'Batter';
  const kind = p.bowlingType === 'SPIN' ? 'Spin' : 'Pace';
  return p.role === 'AR' ? `${kind} all-rounder` : `${kind} bowler`;
}

function Pill({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`num inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 text-sm font-semibold ${ok ? 'bg-go/15 text-go' : 'bg-stop/15 text-stop'}`}>
      <span aria-hidden>{ok ? '✓' : '✕'}</span>
      {children}
    </span>
  );
}

function PlayerButton({ player, picked, onTap, label }: { player: SquadPlayerView; picked: boolean; onTap: () => void; label: string }) {
  return (
    <button
      type="button" onClick={onTap} aria-pressed={picked} aria-label={label}
      className={`flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${picked ? 'bg-gold/20 ring-2 ring-gold' : 'hover:bg-white/[0.07]'}`}
    >
      <PlayerPhoto player={player} className="h-11 w-11 rounded-full" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {player.name}
          {player.isOverseas && <span className="ml-1 text-xs text-gold" title="Overseas player">✈<span className="sr-only"> overseas</span></span>}
        </span>
        <span className="block truncate text-xs text-muted">{roleText(player)}{player.note ? ` · ${player.note}` : ''}</span>
      </span>
      <span className="num shrink-0 text-right text-xs leading-tight text-muted">
        <span className="block">Bat <span className="text-sm font-semibold text-text">{player.bat}</span></span>
        <span className="block">Bowl <span className="text-sm font-semibold text-text">{player.bowl}</span></span>
      </span>
    </button>
  );
}

/**
 * Playing-eleven picker. Tap two players to swap them: two of the eleven trade batting
 * positions, one from each list makes a change. The arrows move a batter one place.
 */
export default function XIPicker({ squad, xi, problems, counts, onChange, onReset }: XIPickerProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const byId = new Map(squad.map((p) => [p.id, p]));
  const eleven = xi.map((id) => byId.get(id)).filter((p): p is SquadPlayerView => !!p);
  const bench = squad.filter((p) => !xi.includes(p.id));
  const pickedPlayer = picked ? byId.get(picked) : undefined;

  const tap = (id: string) => {
    if (picked === id) return setPicked(null);
    const target = xi.indexOf(id);
    if (!picked) {
      // A short eleven takes a bench player straight in.
      if (target < 0 && xi.length < 11) return onChange([...xi, id]);
      return setPicked(id);
    }
    const source = xi.indexOf(picked);
    if (source < 0 && target < 0) return setPicked(id);
    const next = xi.slice();
    if (source >= 0 && target >= 0) [next[source], next[target]] = [next[target], next[source]];
    else if (source >= 0) next[source] = id;
    else next[target] = picked;
    onChange(next);
    setPicked(null);
  };

  const move = (index: number, by: number) => {
    const to = index + by;
    if (to < 0 || to >= xi.length) return;
    const next = xi.slice();
    [next[index], next[to]] = [next[to], next[index]];
    onChange(next);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Pill ok={xi.length === 11}>{xi.length}/11 players</Pill>
        <Pill ok={counts.overseas <= 4}>{counts.overseas}/4 overseas</Pill>
        <Pill ok={counts.keepers >= 1}>{counts.keepers} keeper{counts.keepers === 1 ? '' : 's'}</Pill>
        <Pill ok={counts.bowlers >= 5}>{counts.bowlers} bowling options</Pill>
        <button type="button" onClick={() => { setPicked(null); onReset(); }} className="ml-auto min-h-11 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-white/5">
          Reset to best eleven
        </button>
      </div>

      {problems.length > 0 ? (
        <ul role="alert" className="mt-3 space-y-1 rounded-xl border border-stop/50 bg-stop/10 p-3 text-sm">
          {problems.map((problem) => <li key={problem} className="flex gap-2"><span aria-hidden className="text-stop">✕</span>{problem}</li>)}
        </ul>
      ) : (
        <p className="mt-3 rounded-xl border border-go/30 bg-go/10 p-3 text-sm"><span aria-hidden className="text-go">✓ </span>This eleven is legal.</p>
      )}

      <p className="mt-3 text-sm text-muted" role="status">
        {pickedPlayer
          ? `${pickedPlayer.name} selected. Now tap the player to swap with, or tap again to cancel.`
          : 'Tap two players to swap them: two of the eleven trade batting positions; one from each list makes a change.'}
      </p>

      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="xi-heading">
          <h3 id="xi-heading" className="display text-sm font-semibold uppercase tracking-widest text-muted">Playing eleven · batting order</h3>
          <ol className="mt-2 space-y-1">
            {eleven.map((p, i) => (
              <li key={p.id} className="flex items-center gap-1 rounded-xl bg-white/[0.04] pr-1">
                <span className="num w-7 shrink-0 text-center text-base font-bold text-muted">{i + 1}</span>
                <PlayerButton player={p} picked={picked === p.id} onTap={() => tap(p.id)} label={`${p.name}, batting at ${i + 1}, ${roleText(p)}${p.isOverseas ? ', overseas' : ''}`} />
                <span className="flex shrink-0 flex-col">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${p.name} up the order`} className="flex h-7 w-11 items-center justify-center rounded-md text-muted hover:bg-white/10 disabled:opacity-25">▲</button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === eleven.length - 1} aria-label={`Move ${p.name} down the order`} className="flex h-7 w-11 items-center justify-center rounded-md text-muted hover:bg-white/10 disabled:opacity-25">▼</button>
                </span>
              </li>
            ))}
            {eleven.length === 0 && <li className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nobody picked yet. Tap players on the bench to bring them in.</li>}
          </ol>
        </section>

        <section aria-labelledby="bench-heading">
          <h3 id="bench-heading" className="display text-sm font-semibold uppercase tracking-widest text-muted">Bench · {bench.length}</h3>
          <ul className="mt-2 space-y-1">
            {bench.map((p) => (
              <li key={p.id} className="flex rounded-xl bg-white/[0.04]">
                <PlayerButton player={p} picked={picked === p.id} onTap={() => tap(p.id)} label={`${p.name}, on the bench, ${roleText(p)}${p.isOverseas ? ', overseas' : ''}`} />
              </li>
            ))}
            {bench.length === 0 && <li className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">The whole squad is in the eleven.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
