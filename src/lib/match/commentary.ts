import { draw, type RngHolder } from './rng';
import type { BallTracking, DismissalKind, EventTag, ExtraKind } from './types';

/**
 * Broadcast-style commentary. One line per ball, built from the result, the
 * tracking data (length, line, stroke, where it went) and the match situation
 * (milestones, hat-trick ball, maiden, the equation in a chase). Lines come
 * from pools of templates; a short memory of what was just said keeps the feed
 * from repeating itself.
 */

export interface CommentaryInput {
  rng: RngHolder;
  /** Recently used template ids; updated in place. */
  recent: number[];
  bowler: string;
  striker: string;
  kind: 'legal' | 'wide' | 'noball';
  batRuns: number;
  extraKind: ExtraKind | null;
  extraRuns: number;
  freeHit: boolean;
  nextIsFreeHit: boolean;
  wicket: null | {
    kind: DismissalKind;
    out: string;
    fielder: string | null;
    runs: number;
    balls: number;
  };
  track: BallTracking;
  tags: EventTag[];
  /** Striker's figures after the ball. */
  batter: { runs: number; balls: number; fours: number; sixes: number };
  battingTeam: string;
  bowlingTeam: string;
  score: { runs: number; wickets: number; overs: string };
  partnership: { runs: number; balls: number };
  chase: { need: number; ballsLeft: number } | null;
  /** Present on the last ball of an over. */
  over: null | { number: number; runs: number; wickets: number; bowlerFigures: string };
  /** Present on the last ball of an innings / the match. */
  inningsEnd: null | { target: number | null };
  result: string | null;
}

type Ctx = CommentaryInput & { len: string; lin: string; shot: string; region: string; dist: number; speed: string; ball: string };
type Line = (c: Ctx) => string;

const MEMORY = 14;

