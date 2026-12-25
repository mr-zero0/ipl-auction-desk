import { DEATH, PP } from './rates';
import { draw, drawNormal, type RngHolder } from './rng';
import type { BallTracking, Contact, DeliveryType, DismissalKind, ExtraKind, LengthName, LineName, ShotName } from './types';

/**
 * Ball-tracking data for the 3D tracker and the wagon wheel.
 *
 * The result of a ball is decided first by the ball model (so the scoring stays
 * calibrated); this module then tells the story of how it happened. Length,
 * line, movement and stroke are drawn from tables that are conditional on the
 * result: yorkers bowl people, short wide balls get cut for four, edges go to
 * the keeper off a good length outside off. Everything here is drawn from a
 * separate per-ball random stream, so asking for tracking never changes a match.
 */

export const STUMP_HALF_WIDTH = 0.1143;
export const STUMP_HEIGHT = 0.711;
export const BALL_RADIUS = 0.036;
export const PITCH_LENGTH = 20.12;

export interface TrackInput {
  rng: RngHolder;
  pace: boolean;
  bowlRating: number;
  /** +1 or -1: which way this bowler's stock ball moves; fixed per bowler. */
  turn: number;
  phase: number;
  kind: 'legal' | 'wide' | 'noball';
  batRuns: number;
  extraKind: ExtraKind | null;
  extraRuns: number;
  wicket: DismissalKind | null;
  keeperCatch: boolean;
  aggression: number;
  boundary: [number, number];
}

type Cls =
  | 'wide' | 'bowled' | 'lbw' | 'edge-catch' | 'outfield-catch' | 'return-catch' | 'stumped' | 'hit-wicket'
  | 'six' | 'four' | 'runs' | 'dot' | 'bye' | 'legbye';

const LENGTHS: LengthName[] = ['full-toss', 'yorker', 'full', 'good', 'back-of-length', 'short'];
const LINES: LineName[] = ['wide-outside-off', 'outside-off', 'off-stump', 'middle', 'leg-stump', 'down-leg'];

const PACE_LENGTH = [[1, 3, 24, 40, 21, 11], [2, 5, 18, 37, 24, 14], [7, 22, 21, 18, 15, 17]];
const SPIN_LENGTH = [2, 2, 30, 46, 14, 6];
const LENGTH_BY_CLASS: Record<Cls, number[]> = {
  wide: [0.3, 1.2, 1, 0.8, 0.8, 1.6],
  bowled: [0.4, 3, 1.7, 1.2, 0.25, 0.02],
  lbw: [0.4, 2.2, 2, 1.1, 0.25, 0],
  'edge-catch': [0.05, 0.1, 0.8, 1.6, 1.4, 0.7],
  'outfield-catch': [1.5, 0.5, 1.3, 0.8, 0.9, 1.6],
  'return-catch': [0.6, 0.3, 1.5, 1.2, 0.6, 0.2],
  stumped: [0, 0, 1.5, 1.4, 0.4, 0],
  'hit-wicket': [0, 0.5, 0.6, 0.8, 1.5, 1.8],
  six: [2.6, 0.25, 1.9, 0.7, 0.8, 1.5],
  four: [1.9, 0.5, 1.5, 0.8, 1, 1.35],
  runs: [0.8, 1, 1, 1, 1, 0.9],
  dot: [0.2, 1.5, 0.7, 1.35, 1.25, 1],
  bye: [0, 0.3, 0.4, 0.8, 1.2, 2.2],
  legbye: [0.3, 1.5, 1.4, 1, 0.8, 0.3],
};
const PACE_LINE = [6, 34, 30, 16, 9, 5];
const SPIN_LINE = [4, 28, 30, 22, 11, 5];
const LINE_BY_CLASS: Partial<Record<Cls, number[]>> = {
  wide: [3, 0, 0, 0, 0, 2],
  bowled: [0, 0, 1.3, 1.5, 1, 0],
  lbw: [0, 0, 1, 1.5, 1.2, 0],
  'edge-catch': [0.8, 2.2, 0.9, 0.1, 0.4, 0.8],
  stumped: [0.6, 1.6, 0.6, 0.2, 0.5, 1.2],
  six: [0.5, 0.9, 1.1, 1.2, 1.3, 0.9],
  four: [1.3, 1.2, 0.9, 0.8, 1.1, 1.4],
  legbye: [0, 0, 0.3, 1, 2, 2.5],
  bye: [1.5, 0.6, 0, 0, 0.3, 2.5],
  dot: [0.9, 1.3, 1.1, 0.8, 0.6, 0.3],
};
/** Where the ball passes the stumps for each line, in metres from middle stump (+ = off side). */
const LINE_X: Array<[number, number]> = [[0.45, 0.8], [0.17, 0.45], [0.05, 0.15], [-0.04, 0.05], [-0.14, -0.04], [-0.38, -0.16]];
/** Bounce point (metres from the striker's stumps) and height at the stumps for each length. */
const PACE_GEOMETRY: Array<[number, number, number, number]> = [
  [0, 0, 0.35, 0.95], [0.6, 2.2, 0.02, 0.18], [2.5, 5, 0.2, 0.5], [5.5, 7.5, 0.5, 0.85], [7.5, 9, 0.8, 1.15], [9, 12, 1.15, 1.9],
];
const SPIN_GEOMETRY: Array<[number, number, number, number]> = [
  [0, 0, 0.3, 0.9], [0.8, 1.8, 0.05, 0.2], [2, 3.6, 0.2, 0.45], [3.6, 5.2, 0.4, 0.7], [5.2, 6.5, 0.6, 0.9], [6.5, 8.5, 0.8, 1.2],
];

