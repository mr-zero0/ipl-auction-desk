'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  AdditiveBlending, Color, DoubleSide, PerspectiveCamera, Vector3,
  type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type Sprite, type SpriteMaterial,
} from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import {
  BALL_RADIUS, PITCH_LENGTH, STUMP_HEIGHT, WICKET_WIDTH, positionAt, reached,
  type DeliveryPlan, type Sample,
} from './flight';
import { useOwned } from './owned';
import { TOKENS, runsColor } from './palette';
import type { Playback } from './playback';
import { ballTexture, glowTexture } from './textures';

/** The ball is drawn at least this many pixels across, so it can be followed in a wide shot. */
const MIN_BALL_PX = 5;

interface TrailStyle {
  color: string;
  /** Metres when world is true, pixels otherwise. */
  width: number;
  world: boolean;
  /** Brightness above white, to feed the bloom. */
  boost: number;
  opacity: number;
  dashed?: boolean;
  order: number;
}

class Trail {
  readonly line: Line2;
  private readonly path: Sample[];

  constructor(path: Sample[], style: TrailStyle) {
    this.path = path;
    const geometry = new LineGeometry();
    const flat = new Float32Array(path.length * 3);
    path.forEach((s, i) => flat.set([s.x, s.y, s.z], i * 3));
    geometry.setPositions(flat);
    const material = new LineMaterial({
      color: new Color(style.color).multiplyScalar(style.boost),
      linewidth: style.width,
      worldUnits: style.world,
      transparent: true,
      opacity: style.opacity,
      depthWrite: false,
      dashed: !!style.dashed,
      dashSize: 0.16,
      gapSize: 0.12,
    });
    this.line = new Line2(geometry, material);
    if (style.dashed) this.line.computeLineDistances();
    this.line.frustumCulled = false;
    this.line.renderOrder = style.order;
    this.line.visible = false;
  }

  /** Show the trail as far as the ball has gone. */
  reveal(t: number) {
    const segments = Math.min(this.path.length - 1, reached(this.path, t) - 1);
    this.line.visible = segments > 0;
    if (segments > 0) this.line.geometry.instanceCount = segments;
  }

  dispose() {
    this.line.geometry.dispose();
    this.line.material.dispose();
  }
}

class TrailSet {
  readonly trails: Trail[] = [];

  constructor(plan: DeliveryPlan) {
    const wicket = plan.ball.outcome === 'wicket';
    const core = wicket ? TOKENS.stop : TOKENS.text;
    const add = (path: Sample[], style: TrailStyle) => {
      if (path.length >= 2) this.trails.push(new Trail(path, style));
    };
    // A dark edge under a bright core keeps the track readable on straw-coloured turf and at night alike.
    add(plan.bowl, { color: TOKENS.ink, width: 0.115, world: true, boost: 1, opacity: 1, order: 4 });
    add(plan.bowl, { color: core, width: 0.07, world: true, boost: 2.4, opacity: 1, order: 5 });
    add(plan.projection, { color: TOKENS.ink, width: 0.085, world: true, boost: 1, opacity: 1, order: 4 });
    add(plan.projection, { color: core, width: 0.05, world: true, boost: 1.6, opacity: 1, dashed: true, order: 5 });
    if (plan.kind === 'through') {
      add(plan.after, { color: TOKENS.ink, width: 0.115, world: true, boost: 1, opacity: 1, order: 4 });
      add(plan.after, { color: core, width: 0.07, world: true, boost: 2.4, opacity: 1, order: 5 });
    } else if (plan.kind === 'hit') {
      const tint = plan.shot?.caught ? TOKENS.stop : runsColor(plan.ball.runs);
      add(plan.after, { color: TOKENS.ink, width: 4.4, world: false, boost: 1, opacity: 1, order: 4 });
      add(plan.after, { color: tint, width: 2.6, world: false, boost: 2.2, opacity: 1, order: 5 });
    }
  }

  dispose() {
    this.trails.forEach((trail) => trail.dispose());
  }
}

