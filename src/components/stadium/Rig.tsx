'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { BOARD_RADIUS, ORIGIN_Z, STRIKER_Z, positionAt, type DeliveryPlan } from './flight';
import { stadiumStats, type Playback } from './playback';
import type { StadiumView } from './types';

const UP_Y = new Vector3(0, 1, 0);
/** Looking straight down, the top of the picture is the striker's end. */
const UP_TOP = new Vector3(0, 0, -1);
const BAT = new Vector3(0, 0.6, ORIGIN_Z);

const forward = new Vector3();
const right = new Vector3();
const upward = new Vector3();
const offset = new Vector3();

/** Vertical field of view that keeps every point in the picture, in degrees. */
function fovToFit(pos: Vector3, target: Vector3, up: Vector3, points: Vector3[], aspect: number, margin: number): number {
  forward.copy(target).sub(pos).normalize();
  right.crossVectors(forward, up).normalize();
  upward.crossVectors(right, forward);
  let tan = 0;
  for (const p of points) {
    offset.copy(p).sub(pos);
    const depth = Math.max(1, offset.dot(forward));
    tan = Math.max(tan, Math.abs(offset.dot(upward)) / depth, Math.abs(offset.dot(right)) / (depth * aspect));
  }
  return (2 * Math.atan(tan * margin) * 180) / Math.PI;
}

interface Pose {
  pos: Vector3;
  target: Vector3;
  fov: number;
}

const TIGHT_POINTS = {
  broadcast: [
    new Vector3(-3.3, 0, 12.8), new Vector3(3.3, 0, 12.8), new Vector3(-4.6, 0, -13.4), new Vector3(4.6, 0, -13.4),
    new Vector3(0, 2.7, 8.84), new Vector3(0, 2.4, -9.6),
  ],
  side: [new Vector3(0, 0, 12.9), new Vector3(0, 0, -12.9), new Vector3(0, 3.3, 0), new Vector3(0, -0.7, 0)],
  top: [new Vector3(-2.7, 0, 13), new Vector3(2.7, 0, 13), new Vector3(-2.7, 0, -13), new Vector3(2.7, 0, -13)],
};
/** The striker's wicket and the ground around it, for the moment it is broken. */
const WICKET_POINTS = {
  broadcast: [
    new Vector3(-1.9, 0, STRIKER_Z + 2.6), new Vector3(1.9, 0, STRIKER_Z + 2.6), new Vector3(-1.9, 0, STRIKER_Z - 3),
    new Vector3(1.9, 0, STRIKER_Z - 3), new Vector3(0, 2.1, STRIKER_Z),
  ],
  side: [new Vector3(0, 0, STRIKER_Z + 4.2), new Vector3(0, 0, STRIKER_Z - 3.4), new Vector3(0, 2.6, STRIKER_Z), new Vector3(0, -0.4, STRIKER_Z)],
};
const FIELD = BOARD_RADIUS + 4.5;
const FIELD_POINTS = [new Vector3(-FIELD, 0, -FIELD), new Vector3(FIELD, 0, -FIELD), new Vector3(-FIELD, 0, FIELD), new Vector3(FIELD, 0, FIELD)];

interface RigProps {
  view: StadiumView;
  playback: RefObject<Playback>;
  reducedMotion: boolean;
  /** Playback rate of the delivery; the camera keeps pace with it. */
  speed: number;
  /** Radius the cameras must stay inside when the surroundings are a photograph on a dome. */
  dome: number | null;
}

/**
 * The three views. Each has a tight framing for the delivery and a wide one for the shot.
 * The broadcast view cuts between them as a director would; the others move, unless the
 * visitor asked for reduced motion, in which case everything cuts and nothing drifts.
 */