const between = (r: RngHolder, lo: number, hi: number) => lo + draw(r) * (hi - lo);
const SCALE = [1, 10, 100, 1000];
const round = (x: number, digits = 2) => Math.round(x * SCALE[digits]) / SCALE[digits];
function weighted(r: RngHolder, weights: number[]): number {
  let total = 0;
  for (const w of weights) total += w;
  let u = draw(r) * total;
  for (let i = 0; i < weights.length; i++) {
    u -= weights[i];
    if (u < 0) return i;
  }
  return weights.length - 1;
}

/** Boundary distance in the direction of `angle`: longest straight, shortest square. */
export function boundaryAt(angle: number, dims: [number, number]): number {
  const c = Math.abs(Math.cos((angle * Math.PI) / 180));
  return dims[1] + (dims[0] - dims[1]) * c;
}

/** Name of the fielding position nearest to a point given by its angle and distance from the striker. */
export function regionName(angle: number, distance: number, rope: number): string {
  const deep = distance > 0.62 * rope;
  const b = Math.abs(angle);
  if (angle >= 0) {
    if (b < 8) return deep ? 'long-off' : 'the bowler';
    if (b < 35) return deep ? 'long-off' : 'mid-off';
    if (b < 62) return deep ? 'deep extra cover' : 'extra cover';
    if (b < 80) return deep ? 'deep cover' : 'cover';
    if (b < 105) return deep ? 'deep point' : 'point';
    if (b < 125) return deep ? 'deep backward point' : 'backward point';
    if (b < 160) return deep ? 'third man' : 'short third';
    return deep ? 'fine third man' : distance < 4 ? 'the keeper' : 'the slips';
  }
  if (b < 8) return deep ? 'long-on' : 'the bowler';
  if (b < 35) return deep ? 'long-on' : 'mid-on';
  if (b < 80) return deep ? 'deep mid-wicket' : 'mid-wicket';
  if (b < 105) return deep ? 'deep square leg' : 'square leg';
  if (b < 135) return deep ? 'deep backward square leg' : 'backward square leg';
  if (b < 165) return deep ? 'fine leg' : 'short fine leg';
  return deep ? 'fine leg' : distance < 4 ? 'the keeper' : 'leg slip';
}

interface Stroke {
  shot: ShotName;
  lo: number;
  hi: number;
  aerial: boolean;
}
const stroke = (shot: ShotName, lo: number, hi: number, aerial = false): Stroke => ({ shot, lo, hi, aerial });

