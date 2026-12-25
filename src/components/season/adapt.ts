/**
 * The one place where match-engine shapes (src/lib/match) become the plain view
 * models the season components render, and the stadium contract's TrackedBall.
 */
import type { DeliveryOutcome, TrackedBall, WagonShot } from '@/components/stadium/types';
import { dismissalText, type BallEvent, type BowlerChoice, type InningsState, type MatchState, type XIProblem } from './match-api';
import type { BallChip, BallKind, BatRow, BatterNow, BowlRow, BowlerNow, BowlerOption, CommentaryLine, InningsView, LiveView } from './types';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One delivery as the scorer writes it. */
export function chipOf(e: BallEvent): BallChip {
  const id = `b${e.seq}`;
  if (e.wicket) {
    return { id, label: e.runs.total > 0 ? `W+${e.runs.total}` : 'W', kind: 'wicket', title: `wicket, ${e.wicket.playerOut} ${e.wicket.text}` };
  }
  if (e.extra) {
    const bat = e.runs.bat;
    switch (e.extra.kind) {
      case 'wide':
        return { id, label: e.runs.total > 1 ? `${e.runs.total}wd` : 'wd', kind: 'extra', title: e.runs.total > 1 ? `wide, ${plural(e.runs.total, 'run')}` : 'wide' };
      case 'noball':
        return {
          id, label: bat > 0 ? `${bat}nb` : 'nb', kind: bat >= 6 ? 'six' : bat >= 4 ? 'four' : 'extra',
          title: bat > 0 ? `no-ball, ${plural(bat, 'run')} off the bat` : 'no-ball',
        };
      case 'bye':
        return { id, label: `${e.extra.runs}b`, kind: 'extra', title: plural(e.extra.runs, 'bye') };
      case 'legbye':
        return { id, label: `${e.extra.runs}lb`, kind: 'extra', title: plural(e.extra.runs, 'leg bye') };
    }
  }
  const bat = e.runs.bat;
  const kind: BallKind = bat === 0 ? 'dot' : bat >= 6 ? 'six' : bat >= 4 ? 'four' : 'run';
  return { id, label: String(bat), kind, title: bat === 0 ? 'dot ball' : plural(bat, 'run') };
}

const HEADLINES: Array<[BallEvent['tags'][number], string]> = [
  ['HAT_TRICK', 'HAT-TRICK'], ['WICKET', 'OUT'], ['HUNDRED', 'HUNDRED'], ['SIX', 'SIX'], ['FOUR', 'FOUR'], ['FIFTY', 'FIFTY'],
  ['NO_BALL', 'NO-BALL'], ['WIDE', 'WIDE'], ['MAIDEN', 'MAIDEN'],
];

export function commentaryLine(e: BallEvent): CommentaryLine {
  const headline = HEADLINES.find(([tag]) => e.tags.includes(tag))?.[1];
  return { id: `c${e.seq}`, over: e.superOver ? `SO ${e.label}` : e.label, text: e.commentary, kind: chipOf(e).kind, headline };
}

/**
 * Engine angles are relative to the batter (+90 is his off side); the stadium
 * contract is absolute, seen from above with the bowler at the bottom: 90 is the
 * right of the picture, which is the leg side of a right-hander.
 */
export function absoluteAngle(batterAngle: number, rightHanded: boolean): number {
  const deg = rightHanded ? -batterAngle : batterAngle;
  return ((deg % 360) + 360) % 360;
}

function outcomeOf(e: BallEvent): DeliveryOutcome {
  if (e.wicket) return 'wicket';
  if (e.runs.bat >= 6) return 'six';
  if (e.runs.bat >= 4) return 'four';
  if (e.extra) return e.extra.kind;
  return e.runs.bat > 0 ? 'runs' : 'dot';
}

