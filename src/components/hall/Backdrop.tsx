'use client';

import { Environment, Lightformer } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { BackSide, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { GroundedSkybox } from 'three/examples/jsm/objects/GroundedSkybox.js';
import { useHdr, useImageTexture, type EnvAsset } from './assets';

/** Image-based lighting from the photographed hall. House lights are dimmed with `intensity`. */
function HdrLighting({ url, intensity, yaw }: { url: string; intensity: number; yaw: number }) {
  const texture = useHdr(url);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const previous = scene.environment;
    const previousIntensity = scene.environmentIntensity;
    scene.environment = texture;
    scene.environmentIntensity = intensity;
    scene.environmentRotation.set(0, yaw, 0);
    return () => {
      scene.environment = previous;
      scene.environmentIntensity = previousIntensity;
      scene.environmentRotation.set(0, 0, 0);
    };
  }, [scene, texture, intensity, yaw]);
  return null;
}

/** Stand-in lighting when no HDR panorama is available: a ceiling of soft panels, like a ballroom. */
function StandInLighting({ intensity, resolution = 256 }: { intensity: number; resolution?: number }) {
  return (
    <Environment resolution={resolution} frames={1} environmentIntensity={intensity}>
      <color attach="background" args={['#0b0d12']} />
      {[-9, -3, 3, 9].map((x) =>
        [-8, 0, 8].map((z) => (
          <Lightformer key={`${x}:${z}`} form="rect" intensity={5} color="#ffe9cc" position={[x, 9, z]} rotation={[Math.PI / 2, 0, 0]} scale={[3.2, 1.6, 1]} />
        )),
      )}
      <Lightformer form="rect" intensity={1.2} color="#8aa0d8" position={[0, 4, -16]} scale={[26, 6, 1]} />
      <Lightformer form="rect" intensity={0.5} color="#c9b08a" position={[-18, 4, 0]} rotation={[0, Math.PI / 2, 0]} scale={[30, 6, 1]} />
      <Lightformer form="rect" intensity={0.5} color="#c9b08a" position={[18, 4, 0]} rotation={[0, -Math.PI / 2, 0]} scale={[30, 6, 1]} />
    </Environment>
  );
}

/**
 * The photographed hall as the visible far field: an equirectangular photograph on a dome whose
 * lower half is flattened into a floor (ground projection), so the photographed floor lies in
 * the plane of the 3D floor.
 */
function PhotoDome({ url, height, radius, yaw, dim, anisotropy, mobile = false }: { url: string; height: number; radius: number; yaw: number; dim: number; anisotropy: number; mobile?: boolean }) {
  const texture = useImageTexture(url);
  const dome = useMemo(() => {
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = mobile ? Math.min(4, anisotropy) : anisotropy;
    texture.needsUpdate = true;
    const sky = new GroundedSkybox(texture, height, radius, mobile ? 48 : 96);
    sky.position.y = height;
    sky.rotation.y = yaw;
    sky.material.fog = false;
    sky.material.color.setScalar(dim);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    return sky;
  }, [texture, height, radius, yaw, dim, anisotropy, mobile]);
  useEffect(
    () => () => {
      dome.geometry.dispose();
      dome.material.dispose();
    },
    [dome],
  );
  return <primitive object={dome} />;
}

/** Stand-in far field when there is no photograph: a dark panelled room with a lit ceiling grid. */
function StandInRoom() {
  return (
    <group>
      <mesh position={[0, 5.5, 2]}>
        <boxGeometry args={[46, 11, 52]} />
        <meshStandardMaterial color="#1a1c22" roughness={0.9} side={BackSide} />
      </mesh>
      {[-12, -4, 4, 12].map((x) =>
        [-10, -2, 6, 14, 22].map((z) => (
          <mesh key={`${x}:${z}`} position={[x, 10.95, z]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[2.4, 1.2]} />
            <meshBasicMaterial color={[2.2, 1.9, 1.5]} />
          </mesh>
        )),
      )}
    </group>
  );
}

interface BackdropProps {
  env: EnvAsset | null;
  backdropUrl: string | null;
  /** 0..1: how much of the house lighting is left on. */
  house: number;
  anisotropy: number;
  mobile?: boolean;
}

export default function Backdrop({ env, backdropUrl, house, anisotropy, mobile = false }: BackdropProps) {
  const exposure = env?.exposure ?? 1;
  return (
    <>
      {!mobile && env?.light ? (
        <HdrLighting url={env.light} intensity={exposure * house} yaw={env.yaw} />
      ) : (
        <StandInLighting intensity={0.62 * house} resolution={mobile ? 128 : 256} />
      )}
      {env && backdropUrl ? (
        <PhotoDome url={backdropUrl} height={env.groundHeight} radius={env.groundRadius} yaw={env.yaw} dim={exposure * house * 0.58} anisotropy={anisotropy} mobile={mobile} />
      ) : (
        <StandInRoom />
      )}
    </>
  );
}
