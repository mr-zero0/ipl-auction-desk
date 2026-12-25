import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS, BOWLER_Z, ORIGIN_Z, POPPING_CREASE, RELEASE_HEIGHT, ROPE_RADIUS, STRIKER_Z, STUMP_HEIGHT, WICKET_WIDTH,
  fieldPoint, offSideSign, planDelivery, positionAt, ropeDistance, shotDirection, wagonPath,
  type DeliveryPlan, type Sample,
} from './flight';
import { SAMPLE_DELIVERIES } from './samples';
import type { TrackedBall } from './types';

const base: TrackedBall = {
  id: 't',
  bowlerType: 'PACE',
  speedKph: 140,
  rightHanded: true,
  length: 6,
  line: 0.2,
  atStumps: { line: 0.35, height: 0.8 },
  hitsStumps: false,
  outcome: 'dot',
  runs: 0,
};

const ball = (over: Partial<TrackedBall>): TrackedBall => ({ ...base, ...over });
const radius = (p: { x: number; z: number }) => Math.hypot(p.x, p.z);
const all = (plan: DeliveryPlan): Sample[] => [...plan.bowl, ...plan.after];
const last = <T,>(list: T[]): T => list[list.length - 1];

describe('field directions', () => {
  it('follows the wagon-wheel convention of the contract', () => {
    // The broadcast camera looks from the bowler's end (+z) to the striker's (-z), so +x is the right of the picture.
    expect(BOWLER_Z).toBeGreaterThan(STRIKER_Z);
    expect(shotDirection(0).z).toBeCloseTo(1); // straight, past the bowler
    expect(shotDirection(90).x).toBeCloseTo(1); // square, right of the picture
    expect(shotDirection(180).z).toBeCloseTo(-1); // behind the wicket
    expect(shotDirection(270).x).toBeCloseTo(-1); // square, left of the picture
  });

  it('puts the off side of a right-hander on the left of the picture and swaps it for a left-hander', () => {
    expect(offSideSign(true)).toBe(-1);
    expect(offSideSign(false)).toBe(1);
  });

  it('measures shots from the striker\u2019s popping crease', () => {
    expect(ORIGIN_Z).toBeCloseTo(STRIKER_Z + POPPING_CREASE);
    expect(fieldPoint(0, 10)).toEqual({ x: expect.closeTo(0), z: expect.closeTo(ORIGIN_Z + 10) });
    expect(ropeDistance(0)).toBeCloseTo(ROPE_RADIUS - ORIGIN_Z, 3);
    expect(ropeDistance(180)).toBeCloseTo(ROPE_RADIUS + ORIGIN_Z, 3);
    for (const angle of [0, 37, 90, 143, 200, 270, 331]) {
      expect(radius(fieldPoint(angle, ropeDistance(angle)))).toBeCloseTo(ROPE_RADIUS, 3);
    }
  });
});