/** Strokes a batter can play to a ball of this length and line; `lofted` asks for the aerial options. */
function strokesFor(length: number, x: number, pace: boolean, lofted: boolean): Stroke[] {
  const off = x > 0.12;
  const leg = x < -0.05;
  const out: Stroke[] = [];
  const full = length <= 2;
  const short = length === 5;
  const back = length === 4;
  if (lofted) {
    if (full || length === 3) {
      out.push(stroke('lofted-drive', -22, 22, true));
      if (off) out.push(stroke('inside-out', 25, 62, true));
      if (!off) out.push(stroke('slog', -65, -25, true));
      if (!pace) out.push(stroke('slog-sweep', -75, -32, true));
      if (length === 1 || (full && pace)) out.push(stroke('scoop', 152, 178, true), stroke('scoop', -178, -150, true));
    }
    if (short || back) {
      out.push(stroke('pull', -95, -50, true));
      if (short) out.push(stroke('hook', -140, -100, true));
      if (off) out.push(stroke('upper-cut', 115, 160, true), stroke('cut', 78, 108, true));
    }
    if (!out.length) out.push(stroke('slog', -65, -25, true));
    return out;
  }
  if (full || length === 3) {
    if (off) out.push(stroke('cover-drive', 35, 65), stroke('off-drive', 12, 32), stroke('square-drive', 68, 88));
    else if (leg) out.push(stroke('flick', -85, -40), stroke('glance', -150, -110), stroke('on-drive', -32, -12));
    else out.push(stroke('straight-drive', -10, 10), stroke('on-drive', -32, -12), stroke('off-drive', 12, 32));
    if (!pace) out.push(stroke('sweep', -115, -70), stroke('reverse-sweep', 95, 140));
    if (length === 3) out.push(stroke('punch', off ? 15 : -45, off ? 60 : -10));
    if (length === 3 && off) out.push(stroke('dab', 115, 148), stroke('late-cut', 115, 150));
  }
  if (back || short) {
    if (off) out.push(stroke('cut', 78, 110), stroke('late-cut', 115, 150), stroke('punch', 20, 62));
    else out.push(stroke('pull', -95, -55), stroke('flick', -85, -45), stroke('glance', -150, -112));
    if (short && !off) out.push(stroke('hook', -138, -100));
  }
  if (!out.length) out.push(stroke('punch', -30, 30));
  return out;
}

function classify(inp: TrackInput): Cls {
  if (inp.kind === 'wide') return 'wide';
  switch (inp.wicket) {
    case 'bowled': return 'bowled';
    case 'lbw': return 'lbw';
    case 'caught': return inp.keeperCatch ? 'edge-catch' : 'outfield-catch';
    case 'caught and bowled': return 'return-catch';
    case 'stumped': return 'stumped';
    case 'hit wicket': return 'hit-wicket';
    default: break;
  }
  if (inp.extraKind === 'bye') return 'bye';
  if (inp.extraKind === 'legbye') return 'legbye';
  if (inp.batRuns === 6) return 'six';
  if (inp.batRuns === 4) return 'four';
  if (inp.batRuns > 0 || inp.wicket === 'run out') return 'runs';
  return 'dot';
}

