import type { TrackedBall, WagonShot } from './types';

/**
 * Where the ball is at every moment of a delivery. Pure geometry and timing, no three.js.
 *
 * World axes, in metres, origin at the middle of the pitch:
 *   +x  right of the broadcast picture (leg side of a right-hander)
 *   +y  up
 *   +z  towards the bowler's end, where the broadcast camera stands
 * The striker's stumps are at z = -10.06, the bowler's at z = +10.06.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Sample extends Vec3 {
  /** Seconds of delivery time, from 0 at the start of the lead-in. */
  t: number;
}

export const PITCH_LENGTH = 20.12;
export const HALF_PITCH = PITCH_LENGTH / 2;
export const PITCH_WIDTH = 3.05;
export const POPPING_CREASE = 1.22;
export const RETURN_CREASE = 1.32;
export const STUMP_HEIGHT = 0.711;
export const WICKET_WIDTH = 0.2286;
export const BALL_RADIUS = 0.0364;
export const ROPE_RADIUS = 68;
export const BOARD_RADIUS = 71.5;
export const STAND_RADIUS = 75;
export const RELEASE_HEIGHT = 2.1;

export const STRIKER_Z = -HALF_PITCH;
export const BOWLER_Z = HALF_PITCH;
/** Shots and the wagon wheel are measured from the middle of the striker's popping crease. */
export const ORIGIN_Z = STRIKER_Z + POPPING_CREASE;

const G = 9.81;
/** A right-arm bowler over the wicket lets go a little to the left of the stumps as the camera sees it. */
const RELEASE_X = -0.45;
/** The speed gun reads the ball out of the hand; through the air it averages a little less. */
const AIR_SPEED = 0.97;
const LEAD = 0.45;
const HOLD = 0.85;
const BOWL_DT = 1 / 300;
const AFTER_DT = 1 / 90;
/** After the bat the predicted path to the stumps is drawn quicker than the ball flew. */
const PROJECTION_RATE = 0.6;

export type DeliveryKind = 'bowled' | 'hit' | 'blocked' | 'through';

export interface ShotPlan {
  from: Vec3;
  to: Vec3;
  angleDeg: number;
  /** Metres along the ground from bat to finish. */
  travel: number;
  aerial: boolean;
  reachesRope: boolean;
  clearsRope: boolean;
  caught: boolean;
  /** Highest point of the ball after the bat. */
  apex: number;
}

export interface DeliveryPlan {
  id: string;
  kind: DeliveryKind;
  ball: TrackedBall;
  release: Vec3;
  /** Where the ball bounces; null for a full toss. */
  pitch: Vec3 | null;
  /** Where the ball, or its predicted path, crosses the line of the striker's stumps. */
  atStumps: Vec3;
  tRelease: number;
  tPitch: number | null;
  /** When bat or pad meets the ball. */
  tContact: number | null;
  tStumps: number;
  /** When the wicket is broken. */
  breakAt: number | null;
  /** When a director would leave the tight shot to follow the ball. */
  cutAt: number | null;
  /** When the ball goes out of sight: into the gloves or the crowd. */
  fadeAt: number | null;
  tAfterEnd: number;
  /** When the delivery is over. */
  tEnd: number;
  /** Real path from the hand to the bat, or to the stumps when nothing is in the way. */
  bowl: Sample[];
  /** Predicted rest of the path to the stumps after bat or pad. */
  projection: Sample[];
  /** Everything after that: the shot, the carry to the keeper, the dribble off the stumps. */
  after: Sample[];
  shot: ShotPlan | null;
  end: Vec3;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** World x of this striker's off side. */
export function offSideSign(rightHanded: boolean): 1 | -1 {
  return rightHanded ? -1 : 1;
}

/** Unit vector on the ground for an angle of the wagon-wheel picture. */
export function shotDirection(angleDeg: number): { x: number; z: number } {
  const a = (angleDeg * Math.PI) / 180;
  return { x: Math.sin(a), z: Math.cos(a) };
}

/** A point on the field given as angle and distance from the striker. */
export function fieldPoint(angleDeg: number, distance: number): { x: number; z: number } {
  const d = shotDirection(angleDeg);
  return { x: d.x * distance, z: ORIGIN_Z + d.z * distance };
}

/** How far the rope is from the striker in a given direction. */
export function ropeDistance(angleDeg: number, radius = ROPE_RADIUS): number {
  const along = ORIGIN_Z * shotDirection(angleDeg).z;
  return -along + Math.sqrt(along * along - (ORIGIN_Z * ORIGIN_Z - radius * radius));
}

/** Height of the ground a ball lands on: flat to the foot of the stands, then the rake of the seats. */
export function groundHeightAt(radius: number): number {
  return radius <= STAND_RADIUS ? 0 : Math.min(30, 1.6 + (radius - STAND_RADIUS) * 0.5);
}

function hash01(text: string, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 100000) / 100000;
}

