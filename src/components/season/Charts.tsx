'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { WagonShot } from '@/components/stadium/types';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { CHART_SURFACE, SHOT_COLOR, seriesPair, teamSeries } from './colors';
import { oversText } from './format';
import type { FallOfWicket, OverSummary } from './types';

export interface ChartInnings {
  teamId: string;
  label: string;
  /** Legal balls bowled, so an innings that ended mid-over stops at the right place. */
  balls: number;
  overs: OverSummary[];
  fallOfWickets: FallOfWicket[];
}

const GRID = 'rgba(255,255,255,0.09)';
const AXIS_TEXT = '#93a0bd';
const TEXT = '#eaf0ff';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const codeOf = (teamId: string) => FRANCHISE_BY_ID[teamId]?.code ?? teamId.toUpperCase();

function colorsFor(innings: ChartInnings[]): string[] {
  if (innings.length === 0) return [];
  if (innings.length === 1) return [teamSeries(innings[0].teamId)];
  return seriesPair(innings[0].teamId, innings[1].teamId);
}

/** Score and wickets of an innings once `over` overs have gone (or at its end, if it finished sooner). */
function stateAfter(inn: ChartInnings, over: number): { total: number; wickets: number; ended: boolean } | null {
  if (inn.overs.length === 0) return null;
  let wickets = 0;
  let total = 0;
  for (const o of inn.overs) {
    if (o.over > over) break;
    wickets += o.wickets;
    total = o.total;
  }
  return { total, wickets, ended: inn.overs[inn.overs.length - 1].over < over };
}