const LENGTH_TEXT: Record<string, string> = {
  'full-toss': 'full toss', yorker: 'yorker', full: 'full', good: 'good length', 'back-of-length': 'back of a length', short: 'short',
};
const LINE_TEXT: Record<string, string> = {
  'wide-outside-off': 'wide outside off', 'outside-off': 'outside off', 'off-stump': 'on off stump', middle: 'on middle',
  'leg-stump': 'on leg stump', 'down-leg': 'down the leg side',
};
const DELIVERY_TEXT: Record<string, string> = {
  'seam-up': 'seam-up delivery', outswinger: 'outswinger', inswinger: 'inswinger', 'off-cutter': 'off-cutter', 'leg-cutter': 'leg-cutter',
  'slower-ball': 'slower ball', 'knuckle-ball': 'knuckle ball', yorker: 'yorker', bouncer: 'bouncer', 'stock-ball': 'stock ball',
  'big-turner': 'big-turning delivery', 'straighter-one': 'one that goes straight on', 'quicker-one': 'quicker one', flighted: 'flighted delivery',
  variation: 'variation',
};
const SHOT_TEXT: Record<string, string> = {
  'cover-drive': 'cover drive', 'off-drive': 'off drive', 'straight-drive': 'straight drive', 'on-drive': 'on drive', 'square-drive': 'square drive',
  punch: 'back-foot punch', cut: 'cut', 'late-cut': 'late cut', 'upper-cut': 'upper cut', pull: 'pull', hook: 'hook', flick: 'flick',
  glance: 'leg glance', sweep: 'sweep', 'slog-sweep': 'slog sweep', 'reverse-sweep': 'reverse sweep', 'lofted-drive': 'lofted drive',
  slog: 'slog', 'inside-out': 'inside-out drive', scoop: 'scoop', dab: 'dab', edge: 'edge', defence: 'defensive push', leave: 'leave', missed: 'swing',
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- pools (id * 100 + index identifies a line)

const LEFT: Line[] = [
  () => 'left alone outside off.',
  (c) => `${c.len} and ${c.lin}, shoulders arms.`,
  () => 'angled across him, no shot offered.',
  (c) => `well outside off and ${c.striker} lets it go through to the keeper.`,
  () => 'good judgement, watches it sail past off stump.',
];
const BEATEN: Line[] = [
  (c) => `beaten! The ${c.ball} whistles past the outside edge.`,
  (c) => `plays and misses. ${c.speed} and it zips through to the keeper.`,
  (c) => `swing and a miss! ${c.striker} was looking to go big there.`,
  () => 'that one skids on and beats the bat.',
  () => 'oh, that is a beauty. Squared him up completely.',
  (c) => `${c.len}, ${c.lin}, and it beats everything. So close to the edge.`,
  () => 'done him for pace and bounce, through to the keeper.',
  () => 'goes fishing outside off, nothing on it.',
];
const BLOCKED: Line[] = [
  () => 'solid defence, back to the bowler.',
  (c) => `${c.len} ${c.lin}, pushed back down the pitch.`,
  () => 'gets right behind the line and blocks.',
  () => 'dead bat. Nothing doing.',
  (c) => `respects the ${c.ball}, no run.`,
  () => 'jams the bat down in time, no run.',
  () => 'defended with soft hands, they think about a single and decide against it.',
];
const FIELDED: Line[] = [
  (c) => `${c.shot}, but straight to ${c.region}.`,
  (c) => `hit hard, finds ${c.region}. Dot ball.`,
  (c) => `well struck, even better stop at ${c.region}!`,
  (c) => `cannot beat the man at ${c.region}.`,
  (c) => `${c.len}, ${c.striker} goes for the ${c.shot} and picks out ${c.region}.`,
  (c) => `timed nicely but there is protection at ${c.region}.`,
];
const SINGLE: Line[] = [
  (c) => `${c.shot} to ${c.region} for a single.`,
  (c) => `works it to ${c.region}, they jog through.`,
  (c) => `pushed into the gap at ${c.region}, one.`,
  (c) => `${c.len}, eased to ${c.region} and they take the single.`,
  () => 'drops it with soft hands and scampers through.',
  (c) => `down to ${c.region}, strike rotated.`,
  (c) => `${c.lin}, tucked away to ${c.region} for one.`,
  (c) => `just a single, ${c.region} cleans up.`,
  (c) => `milks the ${c.ball} to ${c.region}. One more.`,
  () => 'quick call, quick single. Good running.',
];
const TWO: Line[] = [
  (c) => `placed into the gap at ${c.region}, they come back for two.`,
  (c) => `good running! Two to ${c.region}.`,
  (c) => `${c.shot} wide of ${c.region}, hustled back for the second.`,
  () => 'pushed hard for two and makes it comfortably.',
  (c) => `${c.len}, ${c.shot} into the outfield, two more.`,
  () => 'they turn for the second straight away. Superb running between the wickets.',
];
const THREE: Line[] = [
  (c) => `${c.shot}, hauled in just inside the rope at ${c.region}. Three taken.`,
  () => 'great chase in the deep saves a run. They get three.',
  (c) => `into the big gap at ${c.region} and they run three.`,
];
const FOUR: Line[] = [
  (c) => `FOUR! Finds the gap at ${c.region} and it races away to the fence.`,
  (c) => `FOUR! Shot! The ${c.shot}, timed to perfection through ${c.region}.`,
  (c) => `FOUR! ${cap(c.len)}, ${c.lin}, and ${c.striker} puts it away. No chance for ${c.region}.`,
  (c) => `FOUR! Cracking ${c.shot}. The fielder at ${c.region} did not move.`,
  (c) => `FOUR! ${c.speed}, and he has used the pace beautifully.`,
  (c) => `FOUR! One bounce and over the rope at ${c.region}.`,
  (c) => `FOUR! That is all class from ${c.striker}, the ${c.shot} bisects the field.`,
  () => 'FOUR! Poor ball, and it has been punished.',
  (c) => `FOUR! Pierces the infield and there is nobody out at ${c.region}.`,
  (c) => `FOUR! ${c.striker} picks the ${c.ball} early and threads it through ${c.region}.`,
];
const FOUR_EDGE: Line[] = [
  () => 'FOUR! Thick edge, flies past the keeper. Streaky, but they all count.',
  () => 'FOUR! Off the edge and away. The bowler cannot believe it.',
  () => 'FOUR! No control whatsoever, but it runs away fine.',
];
const SIX: Line[] = [
  (c) => `SIX! That is huge! ${c.striker} launches it over ${c.region}, ${c.dist} metres.`,
  (c) => `SIX! Picked the length early and deposited it into the stands at ${c.region}.`,
  (c) => `SIX! Clean as a whistle. ${c.dist} metres, over ${c.region}.`,
  (c) => `SIX! Stand and deliver! That has gone miles over ${c.region}.`,
  (c) => `SIX! ${cap(c.len)}, right in the slot, and it disappears over ${c.region}.`,
  (c) => `SIX! The ${c.shot}, and it clears the rope at ${c.region} with ease.`,
  () => 'SIX! Out of the screws. The crowd is on its feet!',
  (c) => `SIX! ${c.speed} on the gun and it goes even faster off the bat. ${c.dist} metres!`,
  (c) => `SIX! Monster hit from ${c.striker}. Somebody fetch that from ${c.region}.`,
  (c) => `SIX! He waited for the ${c.ball} and muscled it over ${c.region}.`,
];
const BOWLED: Line[] = [
  (c) => `BOWLED HIM! The ${c.ball} goes through the gate and the stumps are a mess.`,
  (c) => `OUT! Bowled! ${c.striker} misses, ${c.bowler} hits.`,
  (c) => `TIMBER! The ${c.len === 'yorker' ? 'yorker' : c.ball} does the trick, off stump out of the ground.`,
  () => 'OUT! Chopped on! An inside edge crashes into the stumps.',
  (c) => `OUT! Knocked him over! ${c.speed}, far too good.`,
];
const LBW: Line[] = [
  () => 'OUT! LBW! Struck in front, and the finger goes up straight away.',
  () => 'OUT! Trapped plumb in front. That was hitting middle.',
  (c) => `OUT! Pinned on the pads by the ${c.ball}. The umpire has no doubt.`,
  (c) => `OUT! Leg before! ${c.striker} misses the ${c.len === 'yorker' ? 'yorker' : 'line'} and has to go.`,
];
const EDGE_CATCH: Line[] = [
  (c) => `OUT! Edged and taken! ${c.wicket?.fielder} makes no mistake behind the stumps.`,
  (c) => `OUT! Feathered through to the keeper. ${c.bowler} strikes!`,
  (c) => `OUT! ${cap(c.len)} ${c.lin}, a thin edge, and ${c.wicket?.fielder} does the rest.`,
  () => 'OUT! He had to play at that, found the edge, gone!',
];
const CATCH: Line[] = [
  (c) => `OUT! Caught! ${c.striker} holes out to ${c.wicket?.fielder} at ${c.region}.`,
  (c) => `OUT! In the air... and taken by ${c.wicket?.fielder} at ${c.region}!`,
  (c) => `OUT! Mistimed, straight down the throat of ${c.wicket?.fielder} at ${c.region}.`,
  (c) => `OUT! Goes for the big one, does not get all of it, and ${c.wicket?.fielder} judges it well at ${c.region}.`,
  (c) => `OUT! What a catch! ${c.wicket?.fielder} dives at ${c.region} and holds on.`,
  (c) => `OUT! The ${c.shot} goes straight up and ${c.wicket?.fielder} settles under it.`,
  (c) => `OUT! Picks out ${c.wicket?.fielder} at ${c.region}. That is a big wicket.`,
];
const RETURN_CATCH: Line[] = [
  (c) => `OUT! Caught and bowled! ${c.bowler} holds on to a sharp return chance.`,
  (c) => `OUT! Straight back at him and ${c.bowler} clings on in his follow-through.`,
];
const STUMPED: Line[] = [
  (c) => `OUT! Stumped! ${c.striker} dances down, misses, and ${c.wicket?.fielder} whips off the bails.`,
  (c) => `OUT! Beaten in the flight, lightning work from ${c.wicket?.fielder}. Stumped!`,
];
const RUN_OUT: Line[] = [
  (c) => `OUT! Run out! A mix-up, and the throw from ${c.wicket?.fielder} finds ${c.wicket?.out} short of his ground.`,
  (c) => `OUT! Direct hit from ${c.wicket?.fielder}! ${c.wicket?.out} is gone.`,
  (c) => `OUT! Run out! There was never a run there. ${c.wicket?.out} has to walk.`,
  (c) => `OUT! Brilliant work by ${c.wicket?.fielder}, ${c.wicket?.out} is well short.`,
];
const HIT_WICKET: Line[] = [
  () => 'OUT! Hit wicket! He has gone so deep in the crease that he has trodden on his own stumps.',
];
const WIDE: Line[] = [
  () => 'wide. Sprayed down the leg side.',
  () => 'wide, too far outside off.',
  () => 'wide called. He has lost his line there.',
  () => 'that is a wide, the umpire stretches his arms.',
];
const WIDE_HIGH: Line[] = [() => 'wide. The bouncer sails over his head and is called for height.'];
const NO_BALL: Line[] = [
  () => 'no-ball! He has overstepped.',
  () => 'no-ball, the front foot is over the line.',
  () => 'no-ball called. That is going to cost him.',
];
const BYES: Line[] = [
  (c) => `beats the bat and the keeper. ${cap(plural(c.extraRuns, 'bye'))}.`,
  (c) => `through everyone! ${cap(plural(c.extraRuns, 'bye'))}.`,
];
const LEG_BYES: Line[] = [
  (c) => `off the pads, ${plural(c.extraRuns, 'leg-bye')} to ${c.region}.`,
  (c) => `misses the flick, it rolls off the thigh pad for ${plural(c.extraRuns, 'leg-bye')}.`,
  (c) => `strikes him on the pad, going down leg. ${cap(plural(c.extraRuns, 'leg-bye'))}.`,
];
const FIFTY: Line[] = [
  (c) => `FIFTY for ${c.striker}! It has come off ${c.batter.balls} balls with ${plural(c.batter.fours, 'four')} and ${plural(c.batter.sixes, 'six').replace('sixs', 'sixes')}.`,
  (c) => `That brings up a fine half-century for ${c.striker}, off ${c.batter.balls} balls.`,
  (c) => `Fifty up for ${c.striker}. Raises the bat to the dressing room.`,
];
const HUNDRED: Line[] = [
  (c) => `HUNDRED! ${c.striker} raises the bat. A magnificent century off ${c.batter.balls} balls!`,
  (c) => `A HUNDRED for ${c.striker}! ${c.batter.balls} balls, ${plural(c.batter.fours, 'four')}, ${plural(c.batter.sixes, 'six').replace('sixs', 'sixes')}. Take a bow.`,
];

const POOLS: Line[][] = [
  LEFT, BEATEN, BLOCKED, FIELDED, SINGLE, TWO, THREE, FOUR, FOUR_EDGE, SIX, BOWLED, LBW, EDGE_CATCH, CATCH, RETURN_CATCH, STUMPED, RUN_OUT,
  HIT_WICKET, WIDE, WIDE_HIGH, NO_BALL, BYES, LEG_BYES, FIFTY, HUNDRED,
];

function say(pool: Line[], c: Ctx): string {
  const id = POOLS.indexOf(pool) * 100;
  let index = Math.floor(draw(c.rng) * pool.length);
  for (let tries = 0; tries < pool.length && c.recent.includes(id + index); tries++) index = (index + 1) % pool.length;
  c.recent.push(id + index);
  while (c.recent.length > MEMORY) c.recent.shift();
  return pool[index](c);
}

function wicketLine(c: Ctx): string {
  const w = c.wicket;
  if (!w) return '';
  let text: string;
  switch (w.kind) {
    case 'bowled': text = say(BOWLED, c); break;
    case 'lbw': text = say(LBW, c); break;
    case 'caught': text = say(c.track.shot === 'edge' ? EDGE_CATCH : CATCH, c); break;
    case 'caught and bowled': text = say(RETURN_CATCH, c); break;
    case 'stumped': text = say(STUMPED, c); break;
    case 'run out': text = say(RUN_OUT, c); break;
    default: text = say(HIT_WICKET, c);
  }
  const figures = `${w.out} ${w.runs} (${w.balls})`;
  if (c.tags.includes('GOLDEN_DUCK')) return `${text} First ball! ${figures}.`;
  if (c.tags.includes('DUCK')) return `${text} Gone for a duck. ${figures}.`;
  return `${text} ${figures}.`;
}

function ballLine(c: Ctx): string {
  if (c.kind === 'wide') {
    if (c.wicket) return `wide, and ${wicketLine(c)}`;
    if (c.extraRuns >= 5) return 'five wides! It beats everyone and runs away to the boundary.';
    const base = say(c.track.stumps.z > 1.9 ? WIDE_HIGH : WIDE, c);
    return c.extraRuns > 1 ? `${base} They run ${c.extraRuns - 1} as well.` : base;
  }
  if (c.kind === 'noball') {
    const head = say(NO_BALL, c);
    if (c.batRuns === 6) return `${head} And it has gone for SIX over ${c.region}! Free hit to come.`;
    if (c.batRuns === 4) return `${head} And it is FOUR through ${c.region}! Free hit to come.`;
    if (c.batRuns > 0) return `${head} ${cap(plural(c.batRuns, 'run'))} off the bat too. Free hit to come.`;
    return `${head} Free hit coming up.`;
  }
  if (c.wicket) return wicketLine(c);
  if (c.extraKind === 'bye') return say(BYES, c);
  if (c.extraKind === 'legbye') return say(LEG_BYES, c);
  switch (c.batRuns) {
    case 6: return say(SIX, c);
    case 4: return say(c.track.contact === 'edged' ? FOUR_EDGE : FOUR, c);
    case 3: return say(THREE, c);
    case 2: return say(TWO, c);
    case 1: return say(SINGLE, c);
    default: break;
  }
  if (c.track.contact === 'left') return say(LEFT, c);
  if (c.track.contact === 'missed') return say(BEATEN, c);
  if (c.track.distance > 13) return say(FIELDED, c);
  return say(BLOCKED, c);
}

/** One line of commentary for a ball, followed by whatever the moment calls for. */
export function commentate(input: CommentaryInput): string {
  const t = input.track;
  const c: Ctx = {
    ...input,
    len: LENGTH_TEXT[t.length] ?? t.length,
    lin: LINE_TEXT[t.line] ?? t.line,
    shot: SHOT_TEXT[t.shot] ?? t.shot,
    region: t.region || 'the infield',
    dist: Math.round(t.distance),
    speed: `${t.speedKph.toFixed(1)} km/h`,
    ball: DELIVERY_TEXT[t.delivery] ?? t.delivery,
  };
  const has = (tag: EventTag) => c.tags.includes(tag);
  const parts: string[] = [];
  const prefix = c.freeHit ? 'Free hit. ' : '';
  parts.push(`${prefix}${c.bowler} to ${c.striker}, ${ballLine(c)}`);

  if (has('HAT_TRICK')) parts.push(`HAT-TRICK! ${c.bowler} has three in three balls!`);
  else if (has('ON_A_HAT_TRICK')) parts.push(`Two in two. ${c.bowler} is on a hat-trick!`);
  if (has('HUNDRED')) parts.push(say(HUNDRED, c));
  else if (has('FIFTY')) parts.push(say(FIFTY, c));
  if (has('PARTNERSHIP_100')) parts.push(`The hundred partnership comes up off ${c.partnership.balls} balls.`);
  else if (has('PARTNERSHIP_50')) parts.push(`Fifty partnership, off ${c.partnership.balls} balls.`);
  for (const [tag, mark] of [['TEAM_250', 250], ['TEAM_200', 200], ['TEAM_150', 150], ['TEAM_HUNDRED', 100], ['TEAM_FIFTY', 50]] as Array<[EventTag, number]>) {
    if (has(tag)) {
      parts.push(`${c.battingTeam} bring up the ${mark} in ${c.score.overs} overs.`);
      break;
    }
  }

  if (c.result) {
    parts.push(`${c.result}!`);
    return parts.join(' ');
  }
  if (c.inningsEnd) {
    const total = `${c.battingTeam} finish on ${c.score.runs}/${c.score.wickets} from ${c.score.overs} overs.`;
    parts.push(c.inningsEnd.target !== null ? `${total} ${c.bowlingTeam} need ${c.inningsEnd.target} to win.` : total);
    return parts.join(' ');
  }
  if (c.over) {
    if (has('MAIDEN')) parts.push(c.over.wickets > 0 ? 'A wicket maiden!' : 'A maiden over.');
    let summary = `End of over ${c.over.number}: ${c.battingTeam} ${c.score.runs}/${c.score.wickets}, ${c.over.runs} off it (${c.bowler} ${c.over.bowlerFigures}).`;
    if (has('POWERPLAY_END')) summary += ' That is the powerplay done.';
    parts.push(summary);
    if (c.chase) {
      const rate = c.chase.ballsLeft > 0 ? ((c.chase.need * 6) / c.chase.ballsLeft).toFixed(2) : '0';
      parts.push(c.chase.ballsLeft === 6
        ? `${plural(c.chase.need, 'run')} needed off the last over!`
        : `${c.battingTeam} need ${c.chase.need} from ${c.chase.ballsLeft} balls, required rate ${rate}.`);
    }
  } else if (c.chase && c.chase.ballsLeft <= 5 && c.chase.ballsLeft > 0) {
    parts.push(`${c.chase.need} needed off ${plural(c.chase.ballsLeft, 'ball')}.`);
  }
  return parts.join(' ');
}

const PARTICLES = new Set(['de', 'du', 'van', 'der', 'ul', 'ur', 'al', 'el', 'da', 'di']);
/** "Faf du Plessis" -> "du Plessis", "Virat Kohli" -> "Kohli", "MS Dhoni" -> "Dhoni". */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return name;
  const last = words[words.length - 1];
  const before = words[words.length - 2];
  return PARTICLES.has(before.toLowerCase()) ? `${before} ${last}` : last;
}