interface Bowling {
  release: Vec3;
  pitch: Vec3 | null;
  stumps: Vec3;
  tauPitch: number | null;
  tauStumps: number;
  at: (tau: number) => Vec3;
  velocityAt: (tau: number) => Vec3;
  tauAtZ: (z: number) => number;
}

/** The path the bowler gave the ball, as if nothing stood between hand and stumps. */
function bowling(ball: TrackedBall): Bowling {
  const side = offSideSign(ball.rightHanded);
  const pace = ball.bowlerType === 'PACE';
  const speed = (clamp(ball.speedKph, 55, 165) / 3.6) * AIR_SPEED;
  const release: Vec3 = { x: RELEASE_X, y: pace ? RELEASE_HEIGHT : RELEASE_HEIGHT - 0.06, z: BOWLER_Z - POPPING_CREASE };

  let sx = side * ball.atStumps.line;
  let sy = Math.max(BALL_RADIUS, ball.atStumps.height);
  if (ball.hitsStumps) {
    sx = clamp(sx, -WICKET_WIDTH / 2 + 0.012, WICKET_WIDTH / 2 - 0.012);
    sy = Math.min(sy, STUMP_HEIGHT - 0.03);
  }
  const stumps: Vec3 = { x: sx, y: sy, z: STRIKER_Z };

  if (ball.length == null) {
    const total = Math.hypot(stumps.x - release.x, stumps.z - release.z) / speed;
    const vy = (stumps.y - release.y + 0.5 * G * total * total) / total;
    const vx = (stumps.x - release.x) / total;
    const vz = (stumps.z - release.z) / total;
    return {
      release, pitch: null, stumps, tauPitch: null, tauStumps: total,
      at: (tau) => ({ x: release.x + vx * tau, y: release.y + vy * tau - 0.5 * G * tau * tau, z: release.z + vz * tau }),
      velocityAt: (tau) => ({ x: vx, y: vy - G * tau, z: vz }),
      tauAtZ: (z) => clamp((z - release.z) / vz, 0, total),
    };
  }

  const length = clamp(ball.length, 0.15, release.z - STRIKER_Z - 1.5);
  const pitch: Vec3 = { x: side * ball.line, y: BALL_RADIUS, z: STRIKER_Z + length };
  const t1 = Math.hypot(pitch.x - release.x, pitch.z - release.z) / speed;
  const vy0 = (pitch.y - release.y + 0.5 * G * t1 * t1) / t1;
  const vx0 = (pitch.x - release.x) / t1;
  const vz0 = (pitch.z - release.z) / t1;
  // The pitch takes pace off the ball; a spinner's grips more than a seamer's skids.
  const t2 = Math.max(0.004, Math.hypot(stumps.x - pitch.x, stumps.z - pitch.z) / (speed * (pace ? 0.88 : 0.8)));
  const vy1 = (stumps.y - pitch.y + 0.5 * G * t2 * t2) / t2;
  const vx1 = (stumps.x - pitch.x) / t2;
  const vz1 = (stumps.z - pitch.z) / t2;

  return {
    release, pitch, stumps, tauPitch: t1, tauStumps: t1 + t2,
    at: (tau) => {
      if (tau <= t1) return { x: release.x + vx0 * tau, y: release.y + vy0 * tau - 0.5 * G * tau * tau, z: release.z + vz0 * tau };
      const u = tau - t1;
      return { x: pitch.x + vx1 * u, y: pitch.y + vy1 * u - 0.5 * G * u * u, z: pitch.z + vz1 * u };
    },
    velocityAt: (tau) => (tau <= t1 ? { x: vx0, y: vy0 - G * tau, z: vz0 } : { x: vx1, y: vy1 - G * (tau - t1), z: vz1 }),
    tauAtZ: (z) => (z >= pitch.z ? clamp((z - release.z) / vz0, 0, t1) : t1 + clamp((z - pitch.z) / vz1, 0, t2)),
  };
}

