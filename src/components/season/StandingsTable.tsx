'use client';

import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { signed } from './format';
import type { FormMark, StandingRow } from './types';

const FORM_STYLE: Record<FormMark, string> = {
  W: 'bg-go/20 text-go',
  L: 'bg-stop/20 text-stop',
  T: 'bg-white/10 text-muted',
};
const FORM_WORD: Record<FormMark, string> = { W: 'won', L: 'lost', T: 'tied' };

interface StandingsTableProps {
  /** Undefined while the season is loading. */
  rows: StandingRow[] | undefined;
  userId: string;
  /** Short team codes and no form column: for the hub overview and narrow side panels. */
  compact?: boolean;
  qualifiers?: number;
}

export default function StandingsTable({ rows, userId, compact = false, qualifiers = 4 }: StandingsTableProps) {
  if (!rows) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading the points table">
        {Array.from({ length: 10 }, (_, i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-white/5 motion-reduce:animate-none" />)}
      </div>
    );
  }
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted">The table appears once the fixtures are drawn.</p>;

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="num w-full text-sm">
          <caption className="sr-only">Points table. The top {qualifiers} qualify for the playoffs.</caption>
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
              <th scope="col" className="w-7 py-1.5 font-medium">#</th>
              <th scope="col" className="font-medium">Team</th>
              <th scope="col" className="w-8 text-right font-medium"><abbr title="Played" className="no-underline">P</abbr></th>
              <th scope="col" className="w-8 text-right font-medium"><abbr title="Won" className="no-underline">W</abbr></th>
              <th scope="col" className="w-8 text-right font-medium"><abbr title="Lost" className="no-underline">L</abbr></th>
              <th scope="col" className="w-10 text-right font-medium"><abbr title="Points" className="no-underline">Pts</abbr></th>
              <th scope="col" className="w-16 text-right font-medium"><abbr title="Net run rate" className="no-underline">NRR</abbr></th>
              {!compact && <th scope="col" className="hidden w-32 pl-4 font-medium sm:table-cell">Last five</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const team = FRANCHISE_BY_ID[row.teamId];
              const mine = row.teamId === userId;
              return (
                <tr
                  key={row.teamId}
                  className={`border-t border-line ${mine ? 'bg-white/[0.07]' : ''} ${i === qualifiers - 1 ? 'border-b-2 border-b-gold/60' : ''}`}
                >
                  <td className="py-2 pr-1 text-muted">{i + 1}</td>
                  <th scope="row" className="py-1 text-left font-normal">
                    <span className="flex items-center gap-2">
                      <TeamCrest teamId={row.teamId} className="h-7 w-7" />
                      <span className="display min-w-0 truncate text-base font-semibold">
                        {compact ? team?.code : <><span className="sm:hidden">{team?.code}</span><span className="hidden sm:inline">{team?.name}</span></>}
                      </span>
                      {mine && <span className="rounded bg-gold px-1 text-[10px] font-bold uppercase tracking-wider text-ink">You</span>}
                    </span>
                  </th>
                  <td className="text-right">{row.played}</td>
                  <td className="text-right">{row.won}</td>
                  <td className="text-right">{row.lost}</td>
                  <td className="text-right text-base font-bold">{row.points}</td>
                  <td className="text-right">{row.played > 0 ? signed(row.nrr) : '–'}</td>
                  {!compact && (
                    <td className="hidden pl-4 sm:table-cell">
                      <span className="flex gap-1">
                        {row.form.slice(-5).map((mark, k) => (
                          <span key={k} className={`flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold ${FORM_STYLE[mark]}`}>
                            <span aria-hidden>{mark}</span>
                            <span className="sr-only">{FORM_WORD[mark]}</span>
                          </span>
                        ))}
                        {row.form.length === 0 && <span className="text-muted">–</span>}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">Top {qualifiers} qualify (above the gold line). A win is 2 points, a tie that stays a tie 1; level on points is split by net run rate.</p>
    </div>
  );
}
