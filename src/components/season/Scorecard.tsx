'use client';

import { useState } from 'react';
import PlayerPhoto from '@/components/media/PlayerPhoto';
import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { economyText, oversText, runRate, strikeRateText } from './format';
import type { InningsView } from './types';

const TH = 'py-1.5 text-right font-medium';

function InningsCard({ innings }: { innings: InningsView }) {
  const team = FRANCHISE_BY_ID[innings.battingId];
  const { extras, score } = innings;
  const extrasTotal = extras.byes + extras.legByes + extras.wides + extras.noBalls + extras.penalties;

  return (
    <div>
      <header className="flex items-center gap-3">
        <TeamCrest teamId={innings.battingId} className="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <p className="display truncate text-xl font-semibold leading-tight">{team?.name ?? innings.battingId}</p>
          <p className="text-xs text-muted">{innings.label}{innings.target ? ` · target ${innings.target}` : ''}</p>
        </div>
        <p className="num text-3xl font-bold leading-none">
          {score.runs}/{score.wickets}
          <span className="ml-1.5 text-sm font-normal text-muted">({oversText(score.balls)})</span>
        </p>
      </header>

      <div className="mt-3 overflow-x-auto">
        <table className="num w-full text-sm">
          <caption className="sr-only">{team?.name} batting, {innings.label}</caption>
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted">
              <th scope="col" className="py-1.5 text-left font-medium">Batter</th>
              <th scope="col" className={`${TH} w-9`}><abbr title="Runs" className="no-underline">R</abbr></th>
              <th scope="col" className={`${TH} w-9`}><abbr title="Balls" className="no-underline">B</abbr></th>
              <th scope="col" className={`${TH} w-8`}>4s</th>
              <th scope="col" className={`${TH} w-8`}>6s</th>
              <th scope="col" className={`${TH} w-14`}><abbr title="Strike rate" className="no-underline">SR</abbr></th>
            </tr>
          </thead>
          <tbody>
            {innings.batting.map((b) => (
              <tr key={b.id} className={`border-t border-line ${b.atCrease ? 'bg-white/[0.06]' : ''}`}>
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                  <span className="flex items-center gap-2">
                    <PlayerPhoto player={b} className="h-9 w-9 rounded-full" />
                    <span className="min-w-0">
                      <span className="block truncate font-sans text-sm font-semibold">
                        {b.name}{b.onStrike && <span className="text-gold" title="On strike"> *</span>}
                      </span>
                      <span className={`block truncate font-sans text-xs ${b.out ? 'text-muted' : 'text-go'}`}>{b.how}</span>
                    </span>
                  </span>
                </th>
                <td className="text-right text-base font-bold">{b.runs}</td>
                <td className="text-right text-muted">{b.balls}</td>
                <td className="text-right text-muted">{b.fours}</td>
                <td className="text-right text-muted">{b.sixes}</td>
                <td className="text-right text-muted">{strikeRateText(b.runs, b.balls)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line">
              <th scope="row" className="py-1.5 text-left font-sans font-normal text-muted">
                Extras <span className="text-xs">(b {extras.byes}, lb {extras.legByes}, w {extras.wides}, nb {extras.noBalls}{extras.penalties ? `, p ${extras.penalties}` : ''})</span>
              </th>
              <td className="text-right font-semibold">{extrasTotal}</td>
              <td colSpan={4} />
            </tr>
            <tr className="border-t border-line">
              <th scope="row" className="py-1.5 text-left font-sans font-semibold">
                Total <span className="text-xs font-normal text-muted">({oversText(score.balls)} overs, run rate {runRate(score.runs, score.balls).toFixed(2)})</span>
              </th>
              <td className="text-right text-base font-bold" colSpan={2}>{score.runs}/{score.wickets}</td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </div>

      {innings.yetToBat.length > 0 && (
        <p className="mt-2 text-xs text-muted"><span className="font-semibold text-text">Did not bat:</span> {innings.yetToBat.join(', ')}</p>
      )}
      {innings.fallOfWickets.length > 0 && (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          <span className="font-semibold text-text">Fall of wickets:</span>{' '}
          {innings.fallOfWickets.map((w) => `${w.wicket}-${w.score} (${w.name}, ${oversText(w.balls)})`).join(', ')}
        </p>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="num w-full text-sm">
          <caption className="sr-only">{FRANCHISE_BY_ID[innings.bowlingId]?.name} bowling</caption>
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted">
              <th scope="col" className="py-1.5 text-left font-medium">Bowler</th>
              <th scope="col" className={`${TH} w-10`}><abbr title="Overs" className="no-underline">O</abbr></th>
              <th scope="col" className={`${TH} w-8`}><abbr title="Maidens" className="no-underline">M</abbr></th>
              <th scope="col" className={`${TH} w-9`}><abbr title="Runs" className="no-underline">R</abbr></th>
              <th scope="col" className={`${TH} w-8`}><abbr title="Wickets" className="no-underline">W</abbr></th>
              <th scope="col" className={`${TH} w-14`}><abbr title="Economy" className="no-underline">Econ</abbr></th>
              <th scope="col" className={`${TH} hidden w-9 sm:table-cell`}><abbr title="Wides" className="no-underline">Wd</abbr></th>
              <th scope="col" className={`${TH} hidden w-9 sm:table-cell`}><abbr title="No-balls" className="no-underline">Nb</abbr></th>
            </tr>
          </thead>
          <tbody>
            {innings.bowling.map((b) => (
              <tr key={b.id} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                  <span className="flex items-center gap-2">
                    <PlayerPhoto player={b} className="h-9 w-9 rounded-full" />
                    <span className="min-w-0 truncate font-sans text-sm font-semibold">{b.name}</span>
                  </span>
                </th>
                <td className="text-right text-muted">{oversText(b.balls)}</td>
                <td className="text-right text-muted">{b.maidens}</td>
                <td className="text-right text-muted">{b.runs}</td>
                <td className="text-right text-base font-bold">{b.wickets}</td>
                <td className="text-right text-muted">{economyText(b.runs, b.balls)}</td>
                <td className="hidden text-right text-muted sm:table-cell">{b.wides}</td>
                <td className="hidden text-right text-muted sm:table-cell">{b.noBalls}</td>
              </tr>
            ))}
            {innings.bowling.length === 0 && (
              <tr className="border-t border-line"><td colSpan={8} className="py-3 text-center font-sans text-muted">No overs bowled yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface ScorecardProps {
  /** Undefined while loading; empty before a ball is bowled. */
  innings: InningsView[] | undefined;
  /** Start on this innings (index); the last one by default, which is the live one. */
  initial?: number;
}

/** Full batting and bowling cards, one innings at a time. */
export default function Scorecard({ innings, initial }: ScorecardProps) {
  const [picked, setPicked] = useState<number | null>(initial ?? null);
  if (!innings) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading the scorecard">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-white/5 motion-reduce:animate-none" />)}
      </div>
    );
  }
  if (innings.length === 0) return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">The scorecard opens with the first ball.</p>;
  const index = Math.min(picked ?? innings.length - 1, innings.length - 1);

  return (
    <div>
      {innings.length > 1 && (
        <div role="tablist" aria-label="Innings" className="mb-3 flex gap-1.5 overflow-x-auto">
          {innings.map((inn, i) => (
            <button
              key={inn.id} type="button" role="tab" aria-selected={i === index} onClick={() => setPicked(i)}
              className={`display min-h-11 shrink-0 rounded-lg px-3 text-base font-semibold ${i === index ? 'bg-white/15 text-text' : 'text-muted hover:bg-white/5'}`}
            >
              {FRANCHISE_BY_ID[inn.battingId]?.code ?? inn.battingId} <span className="font-sans text-xs font-normal">{inn.label}</span>
            </button>
          ))}
        </div>
      )}
      <InningsCard innings={innings[index]} />
    </div>
  );
}