function sampleBowling(b: Bowling, from: number, to: number, clock: (tau: number) => number): Sample[] {
  const taus: number[] = [];
  for (let tau = from; tau < to - 1e-9; tau += BOWL_DT) taus.push(tau);
  // The bounce is a corner: make sure a sample sits exactly on it.
  if (b.tauPitch != null && b.tauPitch > from && b.tauPitch < to) taus.push(b.tauPitch);
  taus.push(to);
  taus.sort((p, q) => p - q);
  return taus.map((tau) => {
    const p = b.at(tau);
    return { t: clock(tau), x: p.x, y: Math.max(BALL_RADIUS, p.y), z: p.z };
  });
}

interface Rolling {
  restitution: number;
  /** Deceleration while rolling, m/s2. */
  friction: number;
  maxTime: number;
  stop?: (p: Vec3) => boolean;
}

/** A ball left to gravity, the turf and friction: carries, dribbles and deflections. */
function tumble(start: Vec3, velocity: Vec3, opts: Rolling): Sample[] {
  const p = { ...start };
  const v = { ...velocity };
  const out: Sample[] = [{ t: 0, ...p }];
  for (let tau = AFTER_DT; tau <= opts.maxTime + 1e-9; tau += AFTER_DT) {
    const onGround = p.y <= BALL_RADIUS + 1e-6 && v.y === 0;
    if (onGround) {
      const pace = Math.hypot(v.x, v.z);
      const next = Math.max(0, pace - opts.friction * AFTER_DT);
      const k = pace > 0 ? next / pace : 0;
      v.x *= k;
      v.z *= k;
    } else {
      v.y -= G * AFTER_DT;
    }
    p.x += v.x * AFTER_DT;
    p.y += v.y * AFTER_DT;
    p.z += v.z * AFTER_DT;
    if (p.y <= BALL_RADIUS) {
      p.y = BALL_RADIUS;
      if (v.y < 0) {
        v.y = -v.y * opts.restitution;
        v.x *= 0.82;
        v.z *= 0.82;
        if (v.y < 0.4) v.y = 0;
      }
    }
    out.push({ t: tau, ...p });
    if (opts.stop?.(p)) break;
    if (p.y <= BALL_RADIUS + 1e-6 && v.y === 0 && Math.hypot(v.x, v.z) < 0.05) break;
  }
  return out;
}

/** A ball played along the ground: it drops off the bat, skips a few times and runs on. */
function runAlong(from: Vec3, to: { x: number; z: number }, duration: number, keepsRunning: boolean): Sample[] {
  const total = Math.hypot(to.x - from.x, to.z - from.z);
  const lift = Math.max(0, from.y - BALL_RADIUS);
  const drop = Math.max(0.01, Math.min(total * 0.3, 2 + 2.5 * lift));
  const hops: { from: number; to: number; height: number }[] = [];
  let at = drop;
  let height = Math.min(0.5, 0.1 + 0.3 * lift);
  let span = Math.min(total * 0.2, 6);
  while (height > 0.03 && at < total && span > 0.2) {
    hops.push({ from: at, to: at + span, height });
    at += span;
    span *= 0.62;
    height *= 0.45;
  }
  const steps = Math.max(2, Math.ceil(duration / AFTER_DT));
  const out: Sample[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    // A boundary still has pace on it at the rope; anything else is slowing to the fielder.
    const eased = keepsRunning ? (1 - (1 - 0.72 * u) ** 2) / (1 - 0.28 ** 2) : 1 - (1 - u) ** 1.9;
    const s = total * eased;
    let y = BALL_RADIUS;
    if (s < drop) {
      y += lift * (1 - (s / drop) ** 2);
    } else {
      const hop = hops.find((h) => s >= h.from && s < h.to);
      if (hop) {
        const q = (s - hop.from) / (hop.to - hop.from);
        y += hop.height * 4 * q * (1 - q);
      }
    }
    const k = total > 0 ? s / total : 1;
    out.push({ t: u * duration, x: lerp(from.x, to.x, k), y, z: lerp(from.z, to.z, k) });
  }
  return out;
}