describe('the delivery', () => {
  it('is released about 2.1 m up at the bowler\u2019s popping crease', () => {
    const plan = planDelivery(base);
    expect(plan.release.y).toBeCloseTo(RELEASE_HEIGHT, 1);
    expect(plan.release.z).toBeCloseTo(BOWLER_Z - POPPING_CREASE, 2);
    expect(positionAt(plan, 0)).toMatchObject(plan.release);
    expect(positionAt(plan, plan.tRelease)).toMatchObject(plan.release);
  });

  it('pitches on the given length and line and passes the stumps at the given line and height', () => {
    const plan = planDelivery(base);
    expect(plan.pitch).not.toBeNull();
    expect(plan.pitch?.z).toBeCloseTo(STRIKER_Z + 6, 3);
    expect(plan.pitch?.x).toBeCloseTo(-0.2, 3); // off side of a right-hander is -x
    expect(plan.pitch?.y).toBeCloseTo(BALL_RADIUS, 3);
    expect(plan.atStumps.z).toBeCloseTo(STRIKER_Z, 3);
    expect(plan.atStumps.x).toBeCloseTo(-0.35, 3);
    expect(plan.atStumps.y).toBeCloseTo(0.8, 3);
    const atPitch = positionAt(plan, plan.tPitch ?? -1);
    expect(atPitch.z).toBeCloseTo(STRIKER_Z + 6, 1);
    expect(atPitch.y).toBeLessThan(0.08);
    const atStumps = positionAt(plan, plan.tStumps);
    expect(atStumps.x).toBeCloseTo(-0.35, 2);
    expect(atStumps.y).toBeCloseTo(0.8, 2);
  });

  it('mirrors line for a left-hander', () => {
    const plan = planDelivery(ball({ rightHanded: false }));
    expect(plan.pitch?.x).toBeCloseTo(0.2, 3);
    expect(plan.atStumps.x).toBeCloseTo(0.35, 3);
  });

  it('travels at about the given speed, so a quicker ball arrives sooner', () => {
    const quick = planDelivery(ball({ speedKph: 150 }));
    const slow = planDelivery(ball({ speedKph: 90, bowlerType: 'SPIN' }));
    const flight = (quick.tPitch ?? 0) - quick.tRelease;
    const distance = Math.hypot((quick.pitch?.z ?? 0) - quick.release.z, (quick.pitch?.x ?? 0) - quick.release.x);
    expect(distance / flight).toBeGreaterThan((150 / 3.6) * 0.9);
    expect(distance / flight).toBeLessThan((150 / 3.6) * 1.05);
    expect(slow.tStumps - slow.tRelease).toBeGreaterThan(quick.tStumps - quick.tRelease);
  });

  it('flies straight through for a full toss', () => {
    const plan = planDelivery(ball({ length: null, atStumps: { line: 0.4, height: 0.9 } }));
    expect(plan.pitch).toBeNull();
    expect(plan.tPitch).toBeNull();
    expect(Math.min(...plan.bowl.map((s) => s.y))).toBeGreaterThan(0.5);
    expect(positionAt(plan, plan.tStumps).y).toBeCloseTo(0.9, 2);
  });

  it('never puts the ball under the ground and never teleports it', () => {
    for (const sample of SAMPLE_DELIVERIES) {
      const plan = planDelivery(sample.ball);
      const path = all(plan);
      expect(path.length).toBeGreaterThan(20);
      for (let i = 0; i < path.length; i += 1) {
        expect(path[i].y, `${sample.label} height`).toBeGreaterThanOrEqual(BALL_RADIUS - 1e-6);
        if (i > 0) {
          expect(path[i].t, `${sample.label} time order`).toBeGreaterThanOrEqual(path[i - 1].t);
          const step = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y, path[i].z - path[i - 1].z);
          expect(step, `${sample.label} continuity at ${i}`).toBeLessThan(0.75);
        }
      }
      expect(plan.tEnd).toBeGreaterThan(1.2);
      expect(plan.tEnd).toBeLessThan(8);
      expect(positionAt(plan, plan.tEnd + 5)).toMatchObject({ x: last(path).x, y: last(path).y, z: last(path).z });
    }
  });
});

describe('what happens at the striker\u2019s end', () => {
  it('bowls the striker when the ball hits the stumps', () => {
    const plan = planDelivery(ball({ length: 2.2, line: 0.02, atStumps: { line: 0.05, height: 0.4 }, hitsStumps: true, outcome: 'wicket' }));
    expect(plan.kind).toBe('bowled');
    expect(plan.breakAt).toBeCloseTo(plan.tStumps, 5);
    const hit = last(plan.bowl);
    expect(hit.z).toBeCloseTo(STRIKER_Z, 2);
    expect(Math.abs(hit.x)).toBeLessThanOrEqual(WICKET_WIDTH / 2 + 1e-6);
    expect(hit.y).toBeLessThanOrEqual(STUMP_HEIGHT + 0.02);
    // The ball dies just behind the wicket instead of carrying to the keeper.
    expect(plan.end.z).toBeLessThan(STRIKER_Z);
    expect(plan.end.z).toBeGreaterThan(STRIKER_Z - 6);
  });

  it('keeps a ball that hits the stumps inside the wicket even when the numbers disagree', () => {
    const plan = planDelivery(ball({ atStumps: { line: 0.5, height: 1.4 }, hitsStumps: true, outcome: 'wicket' }));
    expect(Math.abs(plan.atStumps.x)).toBeLessThanOrEqual(WICKET_WIDTH / 2 + 1e-6);
    expect(plan.atStumps.y).toBeLessThanOrEqual(STUMP_HEIGHT);
  });

  it('lets a wide carry through behind the stumps', () => {
    const plan = planDelivery(ball({ line: -0.9, atStumps: { line: -1.15, height: 0.9 }, outcome: 'wide', runs: 1 }));
    expect(plan.kind).toBe('through');
    expect(plan.breakAt).toBeNull();
    expect(positionAt(plan, plan.tStumps).x).toBeCloseTo(1.15, 2); // leg side of a right-hander is +x
    expect(plan.end.z).toBeLessThan(STRIKER_Z - 1);
  });

  it('stops a defended ball at the bat and still projects it on to the stumps', () => {
    const plan = planDelivery(ball({ line: 0, atStumps: { line: 0.02, height: 0.5 } }));
    expect(plan.kind).toBe('blocked');
    expect(plan.tContact).not.toBeNull();
    expect(plan.end.z).toBeGreaterThan(STRIKER_Z + 0.5);
    expect(plan.projection.length).toBeGreaterThan(2);
    expect(last(plan.projection).z).toBeCloseTo(STRIKER_Z, 2);
    expect(last(plan.projection).y).toBeCloseTo(0.5, 2);
    expect(plan.breakAt).toBeNull();
  });
});

