'use client';

import { useFrame } from '@react-three/fiber';
import { useRef, type RefObject } from 'react';
import { MeshStandardMaterial, type Group } from 'three';
import { BOWLER_Z, STRIKER_Z, STUMP_HEIGHT, WICKET_WIDTH } from './flight';
import { useOwned } from './owned';
import { TOKENS } from './palette';
import type { Playback } from './playback';

const STUMP_RADIUS = 0.0178;
const BAIL_LENGTH = 0.1095;
const BAIL_RADIUS = 0.0085;
const STUMP_X = [-(WICKET_WIDTH / 2 - STUMP_RADIUS), 0, WICKET_WIDTH / 2 - STUMP_RADIUS];
const BAIL_X = [STUMP_X[0] / 2, STUMP_X[2] / 2];
const BAIL_Y = STUMP_HEIGHT + 0.004;
const G = 9.81;

function Stump({ x, material, groupRef }: { x: number; material: MeshStandardMaterial; groupRef?: (g: Group | null) => void }) {
  return (
    <group ref={groupRef} position={[x, 0, 0]}>
      <mesh position={[0, STUMP_HEIGHT / 2, 0]} material={material} castShadow>
        <cylinderGeometry args={[STUMP_RADIUS, STUMP_RADIUS, STUMP_HEIGHT, 14]} />
      </mesh>
      <mesh position={[0, STUMP_HEIGHT * 0.62, 0]}>
        <cylinderGeometry args={[STUMP_RADIUS + 0.0015, STUMP_RADIUS + 0.0015, 0.09, 14]} />
        <meshStandardMaterial color={TOKENS.gold} roughness={0.5} />
      </mesh>
    </group>
  );
}

function Bail({ x, material, groupRef }: { x: number; material: MeshStandardMaterial; groupRef?: (g: Group | null) => void }) {
  return (
    <group ref={groupRef} position={[x, BAIL_Y, 0]}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={material} castShadow>
        <cylinderGeometry args={[BAIL_RADIUS, BAIL_RADIUS, BAIL_LENGTH, 10]} />
      </mesh>
    </group>
  );
}

function useStumpMaterial() {
  return useOwned(() => new MeshStandardMaterial({ color: '#f1eee6', roughness: 0.42, metalness: 0.05, emissive: '#ff2a1a', emissiveIntensity: 0 }), []);
}

/** The wicket at the bowler's end never moves. */
function StandingWicket({ z }: { z: number }) {
  const material = useStumpMaterial();
  return (
    <group position={[0, 0, z]}>
      {STUMP_X.map((x) => <Stump key={x} x={x} material={material} />)}
      {BAIL_X.map((x) => <Bail key={x} x={x} material={material} />)}
    </group>
  );
}

/** The striker's wicket: it is broken when the delivery says so, the bails fly and the stumps light up. */
function StrikersWicket({ playback }: { playback: RefObject<Playback> }) {
  const material = useStumpMaterial();
  const stumps = useRef<(Group | null)[]>([]);
  const bails = useRef<(Group | null)[]>([]);
  const broken = useRef(false);

  useFrame(() => {
    const { plan, t } = playback.current;
    const tau = plan?.breakAt != null ? t - plan.breakAt : -1;
    if (!plan || tau < 0) {
      if (broken.current) {
        broken.current = false;
        material.emissiveIntensity = 0;
        stumps.current.forEach((g, i) => {
          g?.position.set(STUMP_X[i], 0, 0);
          g?.rotation.set(0, 0, 0);
        });
        bails.current.forEach((g, i) => {
          g?.position.set(BAIL_X[i], BAIL_Y, 0);
          g?.rotation.set(0, 0, 0);
        });
      }
      return;
    }
    broken.current = true;
    const hitX = plan.atStumps.x;
    const settle = 1 - Math.exp(-5.5 * tau);
    stumps.current.forEach((g, i) => {
      if (!g) return;
      const near = Math.max(0, 1 - Math.abs(hitX - STUMP_X[i]) / 0.105);
      // The stump the ball finds is knocked back out of the ground; its neighbours lean away.
      g.rotation.x = -(0.2 + 1.15 * near) * settle;
      g.rotation.z = -Math.sign(STUMP_X[i] - hitX || 1) * 0.3 * (1 - near) * settle;
      g.position.set(STUMP_X[i], near * 0.16 * Math.sin(Math.min(Math.PI, tau * 4.5)), -near * 0.32 * settle);
    });
    bails.current.forEach((g, i) => {
      if (!g) return;
      const away = Math.sign(BAIL_X[i] - hitX || (i === 0 ? -1 : 1));
      const vx = away * (0.9 + 0.5 * i);
      const vy = 3 + 0.8 * i;
      const vz = -(1.6 + 0.9 * (1 - i));
      const landing = (vy + Math.sqrt(vy * vy + 2 * G * (BAIL_Y - BAIL_RADIUS))) / G;
      const u = Math.min(tau, landing);
      g.position.set(BAIL_X[i] + vx * u, Math.max(BAIL_RADIUS, BAIL_Y + vy * u - 0.5 * G * u * u), vz * u);
      g.rotation.set(u * 13, u * 4, u * 9 * away);
    });
    // LED stumps flash the moment the wicket is broken and stay lit for a breath.
    material.emissiveIntensity = tau < 1.4 ? 2.6 : 2.6 * Math.exp(-(tau - 1.4) * 3);
  });

  return (
    <group position={[0, 0, STRIKER_Z]}>
      {STUMP_X.map((x, i) => <Stump key={x} x={x} material={material} groupRef={(g) => { stumps.current[i] = g; }} />)}
      {BAIL_X.map((x, i) => <Bail key={x} x={x} material={material} groupRef={(g) => { bails.current[i] = g; }} />)}
    </group>
  );
}

export function Wickets({ playback }: { playback: RefObject<Playback> }) {
  return (
    <>
      <StandingWicket z={BOWLER_Z} />
      <StrikersWicket playback={playback} />
    </>
  );
}