/** A ball hit in the air: a parabola whose hang time matches its launch angle. */
function loft(from: Vec3, to: Vec3, launchDeg: number): Sample[] {
  const total = Math.hypot(to.x - from.x, to.z - from.z);
  const duration = clamp(Math.sqrt((2 * total * Math.tan((launchDeg * Math.PI) / 180)) / G), 0.45, 4.4);
  const rise = (G * duration * duration) / 8;
  const steps = Math.max(2, Math.ceil(duration / AFTER_DT));
  const out: Sample[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    out.push({
      t: u * duration,
      x: lerp(from.x, to.x, u),
      y: Math.max(BALL_RADIUS, lerp(from.y, to.y, u) + 4 * rise * u * (1 - u)),
      z: lerp(from.z, to.z, u),
    });
  }
  return out;
}

function join(first: Sample[], second: Sample[]): Sample[] {
  const offset = first[first.length - 1].t;
  return [...first, ...second.slice(1).map((s) => ({ ...s, t: s.t + offset }))];
}

const shift = (path: Sample[], by: number): Sample[] => path.map((s) => ({ ...s, t: s.t + by }));
const onGround = (p: { x: number; z: number }): Vec3 => ({ x: p.x, y: BALL_RADIUS, z: p.z });

interface AfterBat {
  path: Sample[];
  shot: ShotPlan;
  fades: boolean;
}

function playShot(ball: TrackedBall, contact: Vec3, shot: NonNullable<TrackedBall['shot']>): AfterBat {
  const rope = ropeDistance(shot.angleDeg);
  const extras = ball.outcome === 'noball' || ball.outcome === 'legbye' || ball.outcome === 'bye';
  const reachesRope = ball.outcome === 'four' || ball.outcome === 'six' || (extras && shot.distance >= rope - 0.5);
  const clearsRope = ball.outcome === 'six' || (reachesRope && ball.outcome === 'noball' && shot.aerial && ball.runs >= 6);
  const caught = ball.outcome === 'wicket' && shot.aerial;
  let path: Sample[];
  let fades = false;

  if (clearsRope) {
    const landing = fieldPoint(shot.angleDeg, clamp(shot.distance, rope + 5, rope + 30));
    path = loft(contact, { x: landing.x, y: BALL_RADIUS + groundHeightAt(Math.hypot(landing.x, landing.z)), z: landing.z }, 38);
    fades = true;
  } else if (reachesRope) {
    const finish = fieldPoint(shot.angleDeg, rope + 0.7);
    if (shot.aerial) {
      const bounce = onGround(fieldPoint(shot.angleDeg, rope * 0.72));
      const rest = Math.hypot(finish.x - bounce.x, finish.z - bounce.z);
      path = join(loft(contact, bounce, 24), runAlong(bounce, finish, clamp(rest / 26, 0.4, 1.4), true));
    } else {
      const total = Math.hypot(finish.x - contact.x, finish.z - contact.z);
      path = runAlong(contact, finish, clamp(total / 24, 0.8, 3.2), true);
    }
  } else {
    const distance = clamp(shot.distance, 1.5, rope - 2.5);
    const finish = fieldPoint(shot.angleDeg, distance);
    if (caught) {
      path = loft(contact, { x: finish.x, y: 1.45, z: finish.z }, distance > 35 ? 40 : 28);
    } else if (shot.aerial) {
      const bounce = onGround(fieldPoint(shot.angleDeg, distance * 0.82));
      const rest = Math.hypot(finish.x - bounce.x, finish.z - bounce.z);
      path = join(loft(contact, bounce, 26), runAlong(bounce, finish, clamp(rest / 14, 0.3, 1.2), false));
    } else {
      path = runAlong(contact, finish, clamp(distance / 20, 0.6, 2.8), false);
    }
  }

  const to = path[path.length - 1];
  return {
    path,
    fades,
    shot: {
      from: contact,
      to: { x: to.x, y: to.y, z: to.z },
      angleDeg: shot.angleDeg,
      travel: Math.hypot(to.x - contact.x, to.z - contact.z),
      aerial: shot.aerial,
      reachesRope,
      clearsRope,
      caught,
      apex: path.reduce((top, s) => Math.max(top, s.y), 0),
    },
  };
}