/** The delivery in the stadium contract's terms, or null when the engine kept no tracking for it. */
export function trackedBall(matchId: string, e: BallEvent, rightHanded = true): TrackedBall | null {
  const t = e.tracking;
  if (!t) return null;
  return {
    id: `${matchId}:${e.seq}`,
    bowlerType: t.bowling === 'pace' ? 'PACE' : 'SPIN',
    speedKph: t.speedKph,
    rightHanded,
    // Both use the striker's stumps as the origin and his off side as positive, so these carry over unchanged.
    length: t.pitch ? t.pitch.y : null,
    line: t.pitch ? t.pitch.x : t.stumps.x,
    atStumps: { line: t.stumps.x, height: t.stumps.z },
    hitsStumps: t.hittingStumps,
    outcome: outcomeOf(e),
    runs: e.runs.total,
    shot: t.distance > 0 ? { angleDeg: absoluteAngle(t.angle, rightHanded), distance: t.distance, aerial: t.aerial } : undefined,
  };
}

/** A scoring stroke for the wagon wheel; null for anything that was not hit for runs. */
export function wagonShot(e: BallEvent, rightHanded = true): WagonShot | null {
  const t = e.tracking;
  if (!t || t.distance <= 0 || e.runs.bat <= 0) return null;
  return { angleDeg: Math.round(absoluteAngle(t.angle, rightHanded)), distance: Math.round(t.distance * 10) / 10, runs: e.runs.bat, aerial: t.aerial };
}

const ORDINALS = ['1st', '2nd'];

export function inningsLabel(no: number, superOver: boolean): string {
  if (!superOver) return `${ORDINALS[no - 1] ?? `${no}th`} innings`;
  return no <= 4 ? 'Super Over' : `Super Over ${Math.ceil((no - 2) / 2)}`;
}

const started = (inn: InningsState) => inn.closed || inn.balls + inn.wides + inn.noBalls > 0;

function inningsView(st: MatchState, inn: InningsState, wagon: WagonShot[]): InningsView {
  const batting = st.teams[inn.batting];
  const bowling = st.teams[inn.bowling];
  const running = st.status === 'live' && !inn.closed;
  const batRows: BatRow[] = [];
  inn.bat
    .map((line, index) => ({ line, index }))
    .sort((a, b) => (a.line?.position ?? 99) - (b.line?.position ?? 99))
    .forEach(({ line, index }) => {
      const p = batting.xi[index];
      if (!line || !p) return;
      batRows.push({
        id: p.id, name: p.name, how: line.out ? dismissalText(line.out, bowling) : 'not out',
        runs: line.runs, balls: line.balls, fours: line.fours, sixes: line.sixes, out: line.out !== null,
        atCrease: running && line.out === null ? true : undefined,
        onStrike: running && line.out === null && inn.striker === index ? true : undefined,
      });
    });
  // Bowlers in the order they first came on.
  const used: number[] = [];
  for (const over of inn.overs) if (!used.includes(over.bowler)) used.push(over.bowler);
  if (inn.bowler >= 0 && !used.includes(inn.bowler)) used.push(inn.bowler);
  const bowlRows: BowlRow[] = [];
  for (const index of used) {
    const line = inn.bowl[index];
    const p = bowling.xi[index];
    if (line && p) bowlRows.push({ id: p.id, name: p.name, balls: line.balls, maidens: line.maidens, runs: line.runs, wickets: line.wickets, wides: line.wides, noBalls: line.noBalls });
  }
  let total = 0;
  const overs = inn.overs.map((over, i) => {
    total += over.runs;
    return { over: i + 1, runs: over.runs, wickets: over.wickets, total };
  });
  if (!inn.closed && inn.bowler >= 0 && (inn.overBalls > 0 || inn.overRuns > 0)) {
    overs.push({ over: overs.length + 1, runs: inn.overRuns, wickets: inn.overWickets, total: inn.runs });
  }
  return {
    id: `inn${inn.no}`,
    label: inningsLabel(inn.no, inn.superOver),
    battingId: batting.id,
    bowlingId: bowling.id,
    score: { runs: inn.runs, wickets: inn.wickets, balls: inn.balls },
    target: inn.target ?? undefined,
    extras: { byes: inn.byes, legByes: inn.legByes, wides: inn.wides, noBalls: inn.noBalls, penalties: 0 },
    batting: batRows,
    yetToBat: inn.order.filter((index) => inn.bat[index] === null).map((index) => batting.xi[index].name),
    bowling: bowlRows,
    fallOfWickets: inn.fow.map((w) => ({ wicket: w.wicket, score: w.runs, balls: w.balls, name: batting.xi[w.batter].name })),
    overs,
    wagon,
  };
}