function Legend({ innings, colors, mark }: { innings: ChartInnings[]; colors: string[]; mark: 'line' | 'bar' }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {innings.map((inn, i) => (
        <li key={inn.label} className="flex items-center gap-1.5">
          <span aria-hidden className={mark === 'line' ? 'h-0.5 w-4 rounded-full' : 'h-3 w-2 rounded-t-sm'} style={{ background: colors[i] }} />
          <span className="font-semibold text-text">{codeOf(inn.teamId)}</span> {inn.label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="h-2 w-2 rounded-full bg-text" />
        Wicket
      </li>
    </ul>
  );
}

function Tooltip({ left, width, title, rows }: { left: number; width: number; title: string; rows: Array<{ color: string; value: string; name: string }> }) {
  const box = 150;
  return (
    <div
      className="pointer-events-none absolute top-1 z-10 rounded-lg border border-line bg-ink/95 px-2.5 py-1.5 text-xs shadow-xl"
      style={{ left: Math.min(Math.max(4, left - box / 2), Math.max(4, width - box - 4)), width: box }}
    >
      <p className="text-muted">{title}</p>
      {rows.map((row) => (
        <p key={row.name} className="mt-0.5 flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: row.color }} />
          <span className="num text-sm font-semibold text-text">{row.value}</span>
          <span className="truncate text-muted">{row.name}</span>
        </p>
      ))}
    </div>
  );
}

function useOverCursor(maxOvers: number, plotLeft: number, plotWidth: number, lastOver: number) {
  const [over, setOver] = useState<number | null>(null);
  const clamp = (value: number) => Math.min(maxOvers, Math.max(1, value));
  return {
    over,
    handlers: {
      onPointerMove: (event: PointerEvent<SVGSVGElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        setOver(clamp(Math.ceil(((event.clientX - rect.left - plotLeft) / plotWidth) * maxOvers)));
      },
      onPointerLeave: () => setOver(null),
      onFocus: () => setOver((current) => current ?? clamp(lastOver)),
      onBlur: () => setOver(null),
      onKeyDown: (event: KeyboardEvent<SVGSVGElement>) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        setOver((current) => clamp((current ?? lastOver) + (event.key === 'ArrowRight' ? 1 : -1)));
      },
    },
  };
}

function EmptyChart({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{text}</p>;
}

/** Cumulative runs of both innings, over by over, with the wickets marked. */
export function Worm({ innings, maxOvers = 20 }: { innings: ChartInnings[]; maxOvers?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const series = innings.slice(0, 2);
  const colors = colorsFor(series);
  const height = 250;
  const m = { l: 34, r: 58, t: 12, b: 26 };
  const plotW = Math.max(60, width - m.l - m.r);
  const plotH = height - m.t - m.b;
  const top = Math.max(50, ...series.map((inn) => inn.overs[inn.overs.length - 1]?.total ?? 0));
  const step = top > 160 ? 50 : 25;
  const yMax = Math.ceil(top / step) * step;
  const x = (over: number) => m.l + (over / maxOvers) * plotW;
  const y = (runs: number) => m.t + plotH - (runs / yMax) * plotH;
  const lastOver = Math.max(1, ...series.map((inn) => inn.overs[inn.overs.length - 1]?.over ?? 1));
  const cursor = useOverCursor(maxOvers, m.l, plotW, lastOver);

  if (series.every((inn) => inn.overs.length === 0)) return <EmptyChart text="The worm starts once the first over is bowled." />;

  const lines = series.map((inn) => {
    const points: Array<[number, number]> = [[0, 0]];
    inn.overs.forEach((o, i) => {
      const last = i === inn.overs.length - 1;
      points.push([last && inn.balls < o.over * 6 ? inn.balls / 6 : o.over, o.total]);
    });
    return points;
  });
  const ends = lines.map((points) => points[points.length - 1]);
  // End labels are only drawn while they have room; the legend carries identity when the lines finish together.
  const labelsFit = ends.length < 2 || Math.abs(y(ends[0][1]) - y(ends[1][1])) >= 16;
  const ticks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);
  const summary = series.map((inn) => `${codeOf(inn.teamId)} ${inn.overs[inn.overs.length - 1]?.total ?? 0} after ${oversText(inn.balls)} overs`).join('; ');

  return (
    <figure>
      <Legend innings={series} colors={colors} mark="line" />
      <div ref={ref} className="relative mt-2">
        {width > 0 && (
          <svg
            width={width} height={height} role="img" tabIndex={0}
            aria-label={`Worm: cumulative runs by over. ${summary}. Use the left and right arrow keys to read each over.`}
            className="block touch-pan-y rounded-lg outline-offset-2"
            {...cursor.handlers}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.l} x2={m.l + plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={m.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={AXIS_TEXT} className="num">{t}</text>
              </g>
            ))}
            {[5, 10, 15, 20].filter((o) => o <= maxOvers).map((o) => (
              <text key={o} x={x(o)} y={height - 8} textAnchor="middle" fontSize={11} fill={AXIS_TEXT} className="num">{o}</text>
            ))}
            <text x={m.l} y={height - 8} fontSize={11} fill={AXIS_TEXT}>Overs</text>
            {cursor.over !== null && <line x1={x(cursor.over)} x2={x(cursor.over)} y1={m.t} y2={m.t + plotH} stroke="rgba(255,255,255,0.35)" strokeWidth={1} />}
            {lines.map((points, i) => (
              <polyline
                key={series[i].label} fill="none" stroke={colors[i]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
                points={points.map(([o, r]) => `${x(o).toFixed(1)},${y(r).toFixed(1)}`).join(' ')}
              />
            ))}
            {series.map((inn, i) => inn.fallOfWickets.map((w) => (
              <circle key={`${inn.label}-${w.wicket}`} cx={x(w.balls / 6)} cy={y(w.score)} r={4} fill={colors[i]} stroke={CHART_SURFACE} strokeWidth={2} />
            )))}
            {ends.map(([o, r], i) => (
              <g key={series[i].label}>
                <circle cx={x(o)} cy={y(r)} r={4.5} fill={colors[i]} stroke={CHART_SURFACE} strokeWidth={2} />
                {labelsFit && (
                  <text x={x(o) + 9} y={y(r) + 4} fontSize={12} fontWeight={600} fill={TEXT} className="num">
                    {codeOf(series[i].teamId)} {r}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}
        {cursor.over !== null && width > 0 && (
          <Tooltip
            left={x(cursor.over)} width={width} title={`After ${cursor.over} ${cursor.over === 1 ? 'over' : 'overs'}`}
            rows={series.flatMap((inn, i) => {
              const state = stateAfter(inn, cursor.over ?? 0);
              return state ? [{ color: colors[i], value: `${state.total}/${state.wickets}`, name: `${codeOf(inn.teamId)}${state.ended ? ' (innings over)' : ''}` }] : [];
            })}
          />
        )}
      </div>
    </figure>
  );
}

/** Runs off each over, innings side by side, with a dot for every wicket in the over. */
export function Manhattan({ innings, maxOvers = 20 }: { innings: ChartInnings[]; maxOvers?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const series = innings.slice(0, 2);
  const colors = colorsFor(series);
  const height = 230;
  const m = { l: 30, r: 6, t: 16, b: 26 };
  const plotW = Math.max(60, width - m.l - m.r);
  const plotH = height - m.t - m.b;
  const top = Math.max(15, ...series.flatMap((inn) => inn.overs.map((o) => o.runs)));
  const yMax = Math.ceil((top + 3) / 5) * 5;
  const band = plotW / maxOvers;
  const gap = 2;
  const barW = Math.max(2, Math.min(24, (band - gap * (series.length + 1)) / Math.max(1, series.length)));
  const groupW = barW * series.length + gap * (series.length - 1);
  const y = (runs: number) => m.t + plotH - (runs / yMax) * plotH;
  const lastOver = Math.max(1, ...series.map((inn) => inn.overs[inn.overs.length - 1]?.over ?? 1));
  const cursor = useOverCursor(maxOvers, m.l, plotW, lastOver);

  if (series.every((inn) => inn.overs.length === 0)) return <EmptyChart text="Bars appear as each over is completed." />;

  const ticks = Array.from({ length: yMax / 5 + 1 }, (_, i) => i * 5);
  const best = series.map((inn) => inn.overs.reduce((a, b) => (b.runs > a.runs ? b : a), inn.overs[0]));
  const summary = series
    .map((inn, i) => (best[i] ? `${codeOf(inn.teamId)} best over ${best[i].runs} runs (over ${best[i].over})` : ''))
    .filter(Boolean)
    .join('; ');

  return (
    <figure>
      <Legend innings={series} colors={colors} mark="bar" />
      <div ref={ref} className="relative mt-2">
        {width > 0 && (
          <svg
            width={width} height={height} role="img" tabIndex={0}
            aria-label={`Manhattan: runs scored in each over. ${summary}. Use the left and right arrow keys to read each over.`}
            className="block touch-pan-y rounded-lg outline-offset-2"
            {...cursor.handlers}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.l} x2={m.l + plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={m.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={AXIS_TEXT} className="num">{t}</text>
              </g>
            ))}
            {[1, 5, 10, 15, 20].filter((o) => o <= maxOvers).map((o) => (
              <text key={o} x={m.l + (o - 0.5) * band} y={height - 8} textAnchor="middle" fontSize={11} fill={AXIS_TEXT} className="num">{o}</text>
            ))}
            {cursor.over !== null && (
              <rect x={m.l + (cursor.over - 1) * band} y={m.t} width={band} height={plotH} fill="rgba(255,255,255,0.07)" />
            )}
            {series.map((inn, i) => inn.overs.map((o) => {
              const left = m.l + (o.over - 1) * band + (band - groupW) / 2 + i * (barW + gap);
              const topY = y(o.runs);
              const radius = Math.min(4, barW / 2, (m.t + plotH - topY) / 2);
              const base = m.t + plotH;
              return (
                <g key={`${inn.label}-${o.over}`} opacity={cursor.over === null || cursor.over === o.over ? 1 : 0.55}>
                  {o.runs > 0 && (
                    <path
                      fill={colors[i]}
                      d={`M${left},${base}V${topY + radius}q0,${-radius} ${radius},${-radius}h${barW - 2 * radius}q${radius},0 ${radius},${radius}V${base}z`}
                    />
                  )}
                  {Array.from({ length: o.wickets }, (_, k) => (
                    <circle key={k} cx={left + barW / 2} cy={topY - 7 - k * 9} r={4} fill={TEXT} stroke={CHART_SURFACE} strokeWidth={2} />
                  ))}
                </g>
              );
            }))}
            <line x1={m.l} x2={m.l + plotW} y1={m.t + plotH} y2={m.t + plotH} stroke="rgba(255,255,255,0.25)" strokeWidth={1} />
          </svg>
        )}
        {cursor.over !== null && width > 0 && (
          <Tooltip
            left={m.l + (cursor.over - 0.5) * band} width={width} title={`Over ${cursor.over}`}
            rows={series.flatMap((inn, i) => {
              const o = inn.overs.find((item) => item.over === cursor.over);
              return o ? [{ color: colors[i], value: `${o.runs}${o.wickets ? ` · ${o.wickets}w` : ''}`, name: `${codeOf(inn.teamId)} runs` }] : [];
            })}
          />
        )}
      </div>
    </figure>
  );
}

/** The table twin of the worm and the Manhattan: every value they draw, as text. */
export function OverTable({ innings }: { innings: ChartInnings[] }) {
  const series = innings.slice(0, 2);
  const count = Math.max(0, ...series.map((inn) => inn.overs.length));
  if (count === 0) return null;
  return (
    <details className="rounded-xl border border-line">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Over by over</summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="num w-full min-w-[280px] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
              <th className="py-1 font-medium">Over</th>
              {series.map((inn) => (
                <th key={inn.label} className="text-right font-medium" colSpan={2}>{codeOf(inn.teamId)} runs · score</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: count }, (_, i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-1 text-muted">{i + 1}</td>
                {series.map((inn) => {
                  const o = inn.overs[i];
                  return o ? (
                    [
                      <td key={`${inn.label}-r`} className="text-right">{o.runs}{o.wickets > 0 && <span className="text-stop"> · {o.wickets}w</span>}</td>,
                      <td key={`${inn.label}-t`} className="text-right text-muted">{o.total}</td>,
                    ]
                  ) : (
                    <td key={inn.label} colSpan={2} className="text-right text-muted">–</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const PITCH_LENGTH = 20.12;

/** Rope distance from the striker on a bearing: longest straight, shortest square (the engine's own shape). */
function ropeAt(angleDeg: number, [straight, square]: [number, number]): number {
  return square + (straight - square) * Math.abs(Math.cos((angleDeg * Math.PI) / 180));
}

/**
 * Wagon wheel from above, in the picture the stadium contract defines: the striker in
 * the middle with the pitch running down to the bowler; 0 degrees is straight down the
 * ground, 90 degrees is to the right (the leg side of a right-hander), 180 behind.
 * Distances are measured from the striker, as the match engine reports them.
 */
export function WagonWheel({ shots, boundary = [72, 66], title }: { shots: WagonShot[]; boundary?: [number, number]; title?: string }) {
  const scoring = shots.filter((s) => s.runs > 0);
  const counts = {
    run: scoring.filter((s) => s.runs < 4).length,
    four: scoring.filter((s) => s.runs === 4 || s.runs === 5).length,
    six: scoring.filter((s) => s.runs >= 6).length,
  };
  const view = Math.max(...boundary) + 15;
  const point = (angleDeg: number, distance: number): [number, number] => {
    const rad = (angleDeg * Math.PI) / 180;
    return [Math.sin(rad) * distance, Math.cos(rad) * distance];
  };
  const rope = (offset: number) =>
    Array.from({ length: 72 }, (_, i) => point(i * 5, ropeAt(i * 5, boundary) + offset).map((v) => v.toFixed(1)).join(',')).join(' ');
  const lines = scoring.map((shot, i) => {
    const toRope = ropeAt(shot.angleDeg, boundary);
    const kind = shot.runs >= 6 ? 'six' : shot.runs >= 4 ? 'four' : 'run';
    // Fours stop at the rope and sixes clear it, whatever the exact carry, so the picture reads at a glance.
    const length = kind === 'six' ? Math.min(toRope + 11, Math.max(shot.distance, toRope + 4)) : Math.min(shot.distance, toRope);
    const [x, y] = point(shot.angleDeg, length);
    return { i, kind, x, y, shot } as const;
  });
  const order = { run: 0, four: 1, six: 2 } as const;
  lines.sort((a, b) => order[a.kind] - order[b.kind]);

  return (
    <figure>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {([['run', 'Ones, twos, threes'], ['four', 'Fours'], ['six', 'Sixes']] as const).map(([kind, label]) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: SHOT_COLOR[kind] }} />
            {label} <span className="num font-semibold text-text">{counts[kind]}</span>
          </li>
        ))}
      </ul>
      <svg
        viewBox={`${-view} ${-view} ${view * 2} ${view * 2}`} role="img"
        aria-label={`${title ?? 'Wagon wheel'}: ${counts.run} scoring shots in the ring, ${counts.four} fours and ${counts.six} sixes.`}
        className="mx-auto mt-2 block aspect-square w-full max-w-[420px]"
      >
        <polygon points={rope(10)} fill="#0c1a16" />
        <polygon points={rope(0)} fill="#12382a" stroke="rgba(255,255,255,0.55)" strokeWidth={0.8} strokeLinejoin="round" />
        <circle cy={PITCH_LENGTH / 2} r={27.4} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={0.5} />
        <rect x={-1.6} y={0} width={3.2} height={PITCH_LENGTH} rx={0.4} fill="#c8b98a" opacity={0.75} />
        {lines.map(({ i, kind, x, y, shot }) => (
          <g key={i}>
            <line
              x1={0} y1={0} x2={x} y2={y} stroke={SHOT_COLOR[kind]} strokeLinecap="round"
              strokeWidth={kind === 'run' ? 0.7 : 1.1} opacity={kind === 'run' ? 0.7 : 0.95}
              strokeDasharray={shot.aerial && kind !== 'six' ? '2.5 1.5' : undefined}
            />
            {kind !== 'run' && <circle cx={x} cy={y} r={1.5} fill={SHOT_COLOR[kind]} stroke="#12382a" strokeWidth={0.5} />}
            <line x1={0} y1={0} x2={x} y2={y} stroke="transparent" strokeWidth={5}>
              <title>{`${shot.runs} ${shot.runs === 1 ? 'run' : 'runs'}, ${Math.round(shot.distance)} m, ${shot.aerial ? 'in the air' : 'along the ground'}`}</title>
            </line>
          </g>
        ))}
        <circle r={1.4} fill={TEXT} />
        <g fontSize={4.6} fill={AXIS_TEXT} textAnchor="middle">
          <text y={-boundary[0] - 11.5}>Behind the wicket</text>
          <text y={boundary[0] + 14}>Straight</text>
          <text transform={`translate(${-boundary[1] - 11.5} 0) rotate(-90)`}>Off side</text>
          <text transform={`translate(${boundary[1] + 14} 0) rotate(-90)`}>Leg side</text>
        </g>
      </svg>
      <figcaption className="mt-1 text-center text-[11px] text-muted">
        {scoring.length === 0 ? 'No scoring shots yet.' : 'Striker in the middle, bowler below. Sides are named for a right-hander; dashed lines went in the air.'}
      </figcaption>
    </figure>
  );
}