/** Plan one delivery: every position of the ball and the moments the view reacts to. */
export function planDelivery(ball: TrackedBall): DeliveryPlan {
  const b = bowling(ball);
  const pace = ball.bowlerType === 'PACE';
  const side = offSideSign(ball.rightHanded);
  const clock = (tau: number) => LEAD + tau;

  // Leg-byes come off the pad: when the engine gives no direction, send them fine on the leg side.
  const shot = ball.shot ?? (ball.outcome === 'legbye' && !ball.hitsStumps
    ? { angleDeg: ball.rightHanded ? 142 : 218, distance: ball.runs >= 4 ? 200 : 14 + 13 * Math.max(0, ball.runs), aerial: false }
    : undefined);
  const inLine = Math.abs(ball.atStumps.line) <= 0.2 && ball.atStumps.height <= 0.85;

  let kind: DeliveryKind;
  if (ball.hitsStumps) kind = 'bowled';
  else if (shot) kind = 'hit';
  else if (ball.outcome === 'wide' || ball.outcome === 'bye') kind = 'through';
  else if (inLine) kind = 'blocked';
  else kind = 'through';

  const plan: DeliveryPlan = {
    id: ball.id,
    kind,
    ball,
    release: b.release,
    pitch: b.pitch,
    atStumps: b.stumps,
    tRelease: LEAD,
    tPitch: b.tauPitch == null ? null : clock(b.tauPitch),
    tContact: null,
    tStumps: clock(b.tauStumps),
    breakAt: null,
    cutAt: null,
    fadeAt: null,
    tAfterEnd: 0,
    tEnd: 0,
    bowl: [],
    projection: [],
    after: [],
    shot: null,
    end: b.stumps,
  };

  if (kind === 'hit' || kind === 'blocked') {
    // Front foot to anything pitched up, back foot to the short ball; a yorker is dug out at the crease.
    const reach = ball.length == null ? 1.6 : ball.length > 7 ? 1.25 : ball.length < 2.2 ? Math.max(0.7, ball.length - 0.3) : 1.9;
    const tauContact = b.tauAtZ(STRIKER_Z + reach);
    const contact = b.at(tauContact);
    contact.y = Math.max(BALL_RADIUS, contact.y);
    plan.tContact = clock(tauContact);
    plan.bowl = sampleBowling(b, 0, tauContact, clock);
    plan.projection = sampleBowling(b, tauContact, b.tauStumps, (tau) => clock(tauContact) + (tau - tauContact) * PROJECTION_RATE);
    plan.tStumps = plan.projection[plan.projection.length - 1].t;
    if (plan.tPitch != null && b.tauPitch != null && b.tauPitch > tauContact) {
      plan.tPitch = clock(tauContact) + (b.tauPitch - tauContact) * PROJECTION_RATE;
    }

    if (kind === 'hit' && shot) {
      const played = playShot(ball, contact, shot);
      plan.after = shift(played.path, plan.tContact);
      plan.shot = played.shot;
      if (played.shot.travel >= 14) plan.cutAt = plan.tContact + 0.1;
      if (played.fades) plan.fadeAt = plan.after[plan.after.length - 1].t;
    } else {
      // Dead bat, or the pad: the ball drops and trickles away.
      const padded = ball.outcome === 'wicket';
      const turn = padded ? (hash01(ball.id, 1) < 0.5 ? -1 : 1) * (1.1 + hash01(ball.id, 2) * 0.6) : (hash01(ball.id, 1) - 0.5) * 1.2;
      const pace0 = padded ? 1.6 : 2.3 + hash01(ball.id, 3) * 1.3;
      plan.after = shift(
        tumble(contact, { x: Math.sin(turn) * pace0, y: 0, z: Math.cos(turn) * pace0 }, { restitution: 0.3, friction: 3.2, maxTime: 1.2 }),
        plan.tContact,
      );
    }
  } else {
    plan.bowl = sampleBowling(b, 0, b.tauStumps, clock);
    const v = b.velocityAt(b.tauStumps);
    if (kind === 'bowled') {
      plan.breakAt = plan.tStumps;
      const turn = (hash01(ball.id, 1) - 0.5) * 1.1;
      const pace0 = Math.hypot(v.x, v.z) * 0.12;
      plan.after = shift(
        tumble(b.stumps, { x: Math.sin(turn) * pace0, y: 1 + hash01(ball.id, 2), z: -Math.cos(turn) * pace0 }, { restitution: 0.35, friction: 4, maxTime: 1.3 }),
        plan.tStumps,
      );
    } else {
      // Through to the keeper: back for the quicks, up at the stumps for spin.
      const takeZ = STRIKER_Z - (pace ? 10.5 : 1.3);
      let carry = tumble(b.stumps, v, { restitution: 0.55, friction: 2, maxTime: 0.9, stop: (p) => p.z <= takeZ });
      if (ball.outcome === 'bye' && ball.runs > 0) {
        const from = carry[carry.length - 1];
        const angle = 180 - Math.sign(from.x || side) * 14;
        const finish = fieldPoint(angle, ball.runs >= 4 ? ropeDistance(angle) + 0.7 : [0, 26, 38, 50][Math.min(3, ball.runs)]);
        const rest = Math.hypot(finish.x - from.x, finish.z - from.z);
        carry = join(carry, runAlong(from, finish, clamp(rest / 16, 0.5, 2.6), ball.runs >= 4));
        plan.cutAt = plan.tStumps + 0.25;
      } else {
        plan.fadeAt = plan.tStumps + carry[carry.length - 1].t;
      }
      plan.after = shift(carry, plan.tStumps);
    }
  }

  const finish = plan.after[plan.after.length - 1];
  plan.end = { x: finish.x, y: finish.y, z: finish.z };
  plan.tAfterEnd = Math.max(finish.t, plan.tStumps);
  plan.tEnd = plan.tAfterEnd + HOLD;
  return plan;
}

