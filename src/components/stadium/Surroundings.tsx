'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  AdditiveBlending, BackSide, DoubleSide, LatheGeometry, MeshBasicMaterial, Vector2, type Texture,
} from 'three';
import { GroundedSkybox } from 'three/examples/jsm/objects/GroundedSkybox.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { STAND_RADIUS } from './flight';
import { useOwned } from './owned';
import { crowdTexture, floodTexture, glowTexture, nightSkyTexture, roofTexture, screenTexture } from './textures';
import type { EnvAsset } from './useStadiumAssets';

const SEGMENTS = 96;
/** Profile of the bowl, radius and height: front wall, lower tier, boxes, upper tier, back wall. */
const LOWER: [number, number][] = [[STAND_RADIUS, 1.6], [101, 14.6]];
const UPPER: [number, number][] = [[101, 17.5], [121, 29.5]];
const TOWERS = [45, 135, 225, 315].map((deg) => (deg * Math.PI) / 180);
const TOWER_RADIUS = 133;
const TOWER_HEIGHT = 60;

const lathe = (points: [number, number][]) => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), SEGMENTS);

/** The bowl of stands, its roof, the big screens and the floodlight towers, for when no photograph surrounds the ground. */
function Stands({ night, venueName }: { night: boolean; venueName: string | null }) {
  const lowerGeometry = useOwned(() => lathe(LOWER), []);
  const upperGeometry = useOwned(() => lathe(UPPER), []);
  const wallGeometry = useOwned(() => lathe([[STAND_RADIUS, 0], [STAND_RADIUS, 1.6]]), []);
  const boxGeometry = useOwned(() => lathe([[101, 14.6], [101, 17.5]]), []);
  const backGeometry = useOwned(() => lathe([[121, 29.5], [121, 36]]), []);
  const roofGeometry = useOwned(() => lathe([[103, 40], [128, 36.5]]), []);
  const lowerCrowd = useOwned(() => {
    const t = crowdTexture();
    t.repeat.set(9, 1);
    return t;
  }, []);
  const upperCrowd = useOwned(() => {
    const t = crowdTexture();
    t.repeat.set(11, 1);
    t.offset.set(0.37, 0);
    return t;
  }, []);
  const roof = useOwned(() => {
    const t = roofTexture();
    t.repeat.set(48, 1);
    return t;
  }, []);
  const lamps = useOwned(() => floodTexture(night), [night]);
  const glow = useOwned(glowTexture, []);
  const screen = useOwned(() => screenTexture(venueName), [venueName]);
  const lit = night ? 0.5 : 0;

  return (
    <group>
      <mesh geometry={wallGeometry}>
        <meshStandardMaterial color="#1c2536" roughness={0.8} side={DoubleSide} />
      </mesh>
      <mesh geometry={lowerGeometry}>
        <meshStandardMaterial map={lowerCrowd} emissiveMap={lowerCrowd} emissive="#ffffff" emissiveIntensity={lit} roughness={1} side={DoubleSide} />
      </mesh>
      <mesh geometry={boxGeometry}>
        <meshStandardMaterial color="#26344d" emissive="#9fc4ff" emissiveIntensity={night ? 0.9 : 0.08} roughness={0.3} metalness={0.4} side={DoubleSide} />
      </mesh>
      <mesh geometry={upperGeometry}>
        <meshStandardMaterial map={upperCrowd} emissiveMap={upperCrowd} emissive="#ffffff" emissiveIntensity={lit * 0.85} roughness={1} side={DoubleSide} />
      </mesh>
      <mesh geometry={backGeometry}>
        <meshStandardMaterial color="#141b29" roughness={0.9} side={DoubleSide} />
      </mesh>
      <mesh geometry={roofGeometry}>
        <meshStandardMaterial map={roof} color={night ? '#4a5564' : '#ffffff'} roughness={0.6} metalness={0.25} side={DoubleSide} />
      </mesh>

      {/* Big screens: one behind the striker's end for the camera behind the bowler, one square for the side view. */}
      {[{ position: [0, 25.5, -101.5] as const, turn: 0 }, { position: [-101.5, 25.5, 0] as const, turn: Math.PI / 2 }].map(({ position, turn }) => (
        <group key={turn} position={position} rotation={[0, turn, 0]}>
          <mesh position={[0, 0, -0.4]}>
            <boxGeometry args={[31, 16, 0.6]} />
            <meshStandardMaterial color="#0a0d14" roughness={0.6} />
          </mesh>
          <mesh>
            <planeGeometry args={[29.5, 14.75]} />
            <meshBasicMaterial map={screen} color={night ? '#ffffff' : '#c8c8c8'} />
          </mesh>
        </group>
      ))}

      {TOWERS.map((angle) => {
        const x = Math.sin(angle) * TOWER_RADIUS;
        const z = Math.cos(angle) * TOWER_RADIUS;
        return (
          <group key={angle} position={[x, 0, z]} rotation={[0, angle + Math.PI, 0]}>
            <mesh position={[0, TOWER_HEIGHT / 2, 0]}>
              <cylinderGeometry args={[0.7, 1.3, TOWER_HEIGHT, 10]} />
              <meshStandardMaterial color="#8d949e" roughness={0.6} metalness={0.5} />
            </mesh>
            <group position={[0, TOWER_HEIGHT + 3, 0.6]} rotation={[0.38, 0, 0]}>
              <mesh position={[0, 0, -0.35]}>
                <boxGeometry args={[15, 10.5, 0.6]} />
                <meshStandardMaterial color="#2a303a" roughness={0.7} metalness={0.4} />
              </mesh>
              <mesh>
                <planeGeometry args={[14.4, 10]} />
                <meshBasicMaterial map={lamps} color={night ? [5, 5.4, 6] : [0.75, 0.75, 0.75]} toneMapped={false} />
              </mesh>
              {night && (
                <sprite scale={[70, 70, 1]} position={[0, 0, 1]}>
                  <spriteMaterial map={glow} color="#bcd2ff" blending={AdditiveBlending} transparent opacity={0.55} depthWrite={false} />
                </sprite>
              )}
            </group>
          </group>
        );
      })}

      {/* The city beyond the ground, seen from the top view. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]}>
        <ringGeometry args={[STAND_RADIUS, 1400, 64]} />
        <meshStandardMaterial color={night ? '#0b0f17' : '#565f68'} roughness={1} />
      </mesh>
    </group>
  );
}

function DaySky({ sun, reducedMotion }: { sun: [number, number, number]; reducedMotion: boolean }) {
  const sky = useOwned(() => {
    const object = new Sky();
    object.scale.setScalar(2400);
    const { material } = object;
    material.uniforms.skyGain = { value: 0.62 };
    material.fragmentShader = material.fragmentShader
      .replace('void main() {', 'uniform float skyGain;\nvoid main() {')
      .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyGain, 1.0 );');
    material.uniforms.turbidity.value = 3.2;
    material.uniforms.rayleigh.value = 1.25;
    material.uniforms.mieCoefficient.value = 0.004;
    material.uniforms.mieDirectionalG.value = 0.82;
    material.uniforms.cloudCoverage.value = 0.38;
    material.uniforms.cloudDensity.value = 0.5;
    material.uniforms.cloudElevation.value = 0.55;
    object.renderOrder = -10;
    return { object, dispose: () => { object.geometry.dispose(); material.dispose(); } };
  }, []);

  useEffect(() => {
    sky.object.material.uniforms.sunPosition.value.set(sun[0], sun[1], sun[2]);
  }, [sky, sun]);

  useFrame(({ clock }) => {
    // Clouds drift; a visitor who asked for less motion gets a still sky.
    sky.object.material.uniforms.time.value = reducedMotion ? 40 : 40 + clock.elapsedTime;
  });

  return <primitive object={sky.object} />;
}

function NightSky() {
  const texture = useOwned(nightSkyTexture, []);
  return (
    <mesh renderOrder={-10}>
      <sphereGeometry args={[1500, 24, 16]} />
      <meshBasicMaterial map={texture} side={BackSide} depthWrite={false} fog={false} />
    </mesh>
  );
}

/** The photographed stadium: image-based light from the HDR, the picture itself as the surroundings. */
function Photograph({ env, light, backdrop }: { env: EnvAsset; light: Texture | null; backdrop: Texture | null }) {
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    if (!light) return undefined;
    const before = { environment: scene.environment, intensity: scene.environmentIntensity, turn: scene.environmentRotation.y };
    scene.environment = light;
    scene.environmentIntensity = env.exposure;
    scene.environmentRotation.y = env.rotation;
    return () => {
      scene.environment = before.environment;
      scene.environmentIntensity = before.intensity;
      scene.environmentRotation.y = before.turn;
    };
  }, [scene, light, env.exposure, env.rotation]);

  // Without ground projection the photograph is a sky at infinity.
  useEffect(() => {
    if (!backdrop || env.ground) return undefined;
    const before = { background: scene.background, intensity: scene.backgroundIntensity, turn: scene.backgroundRotation.y };
    scene.background = backdrop;
    scene.backgroundIntensity = env.exposure;
    scene.backgroundRotation.y = env.rotation;
    return () => {
      scene.background = before.background;
      scene.backgroundIntensity = before.intensity;
      scene.backgroundRotation.y = before.turn;
    };
  }, [scene, backdrop, env.ground, env.exposure, env.rotation]);

  const dome = useMemo(() => {
    if (!backdrop || !env.ground) return null;
    const object = new GroundedSkybox(backdrop, env.ground.height, env.ground.radius, 96);
    object.position.y = env.ground.height - 0.03;
    object.rotation.y = env.rotation;
    object.renderOrder = -10;
    if (object.material instanceof MeshBasicMaterial) object.material.color.setScalar(env.exposure);
    return object;
  }, [backdrop, env.ground, env.rotation, env.exposure]);

  useEffect(() => () => {
    dome?.geometry.dispose();
    if (dome?.material instanceof MeshBasicMaterial) dome.material.dispose();
  }, [dome]);

  return dome ? <primitive object={dome} /> : null;
}

interface SurroundingsProps {
  /** The photographed stadium, when the manifest has one for this time of day. */
  env: EnvAsset | null;
  light: Texture | null;
  backdrop: Texture | null;
  night: boolean;
  venueName: string | null;
  sun: [number, number, number];
  reducedMotion: boolean;
}

export function Surroundings({ env, light, backdrop, night, venueName, sun, reducedMotion }: SurroundingsProps) {
  const photographic = env !== null && backdrop !== null;
  const far = 190;

  return (
    <>
      {photographic && env ? (
        <Photograph env={env} light={light} backdrop={backdrop} />
      ) : (
        <>
          {night ? <NightSky /> : <DaySky sun={sun} reducedMotion={reducedMotion} />}
          <Stands night={night} venueName={venueName} />
          <fog attach="fog" args={[night ? '#0a0f1c' : '#c3d0de', 260, night ? 900 : 1500]} />
        </>
      )}

      {night ? (
        <>
          <hemisphereLight args={['#33415f', '#0b1209', photographic ? 0.25 : 0.7]} />
          {TOWERS.map((angle, i) => (
            <directionalLight
              key={angle}
              position={[Math.sin(angle) * far, 95, Math.cos(angle) * far]}
              intensity={photographic ? 0.9 : 1.55}
              color="#eaf1ff"
              castShadow={i === 0}
              shadow-mapSize={[1024, 1024]}
              shadow-camera-left={-17}
              shadow-camera-right={17}
              shadow-camera-top={17}
              shadow-camera-bottom={-17}
              shadow-camera-near={60}
              shadow-camera-far={420}
              shadow-bias={-0.0004}
            />
          ))}
        </>
      ) : (
        <>
          <hemisphereLight args={['#cfe0ff', '#4f6a3a', photographic ? 0.35 : 1.25]} />
          <directionalLight
            position={[sun[0] * far, sun[1] * far, sun[2] * far]}
            intensity={photographic ? 2.2 : 3.7}
            color="#fff3df"
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-camera-left={-17}
            shadow-camera-right={17}
            shadow-camera-top={17}
            shadow-camera-bottom={-17}
            shadow-camera-near={60}
            shadow-camera-far={420}
            shadow-bias={-0.0004}
          />
        </>
      )}
    </>
  );
}