function wouldHit(plan: DeliveryPlan): boolean {
  return Math.abs(plan.atStumps.x) <= WICKET_WIDTH / 2 + BALL_RADIUS && plan.atStumps.y <= STUMP_HEIGHT + BALL_RADIUS;
}

interface TrackerProps {
  plan: DeliveryPlan | null;
  playback: RefObject<Playback>;
  /** Unit vector towards the main light, for the ball's shadow. */
  sun: [number, number, number];
}

/** The ball, its track and the marks it leaves: where it pitched, where it met the stumps, where the shot ended. */
export function Tracker({ plan, playback, sun }: TrackerProps) {
  const seam = useOwned(ballTexture, []);
  const glow = useOwned(glowTexture, []);
  const trails = useMemo(() => (plan ? new TrailSet(plan) : null), [plan]);
  useEffect(() => () => trails?.dispose(), [trails]);

  const ball = useRef<Mesh>(null);
  const ballMaterial = useRef<MeshStandardMaterial>(null);
  const halo = useRef<Sprite>(null);
  const haloMaterial = useRef<SpriteMaterial>(null);
  const shadow = useRef<Mesh>(null);
  const shadowMaterial = useRef<MeshBasicMaterial>(null);
  const pitchMark = useRef<Group>(null);
  const stumpsMark = useRef<Group>(null);
  const endMark = useRef<Group>(null);
  const corridor = useRef<MeshBasicMaterial>(null);
  const scratch = useMemo(() => new Vector3(), []);

  const hitting = plan ? plan.ball.hitsStumps || wouldHit(plan) : false;
  const stumpsColor = hitting ? TOKENS.stop : TOKENS.text;
  const shotColor = plan?.shot?.caught ? TOKENS.stop : runsColor(plan?.ball.runs ?? 0);
  const haloColor = plan?.ball.outcome === 'wicket' ? TOKENS.stop : TOKENS.text;

  useFrame(({ camera, size }, delta) => {
    const { t } = playback.current;
    const live = plan !== null && playback.current.plan === plan;
    if (corridor.current) corridor.current.opacity += ((live ? 0.14 : 0) - corridor.current.opacity) * Math.min(1, delta * 6);
    if (!ball.current || !halo.current || !shadow.current) return;
    if (!live || !plan) {
      ball.current.visible = halo.current.visible = shadow.current.visible = false;
      return;
    }
    trails?.trails.forEach((trail) => trail.reveal(t));

    const p = positionAt(plan, t);
    const fade = plan.fadeAt == null ? 1 : Math.max(0, 1 - (t - plan.fadeAt) / 0.14);
    const fov = camera instanceof PerspectiveCamera ? camera.fov : 30;
    const metresPerPixel = (2 * camera.position.distanceTo(scratch.set(p.x, p.y, p.z)) * Math.tan((fov * Math.PI) / 360)) / size.height;
    const scale = Math.min(60, Math.max(1, (MIN_BALL_PX * metresPerPixel) / (2 * BALL_RADIUS)));

    ball.current.visible = fade > 0;
    ball.current.position.set(p.x, p.y, p.z);
    ball.current.scale.setScalar(scale);
    if (!playback.current.done) ball.current.rotation.x -= delta * 28;
    if (ballMaterial.current) ballMaterial.current.opacity = fade;

    halo.current.visible = fade > 0;
    halo.current.position.set(p.x, p.y, p.z);
    halo.current.scale.setScalar(BALL_RADIUS * 2 * scale * 3);
    if (haloMaterial.current) haloMaterial.current.opacity = 0.28 * fade;

    // The shadow falls where the light would put it, and softens as the ball climbs.
    const height = p.y - BALL_RADIUS;
    const reach = Math.min(height / Math.max(0.2, sun[1]), 40);
    shadow.current.visible = fade > 0 && p.y < 45;
    shadow.current.position.set(p.x - sun[0] * reach, 0.03, p.z - sun[2] * reach);
    shadow.current.scale.setScalar(scale * (1 + height * 0.05));
    if (shadowMaterial.current) shadowMaterial.current.opacity = (0.5 * fade) / (1 + height * 0.22);

    if (pitchMark.current) {
      const since = plan.tPitch == null ? -1 : t - plan.tPitch;
      pitchMark.current.visible = since >= 0;
      pitchMark.current.scale.setScalar(since < 0 ? 1 : 1 + 0.9 * Math.exp(-since * 9));
    }
    if (stumpsMark.current) {
      const since = t - plan.tStumps;
      stumpsMark.current.visible = since >= 0;
      stumpsMark.current.scale.setScalar(since < 0 ? 1 : 1 + 1.1 * Math.exp(-since * 9));
      stumpsMark.current.quaternion.copy(camera.quaternion);
    }
    if (endMark.current) {
      const since = t - plan.tAfterEnd;
      endMark.current.visible = plan.shot !== null && since >= -0.05;
      endMark.current.scale.setScalar(1 + 0.8 * Math.exp(-Math.max(0, since) * 5));
    }
  });

  return (
    <group>
      {/* The line of the wicket, stump to stump, as a ball-tracking replay shows it. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} renderOrder={2}>
        <planeGeometry args={[WICKET_WIDTH, PITCH_LENGTH]} />
        <meshBasicMaterial ref={corridor} color={TOKENS.text} transparent opacity={0} depthWrite={false} />
      </mesh>

      {trails?.trails.map((trail) => <primitive key={trail.line.uuid} object={trail.line} />)}

      {plan?.pitch && (
        <group ref={pitchMark} position={[plan.pitch.x, 0.028, plan.pitch.z]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={6}>
          <mesh>
            <circleGeometry args={[0.075, 24]} />
            <meshBasicMaterial color={new Color(stumpsColor).multiplyScalar(1.8)} transparent depthWrite={false} />
          </mesh>
          <mesh>
            <ringGeometry args={[0.115, 0.15, 32]} />
            <meshBasicMaterial color={TOKENS.ink} transparent opacity={0.7} depthWrite={false} />
          </mesh>
        </group>
      )}

      {plan && (
        <group ref={stumpsMark} position={[plan.atStumps.x, plan.atStumps.y, plan.atStumps.z]} visible={false} renderOrder={6}>
          <mesh>
            <circleGeometry args={[BALL_RADIUS * 1.25, 24]} />
            <meshBasicMaterial color={new Color(stumpsColor).multiplyScalar(2)} transparent opacity={0.9} depthWrite={false} side={DoubleSide} />
          </mesh>
          <mesh>
            <ringGeometry args={[BALL_RADIUS * 1.9, BALL_RADIUS * 2.5, 32]} />
            <meshBasicMaterial color={new Color(stumpsColor).multiplyScalar(1.6)} transparent opacity={0.85} depthWrite={false} side={DoubleSide} />
          </mesh>
        </group>
      )}

      {plan?.shot && (
        <group ref={endMark} position={[plan.shot.to.x, plan.shot.to.y - BALL_RADIUS + 0.05, plan.shot.to.z]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={6}>
          <mesh>
            <ringGeometry args={[0.9, 1.25, 40]} />
            <meshBasicMaterial color={new Color(shotColor).multiplyScalar(1.7)} transparent opacity={0.9} depthWrite={false} side={DoubleSide} />
          </mesh>
        </group>
      )}

      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={3}>
        <circleGeometry args={[BALL_RADIUS * 1.25, 20]} />
        <meshBasicMaterial ref={shadowMaterial} color="#000000" transparent opacity={0.4} depthWrite={false} />
      </mesh>
      <sprite ref={halo} visible={false} renderOrder={7}>
        <spriteMaterial ref={haloMaterial} map={glow} color={haloColor} blending={AdditiveBlending} transparent depthWrite={false} opacity={0.5} />
      </sprite>
      <mesh ref={ball} visible={false} castShadow renderOrder={8}>
        <sphereGeometry args={[BALL_RADIUS, 20, 14]} />
        <meshStandardMaterial ref={ballMaterial} map={seam} roughness={0.42} emissive="#ffffff" emissiveIntensity={0.35} transparent />
      </mesh>
    </group>
  );
}