function interpolate(path: Sample[], t: number): Vec3 {
  let lo = 0;
  let hi = path.length - 1;
  if (t <= path[0].t) return { x: path[0].x, y: path[0].y, z: path[0].z };
  if (t >= path[hi].t) return { x: path[hi].x, y: path[hi].y, z: path[hi].z };
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = path[lo];
  const c = path[hi];
  const k = c.t > a.t ? (t - a.t) / (c.t - a.t) : 1;
  return { x: lerp(a.x, c.x, k), y: lerp(a.y, c.y, k), z: lerp(a.z, c.z, k) };
}

/** Where the ball is at time t of the plan; it waits in the hand before release and rests after the end. */
export function positionAt(plan: DeliveryPlan, t: number): Vec3 {
  const handOver = plan.bowl[plan.bowl.length - 1].t;
  if (t <= handOver || plan.after.length === 0) return interpolate(plan.bowl, t);
  return interpolate(plan.after, t);
}

/** How many samples of a path have been reached at time t (for drawing a trail up to the ball). */
export function reached(path: Sample[], t: number): number {
  let lo = 0;
  let hi = path.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (path[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The line a shot draws in the wagon wheel: flat for ground shots, an arc for the ones in the air. */
export function wagonPath(shot: WagonShot, segments = 20): Vec3[] {
  const rope = ropeDistance(shot.angleDeg);
  const distance = shot.runs >= 6 ? clamp(shot.distance, rope + 4, rope + 30) : shot.runs >= 4 ? rope : clamp(shot.distance, 1, rope - 1);
  const end = fieldPoint(shot.angleDeg, distance);
  const lift = 0.06;
  if (!shot.aerial) return [{ x: 0, y: lift, z: ORIGIN_Z }, { x: end.x, y: lift, z: end.z }];
  const apex = Math.min(16, distance * 0.16);
  const landing = groundHeightAt(Math.hypot(end.x, end.z));
  const out: Vec3[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    out.push({ x: end.x * u, y: lift + landing * u + 4 * apex * u * (1 - u), z: lerp(ORIGIN_Z, end.z, u) });
  }
  return out;
}