export function trackBall(inp: TrackInput): BallTracking {
  const r = inp.rng;
  const cls = classify(inp);
  const pace = inp.pace;

  // Length and line, conditional on what happened.
  const baseLength = pace ? PACE_LENGTH[inp.phase] : SPIN_LENGTH;
  const byClass = LENGTH_BY_CLASS[cls];
  const length = weighted(r, baseLength.map((w, i) => w * byClass[i]));
  const baseLine = pace ? PACE_LINE : SPIN_LINE;
  const lineClass = LINE_BY_CLASS[cls];
  const line = weighted(r, lineClass ? baseLine.map((w, i) => w * lineClass[i]) : baseLine);

  const geometry = (pace ? PACE_GEOMETRY : SPIN_GEOMETRY)[length];
  let x = between(r, LINE_X[line][0], LINE_X[line][1]);
  let z = between(r, geometry[2], geometry[3]);
  const pitchY = length === 0 ? 0 : between(r, geometry[0], geometry[1]);
  if (cls === 'wide') {
    // Either far outside off, down the leg side, or a bouncer over head height.
    if (length === 5 && pace && draw(r) < 0.45) {
      z = between(r, 1.95, 2.4);
      x = between(r, -0.2, 0.4);
    } else x = line === 0 ? between(r, 0.95, 1.4) : between(r, -0.95, -0.45);
  }
  if (cls === 'bowled' || cls === 'lbw') {
    x = Math.max(-0.1, Math.min(0.1, x));
    z = Math.min(z, between(r, 0.12, 0.66));
  }
  if (cls === 'hit-wicket') z = Math.max(z, 0.9);
  if (inp.kind === 'noball' && length === 0) z = between(r, 1.05, 1.5);
  const hittingStumps = Math.abs(x) <= STUMP_HALF_WIDTH + BALL_RADIUS && z <= STUMP_HEIGHT + BALL_RADIUS;

  // Delivery type, pace and movement.
  let delivery: DeliveryType;
  let speed: number;
  let swing = 0;
  let deviation = 0;
  if (pace) {
    const stock = 126 + (inp.bowlRating - 60) * 0.36 + 3.5 * drawNormal(r);
    if (length === 1) {
      delivery = 'yorker';
      speed = stock + 3;
    } else if (length === 5 && z > 1.4) {
      delivery = 'bouncer';
      speed = stock + 2;
    } else {
      const early = inp.phase === PP;
      const late = inp.phase === DEATH;
      const types: DeliveryType[] = ['seam-up', 'outswinger', 'inswinger', 'off-cutter', 'leg-cutter', 'slower-ball', 'knuckle-ball'];
      delivery = types[weighted(r, [35, early ? 30 : 13, early ? 22 : 10, 10, 6, late ? 28 : 13, late ? 8 : 4])];
      speed = stock - (delivery === 'slower-ball' || delivery === 'knuckle-ball' ? 22 + 4 * draw(r) : delivery.endsWith('cutter') ? 10 : 0);
    }
    if (delivery === 'outswinger') swing = between(r, 0.25, 0.7);
    else if (delivery === 'inswinger') swing = -between(r, 0.25, 0.7);
    else swing = between(r, -0.12, 0.12);
    if (delivery === 'off-cutter') deviation = -between(r, 1, 2.6);
    else if (delivery === 'leg-cutter') deviation = between(r, 1, 2.6);
    else deviation = between(r, -0.7, 0.7);
    speed = Math.max(98, Math.min(156, speed));
  } else {
    const types: DeliveryType[] = ['stock-ball', 'big-turner', 'straighter-one', 'quicker-one', 'flighted', 'variation'];
    delivery = types[weighted(r, [48, 12, 14, 10, 12, 4])];
    speed = 86 + (inp.bowlRating - 75) * 0.08 + 4 * drawNormal(r) + (delivery === 'quicker-one' ? 12 : delivery === 'flighted' ? -7 : 0);
    speed = Math.max(72, Math.min(112, speed));
    swing = between(r, -0.15, 0.15);
    if (delivery === 'big-turner') deviation = inp.turn * between(r, 5, 9);
    else if (delivery === 'straighter-one' || delivery === 'quicker-one') deviation = between(r, -0.6, 0.6);
    else if (delivery === 'variation') deviation = -inp.turn * between(r, 2, 5);
    else deviation = inp.turn * between(r, 2, 5);
  }
  if (length === 0) deviation = 0;

  // Release point: over the wicket most of the time. A front-foot no-ball is released from beyond the crease.
  const around = draw(r) < 0.15;
  const release = {
    x: round(around ? -between(r, 0.7, 1) : between(r, 0.3, 0.6)),
    y: round(inp.kind === 'noball' && length !== 0 ? between(r, 18.2, 18.5) : between(r, 18.65, 19)),
    z: round(pace ? between(r, 1.95, 2.35) : between(r, 1.85, 2.2)),
  };
  // The bounce point lies on the line from release to the stumps, pulled back by what the ball did off the pitch.
  const drift = Math.tan((deviation * Math.PI) / 180) * pitchY;
  const pitch = length === 0 ? null : { x: round(x - drift), y: round(pitchY) };

  // The stroke and where the ball went.
  let shot: ShotName = 'defence';
  let contact: Contact = 'middled';
  let angle = 0;
  let distance = 0;
  let aerial = false;
  const play = (lofted: boolean) => {
    const options = strokesFor(length, x, pace, lofted);
    const chosen = options[Math.floor(draw(r) * options.length)];
    shot = chosen.shot;
    angle = between(r, chosen.lo, chosen.hi);
    aerial = chosen.aerial;
  };
  const rope = () => boundaryAt(angle, inp.boundary);

  switch (cls) {
    case 'wide':
      shot = 'leave';
      contact = 'left';
      if (inp.extraRuns >= 5) {
        angle = x > 0 ? 172 : -172;
        distance = rope();
      }
      break;
    case 'bowled':
      shot = 'missed';
      contact = draw(r) < 0.3 ? 'edged' : 'missed';
      break;
    case 'lbw':
      shot = 'missed';
      contact = 'padded';
      break;
    case 'stumped':
      shot = 'missed';
      contact = 'missed';
      break;
    case 'hit-wicket':
      shot = 'pull';
      contact = 'mistimed';
      angle = between(r, -95, -50);
      distance = between(r, 5, 20);
      break;
    case 'edge-catch':
      shot = 'edge';
      contact = 'edged';
      angle = x >= 0 ? between(r, 166, 180) : -between(r, 166, 180);
      distance = pace ? between(r, 13, 20) : between(r, 1.5, 3);
      aerial = true;
      break;
    case 'return-catch':
      shot = 'straight-drive';
      contact = 'mistimed';
      angle = between(r, -7, 7);
      distance = between(r, 15, 18.5);
      aerial = true;
      break;
    case 'outfield-catch': {
      play(draw(r) < 0.75);
      contact = 'mistimed';
      aerial = true;
      distance = draw(r) < 0.62 ? rope() - between(r, 1, 9) : between(r, 16, 32);
      break;
    }
    case 'six':
      play(true);
      contact = 'middled';
      aerial = true;
      distance = rope() + 3 + 34 * draw(r) ** 2.2;
      break;
    case 'four':
      if (draw(r) < 0.1) {
        shot = 'edge';
        contact = 'edged';
        angle = draw(r) < 0.7 ? between(r, 130, 170) : -between(r, 130, 165);
      } else {
        play(draw(r) < 0.22);
        contact = 'timed';
      }
      distance = rope();
      break;
    case 'runs': {
      play(inp.aggression > 0.5 && draw(r) < 0.25);
      contact = draw(r) < 0.25 ? 'mistimed' : 'timed';
      const edge = rope();
      if (inp.batRuns >= 3) distance = edge - between(r, 2, 9);
      else if (inp.batRuns === 2) distance = between(r, 42, edge - 5);
      else distance = draw(r) < 0.55 ? between(r, 12, 30) : between(r, 48, edge - 6);
      break;
    }
    case 'legbye':
      shot = 'missed';
      contact = 'padded';
      angle = draw(r) < 0.7 ? -between(r, 100, 165) : -between(r, 30, 80);
      distance = inp.extraRuns >= 4 ? rope() : between(r, 14, 36);
      break;
    case 'bye':
      shot = 'missed';
      contact = 'missed';
      angle = x > 0 ? between(r, 168, 180) : -between(r, 165, 180);
      distance = inp.extraRuns >= 4 ? rope() : between(r, 18, 34);
      break;
    default: {
      // A dot ball: left alone, beaten, blocked, or hit straight to a fielder.
      const u = draw(r);
      const outside = x > 0.3;
      if (outside && u < 0.3) {
        shot = 'leave';
        contact = 'left';
      } else if (u < 0.52) {
        shot = 'missed';
        contact = 'missed';
      } else if (u < 0.8) {
        shot = 'defence';
        contact = 'middled';
        angle = between(r, -50, 50);
        distance = between(r, 2, 12);
      } else {
        play(false);
        contact = 'timed';
        distance = between(r, 14, 30);
      }
    }
  }

  const here = boundaryAt(angle, inp.boundary);
  return {
    bowling: pace ? 'pace' : 'spin',
    delivery,
    speedKph: round(speed, 1),
    length: LENGTHS[length],
    line: LINES[line],
    release,
    pitch,
    swing: round(swing),
    deviation: round(deviation, 1),
    stumps: { x: round(x, 3), z: round(z, 3) },
    hittingStumps,
    shot,
    contact,
    angle: round(angle, 1),
    distance: round(distance, 1),
    aerial,
    region: distance > 0 ? regionName(angle, distance, here) : '',
  };
}