/** Every innings that has had a ball bowled, as the scorecard and the charts want it. `wagon` is indexed by innings number - 1. */
export function inningsViews(st: MatchState, wagon: WagonShot[][] = []): InningsView[] {
  return st.innings.filter(started).map((inn) => inningsView(st, inn, wagon[inn.no - 1] ?? []));
}

/** The scoreboard for the innings in progress, straight from the match state. */
export function liveView(st: MatchState, feed: { over: BallChip[]; recent: BallChip[] }): LiveView | null {
  const inn = st.innings[st.innings.length - 1];
  if (!inn) return null;
  const batting = st.teams[inn.batting];
  const bowling = st.teams[inn.bowling];
  const batter = (index: number, onStrike: boolean): BatterNow | null => {
    const player = batting.xi[index];
    const line = inn.bat[index];
    if (!player || !line || line.out) return null;
    return { id: player.id, name: player.name, key: player.key, runs: line.runs, balls: line.balls, fours: line.fours, sixes: line.sixes, onStrike };
  };
  const stand = inn.partnerships[inn.partnerships.length - 1];
  const standOpen = stand && !inn.closed && inn.fow.length < stand.wicket;
  // Between overs the engine has not named the next bowler yet: keep showing the one who just finished.
  const bowlerIndex = inn.bowler >= 0 ? inn.bowler : inn.lastBowler;
  const bowlerPlayer = bowling.xi[bowlerIndex];
  const bowlerLine = inn.bowl[bowlerIndex];
  const bowler: BowlerNow | null = bowlerPlayer
    ? {
        id: bowlerPlayer.id, name: bowlerPlayer.name, key: bowlerPlayer.key,
        balls: bowlerLine?.balls ?? 0, runs: bowlerLine?.runs ?? 0, wickets: bowlerLine?.wickets ?? 0, maidens: bowlerLine?.maidens ?? 0,
      }
    : null;
  return {
    inningsLabel: inningsLabel(inn.no, inn.superOver),
    battingId: batting.id,
    bowlingId: bowling.id,
    score: { runs: inn.runs, wickets: inn.wickets, balls: inn.balls },
    maxBalls: inn.maxBalls,
    target: inn.target ?? undefined,
    partnership: standOpen ? { runs: stand.runs, balls: stand.balls } : { runs: 0, balls: 0 },
    batters: [batter(inn.striker, true), batter(inn.nonStriker, false)].filter((b): b is BatterNow => b !== null),
    bowler,
    thisOver: feed.over,
    lastSix: feed.recent.slice(-6),
    freeHit: inn.freeHit,
  };
}

/** The engine's reasons an eleven is illegal, as sentences for the picker. */
export function xiProblemText(problems: XIProblem[]): string[] {
  return problems.map((p) => `${p.message}.`);
}

/** Who may bowl the over about to start, as the picker shows them. */
export function bowlerOptions(choices: BowlerChoice[]): BowlerOption[] {
  return choices.map((c) => {
    const [whole, part] = c.overs.split('.');
    return {
      id: c.playerId, name: c.name, bowlingType: c.type ?? undefined,
      balls: Number(whole) * 6 + Number(part ?? 0), runs: c.runs, wickets: c.wickets, suggested: c.recommended,
    };
  });
}
