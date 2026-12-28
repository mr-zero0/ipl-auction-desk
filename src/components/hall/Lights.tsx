'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, CylinderGeometry, Object3D, Vector3, type DirectionalLight, type Mesh, type PointLight, type SpotLight } from 'three';
import { AUCTIONEER, STAGE, STAGE_CENTRE_Z, TABLE_BY_TEAM, TRUSS, WALL, WALL_CENTRE_Y, type TableSpot } from './layout';
import { createBeamMaterial } from './surfaces';
import type { Quality } from './types';

/**
 * Lighting on top of the image-based light: one shadow-casting key that follows the strongest
 * light of the photograph, the stage wash, coloured rims from the stage side, the glow of the LED
 * wall, and the follow spot that picks out the delegation holding the bid.
 */

const KEY_FALLBACK = new Vector3(-0.32, 1, 0.38).normalize();
const WARM = '#ffe3c2';
const COOL = '#8fb0ff';

function Key({ direction, tier, mobile = false }: { direction: Vector3; tier: Quality; mobile?: boolean }) {
  const light = useRef<DirectionalLight>(null);
  const target = useMemo(() => {
    const o = new Object3D();
    o.position.set(0, 0, 2.5);
    return o;
  }, []);
  const size = mobile ? 512 : tier === 'high' ? 2048 : 1024;
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    l.target = target;
    l.position.copy(target.position).addScaledVector(direction, 34);
    const cam = l.shadow.camera;
    cam.left = -14;
    cam.right = 14;
    cam.top = 15;
    cam.bottom = -15;
    cam.near = 6;
    cam.far = 60;
    cam.updateProjectionMatrix();
    l.shadow.needsUpdate = true;
  }, [direction, target]);
  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={light}
        color={WARM}
        intensity={2.3}
        castShadow
        shadow-mapSize={[size, size]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.035}
        shadow-radius={mobile ? 2 : tier === 'high' ? 5 : 3.2}
        shadow-intensity={0.9}
      />
    </>
  );
}

function aimed(position: [number, number, number], at: [number, number, number]) {
  const o = new Object3D();
  o.position.set(...at);
  return { position, target: o };
}

function StageWash({ tier }: { tier: Quality }) {
  const spots = useMemo(
    () => [
      { ...aimed([-3.4, TRUSS.y - 0.4, TRUSS.z + 0.4], [AUCTIONEER.x, STAGE.height + 1.3, AUCTIONEER.z]), intensity: 520, angle: 0.24 },
      { ...aimed([4.5, TRUSS.y - 0.4, TRUSS.z + 0.4], [1, STAGE.height, STAGE_CENTRE_Z + 0.4]), intensity: 300, angle: 0.5 },
    ],
    [],
  );
  const refs = useRef<Array<SpotLight | null>>([]);
  useEffect(() => {
    refs.current.forEach((light, i) => {
      if (light) light.target = spots[i].target;
    });
  }, [spots]);
  return (
    <>
      {spots.slice(0, tier === 'high' ? 2 : 1).map((s, i) => (
        <group key={i}>
          <primitive object={s.target} />
          <spotLight
            ref={(l) => {
              refs.current[i] = l;
            }}
            position={s.position}
            color={WARM}
            intensity={s.intensity}
            angle={s.angle}
            penumbra={0.7}
            distance={22}
            decay={2}
          />
        </group>
      ))}
    </>
  );
}

function Rims({ tier, color }: { tier: Quality; color: string }) {
  const team = useRef<DirectionalLight>(null);
  const tint = useMemo(() => new Color(), []);
  useFrame((_, delta) => {
    if (!team.current) return;
    tint.set(color);
    team.current.color.lerp(tint, Math.min(1, delta * 3));
  });
  return (
    <>
      {/* Light coming off the stage onto shoulders and hair: cool from one side, the bidder's colour from the other. */}
      <directionalLight position={[-9, 4.2, -9]} color={COOL} intensity={0.75} />
      {tier === 'high' && <directionalLight ref={team} position={[10, 3.6, -8]} color={COOL} intensity={0.6} />}
    </>
  );
}