export function Rig({ view, playback, reducedMotion, speed, dome }: RigProps) {
  const { camera, size } = useThree();
  const aspect = size.width / Math.max(1, size.height);
  const state = useRef({ key: '', drift: 0, started: false });
  const now = useMemo<Pose>(() => ({ pos: new Vector3(), target: new Vector3(), fov: 30 }), []);
  const want = useMemo<Pose>(() => ({ pos: new Vector3(), target: new Vector3(), fov: 30 }), []);
  const ball = useMemo(() => new Vector3(), []);
  const ahead = useMemo(() => new Vector3(), []);
  const follow = useMemo(() => [BAT, new Vector3(), new Vector3(), new Vector3()], []);

  useFrame(({ clock }, delta) => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const { plan, t, done } = playback.current;
    const reach = dome ? Math.min(1, (dome * 0.82) / 112) : 1;
    const wide = plan ? plan.cutAt != null && t >= plan.cutAt : view === 'top';
    const close = !wide && plan?.breakAt != null && t >= plan.breakAt + 0.05 && view !== 'top';
    const up = view === 'top' ? UP_TOP : UP_Y;

    const followShot = (active: DeliveryPlan, margin: number) => {
      // Keep the bat and the ball in the picture, looking a little ahead of the ball so it never outruns the frame.
      const still = reducedMotion || done;
      const p = positionAt(active, still ? active.tEnd : t);
      const q = positionAt(active, still ? active.tEnd : Math.min(active.tAfterEnd, t + 0.5));
      ball.set(p.x, p.y, p.z);
      ahead.set(q.x, q.y, q.z);
      follow[1].copy(ball);
      follow[2].copy(ahead);
      // For a ball in the air, also keep the top of its flight in the picture when the frame is fixed.
      follow[3].copy(ahead);
      if (still && active.shot) follow[3].lerp(BAT, 0.5).setY(active.shot.apex);
      want.target.copy(BAT).lerp(ahead, 0.5);
      want.target.y = Math.max(0.6, (ball.y + ahead.y) * 0.3);
      want.fov = Math.min(52, Math.max(7, fovToFit(want.pos, want.target, UP_Y, follow, aspect, margin)));
    };

    if (view === 'broadcast') {
      if (wide && plan) {
        want.pos.set(0, 36 * reach, 112 * reach);
        followShot(plan, 1.45);
      } else if (close) {
        want.pos.set(0, 17, 96 * reach);
        want.target.set(0, 0.5, STRIKER_Z - 0.4);
        want.fov = fovToFit(want.pos, want.target, UP_Y, WICKET_POINTS.broadcast, aspect, 1.1);
      } else {
        // Aim between the far and near ends as the lens sees them, so the pitch fills the height of the picture.
        want.pos.set(0, 17, 96 * reach);
        want.target.set(0, 0, -3.4);
        want.fov = fovToFit(want.pos, want.target, UP_Y, TIGHT_POINTS.broadcast, aspect, 1.1);
      }
    } else if (view === 'side') {
      if (wide && plan) {
        want.pos.set(96 * reach, 31 * reach, 0);
        followShot(plan, 1.4);
      } else if (close) {
        want.pos.set(66, 4.2, STRIKER_Z + 0.4);
        want.target.set(0, 0.9, STRIKER_Z + 0.4);
        want.fov = fovToFit(want.pos, want.target, UP_Y, WICKET_POINTS.side, aspect, 1.08);
      } else {
        want.pos.set(66, 4.2, 0);
        want.target.set(0, 1, -0.4);
        want.fov = fovToFit(want.pos, want.target, UP_Y, TIGHT_POINTS.side, aspect, 1.08);
      }
    } else if (wide) {
      want.pos.set(0, dome ? Math.min(300, dome * 0.8) : 300, 0);
      want.target.set(0, 0, 0);
      want.fov = fovToFit(want.pos, want.target, UP_TOP, FIELD_POINTS, aspect, 1.03);
    } else {
      want.pos.set(0, 60, 0);
      want.target.set(0, 0, -0.3);
      want.fov = fovToFit(want.pos, want.target, UP_TOP, TIGHT_POINTS.top, aspect, 1.1);
    }

    const s = state.current;
    const key = `${view}:${wide ? 'wide' : close ? 'close' : 'tight'}`;
    const cut = !s.started || key !== s.key ? !s.started || reducedMotion || view === 'broadcast' || !s.key.startsWith(view) : false;
    s.key = key;
    s.started = true;
    stadiumStats.shot = key;

    if (cut) {
      now.pos.copy(want.pos);
      now.target.copy(want.target);
      now.fov = want.fov;
    } else {
      // Frame-rate independent easing towards the wanted framing.
      const k = 1 - Math.exp(-delta * (wide ? 4.5 : 3.4) * Math.max(1, speed));
      now.pos.lerp(want.pos, k);
      now.target.lerp(want.target, k);
      now.fov += (want.fov - now.fov) * k;
    }

    // Between deliveries the camera breathes; it settles before the next ball is bowled.
    const idle = !plan || done;
    s.drift += ((idle && !reducedMotion ? 1 : 0) - s.drift) * Math.min(1, delta * (idle ? 0.9 : 7));
    const time = clock.elapsedTime;
    camera.position.copy(now.pos);
    let fov = now.fov;
    if (s.drift > 0.001) {
      const sway = s.drift * (view === 'top' ? 0 : wide ? 3.5 : 2.2);
      if (view === 'side') camera.position.z += Math.sin(time * 0.11) * sway;
      else camera.position.x += Math.sin(time * 0.11) * sway;
      camera.position.y += Math.sin(time * 0.07 + 1.3) * sway * 0.3;
      fov *= 1 + s.drift * 0.025 * Math.sin(time * 0.09 + 0.6);
    }
    camera.up.copy(up);
    camera.lookAt(now.target);
    if (Math.abs(camera.fov - fov) > 1e-4) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });

  return null;
}