describe('the shot', () => {
  it('sends a right-hander\u2019s cover drive to the left of the picture, along the ground to the rope', () => {
    const plan = planDelivery(ball({ outcome: 'four', runs: 4, shot: { angleDeg: 305, distance: 60, aerial: false } }));
    expect(plan.kind).toBe('hit');
    expect(plan.end.x).toBeLessThan(-30);
    expect(radius(plan.end)).toBeGreaterThan(ROPE_RADIUS - 0.5);
    expect(radius(plan.end)).toBeLessThan(ROPE_RADIUS + 3);
    expect(plan.end.y).toBeCloseTo(BALL_RADIUS, 2);
    expect(Math.max(...plan.after.map((s) => s.y))).toBeLessThan(2);
    expect(plan.cutAt).not.toBeNull();
  });

  it('sends a left-hander\u2019s cover drive to the right of the picture', () => {
    const plan = planDelivery(ball({ rightHanded: false, outcome: 'four', runs: 4, shot: { angleDeg: 55, distance: 60, aerial: false } }));
    expect(plan.end.x).toBeGreaterThan(30);
  });

  it('carries a six over the rope', () => {
    const plan = planDelivery(ball({ outcome: 'six', runs: 6, shot: { angleDeg: 20, distance: 60, aerial: true } }));
    expect(radius(plan.end)).toBeGreaterThan(ROPE_RADIUS + 2);
    const crossing = plan.after.find((s) => radius(s) >= ROPE_RADIUS);
    expect(crossing).toBeDefined();
    expect(crossing?.y ?? 0).toBeGreaterThan(1.5);
    expect(Math.max(...plan.after.map((s) => s.y))).toBeGreaterThan(8);
    expect(plan.fadeAt).not.toBeNull();
  });

  it('keeps an ordinary scoring shot inside the rope at its distance', () => {
    const single = planDelivery(ball({ outcome: 'runs', runs: 1, shot: { angleDeg: 100, distance: 42, aerial: false } }));
    expect(Math.hypot(single.end.x, single.end.z - ORIGIN_Z)).toBeCloseTo(42, 0);
    expect(single.end.x).toBeGreaterThan(30);
    const long = planDelivery(ball({ outcome: 'runs', runs: 2, shot: { angleDeg: 100, distance: 120, aerial: false } }));
    expect(radius(long.end)).toBeLessThan(ROPE_RADIUS);
  });

  it('leaves a catch in the air where the fielder takes it', () => {
    const plan = planDelivery(ball({ outcome: 'wicket', shot: { angleDeg: 330, distance: 50, aerial: true } }));
    expect(plan.kind).toBe('hit');
    expect(plan.end.y).toBeGreaterThan(0.8);
    expect(plan.breakAt).toBeNull();
  });

  it('starts the shot where the bat meets the ball, in front of the stumps', () => {
    const plan = planDelivery(ball({ outcome: 'runs', runs: 1, shot: { angleDeg: 100, distance: 42, aerial: false } }));
    const contact = positionAt(plan, plan.tContact ?? -1);
    expect(contact.z).toBeGreaterThan(STRIKER_Z + 0.5);
    expect(contact.z).toBeLessThan(STRIKER_Z + 2.6);
    expect(plan.after[0]).toMatchObject({ x: expect.closeTo(contact.x, 3), z: expect.closeTo(contact.z, 3) });
  });
});

describe('wagon wheel', () => {
  it('draws each shot from the striker to its end, fours to the rope and sixes beyond', () => {
    const single = wagonPath({ angleDeg: 90, distance: 30, runs: 1, aerial: false });
    expect(single[0].z).toBeCloseTo(ORIGIN_Z, 3);
    expect(last(single).x).toBeCloseTo(30, 1);
    const four = wagonPath({ angleDeg: 270, distance: 40, runs: 4, aerial: false });
    expect(radius(last(four))).toBeCloseTo(ROPE_RADIUS, 0);
    expect(last(four).x).toBeLessThan(0);
    const six = wagonPath({ angleDeg: 0, distance: 70, runs: 6, aerial: true });
    expect(radius(last(six))).toBeGreaterThan(ROPE_RADIUS);
    expect(Math.max(...six.map((p) => p.y))).toBeGreaterThan(3);
  });
});

describe('sample deliveries of the lab', () => {
  it('cover the cases the tracker has to show', () => {
    const kinds = SAMPLE_DELIVERIES.map((s) => planDelivery(s.ball).kind);
    expect(SAMPLE_DELIVERIES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(SAMPLE_DELIVERIES.map((s) => s.ball.id)).size).toBe(SAMPLE_DELIVERIES.length);
    expect(kinds).toContain('bowled');
    expect(kinds).toContain('hit');
    expect(kinds).toContain('through');
    expect(SAMPLE_DELIVERIES.some((s) => s.ball.bowlerType === 'SPIN')).toBe(true);
    expect(SAMPLE_DELIVERIES.some((s) => !s.ball.rightHanded)).toBe(true);
    expect(SAMPLE_DELIVERIES.some((s) => s.ball.outcome === 'wide')).toBe(true);
  });
});