function WallGlow({ color, strikeSeq }: { color: string; strikeSeq: number }) {
  const light = useRef<PointLight>(null);
  const tint = useMemo(() => new Color(), []);
  const lastStrike = useRef(strikeSeq);
  const flash = useRef(0);
  useFrame((_, delta) => {
    if (!light.current) return;
    const dt = Math.min(delta, 0.1);
    if (lastStrike.current !== strikeSeq) {
      lastStrike.current = strikeSeq;
      flash.current = 1;
    }
    flash.current = Math.max(0, flash.current - dt * 2.4);
    // The wall flashes bright gold-tinted light on hammer strike, then settles to the holder tint.
    tint.set(color).lerp(new Color(flash.current > 0.25 ? '#ffe7a3' : '#9fb6ff'), flash.current > 0.25 ? 0.5 : 0.55);
    light.current.color.lerp(tint, Math.min(1, dt * 6));
    light.current.intensity = 90 + flash.current * 240;
  });
  return <pointLight ref={light} position={[0, WALL_CENTRE_Y - 0.4, WALL.z + 1.6]} intensity={90} distance={22} decay={2} color="#9fb6ff" />;
}

/** The follow spot on the delegation that holds the bid, with its shaft of light. */
function FollowSpot({ holderId, color, beams, tableByTeam }: { holderId: string | null; color: string; beams: boolean; tableByTeam: Record<string, TableSpot> }) {
  const light = useRef<SpotLight>(null);
  const shaft = useRef<Mesh>(null);
  const origin = useMemo(() => new Vector3(0, TRUSS.y - 0.5, TRUSS.z + 0.3), []);
  const target = useMemo(() => {
    const o = new Object3D();
    o.position.set(0, 0.9, 4.5);
    return o;
  }, []);
  const tint = useMemo(() => new Color(), []);
  const material = useMemo(() => createBeamMaterial('#fff4e0', 0), []);
  // Unit-length cone along +Z, stretched to reach the table: narrow at the lamp, wide at the floor.
  const cone = useMemo(() => new CylinderGeometry(0.09, 1.5, 1, 32, 1, true).rotateX(-Math.PI / 2), []);
  const aim = useMemo(() => new Vector3(), []);
  const table = holderId ? tableByTeam[holderId] : undefined;

  useEffect(() => {
    if (light.current) light.current.target = target;
  }, [target]);
  useEffect(
    () => () => {
      material.dispose();
      cone.dispose();
    },
    [material, cone],
  );

  useFrame((_, delta) => {
    const k = Math.min(1, delta * 4.5);
    if (table) {
      target.position.x += (table.x - target.position.x) * k;
      target.position.z += (table.z + 0.35 - target.position.z) * k;
    }
    const l = light.current;
    if (l) {
      l.intensity += ((table ? 1500 : 0) - l.intensity) * k;
      tint.set(color).lerp(new Color('#fff1dc'), 0.78);
      l.color.lerp(tint, k);
    }
    material.uniforms.uStrength.value += ((table && beams ? 0.2 : 0) - material.uniforms.uStrength.value) * k;
    const mesh = shaft.current;
    if (mesh) {
      aim.copy(target.position);
      const length = origin.distanceTo(aim);
      mesh.position.copy(origin).lerp(aim, 0.5);
      mesh.lookAt(aim);
      mesh.scale.set(1, 1, length);
      mesh.visible = material.uniforms.uStrength.value > 0.004;
    }
  });

  return (
    <>
      <primitive object={target} />
      <spotLight ref={light} position={origin} angle={0.115} penumbra={0.55} intensity={0} distance={30} decay={2} color="#fff1dc" />
      <mesh ref={shaft} geometry={cone} material={material} renderOrder={6} frustumCulled={false} />
    </>
  );
}

interface LightsProps {
  tier: Quality;
  /** Unit vector towards the strongest light in the photograph, when the asset records one. */
  lightDirection: [number, number, number] | null;
  holderId: string | null;
  /** Colour of the franchise holding the bid (a neutral when nobody does). */
  color: string;
  beams: boolean;
  strikeSeq?: number;
  tableByTeam?: Record<string, TableSpot>;
  mobile?: boolean;
}

export default function HallLights({ tier, lightDirection, holderId, color, beams, strikeSeq = 0, tableByTeam = TABLE_BY_TEAM, mobile = false }: LightsProps) {
  const direction = useMemo(() => {
    if (!lightDirection) return KEY_FALLBACK;
    const v = new Vector3(...lightDirection).normalize();
    // A light near the horizon would throw room-long shadows that a ballroom never shows: lift it.
    if (v.y < 0.55) {
      v.y = 0.55 + (v.y > 0 ? v.y * 0.3 : 0);
      v.normalize();
    }
    return v;
  }, [lightDirection]);
  return (
    <>
      <Key direction={direction} tier={tier} mobile={mobile} />
      <StageWash tier={tier} />
      <Rims tier={tier} color={color} />
      <WallGlow color={color} strikeSeq={strikeSeq} />
      <FollowSpot holderId={holderId} color={color} beams={beams} tableByTeam={tableByTeam} />
    </>
  );
}
