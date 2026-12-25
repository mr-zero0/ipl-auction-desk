'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Color, DoubleSide, Object3D, type InstancedMesh } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { wagonPath } from './flight';
import { runsColor } from './palette';
import type { Playback } from './playback';
import type { WagonShot } from './types';

interface WagonProps {
  shots: WagonShot[];
  playback: RefObject<Playback>;
}

/** Every shot of the innings drawn on the field from the striker, coloured by the runs it made. */
export function Wagon({ shots, playback }: WagonProps) {
  const dots = useRef<InstancedMesh>(null);

  const lines = useMemo(() => {
    if (!shots.length) return null;
    const positions: number[] = [];
    const colors: number[] = [];
    const tint = new Color();
    for (const shot of shots) {
      const path = wagonPath(shot);
      tint.set(runsColor(shot.runs)).multiplyScalar(1.25);
      for (let i = 1; i < path.length; i += 1) {
        positions.push(path[i - 1].x, path[i - 1].y, path[i - 1].z, path[i].x, path[i].y, path[i].z);
        colors.push(tint.r, tint.g, tint.b, tint.r, tint.g, tint.b);
      }
    }
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(positions);
    geometry.setColors(colors);
    const material = new LineMaterial({ vertexColors: true, linewidth: 2.4, worldUnits: false, transparent: true, opacity: 0.95, depthWrite: false });
    const object = new LineSegments2(geometry, material);
    object.frustumCulled = false;
    object.renderOrder = 3;
    return object;
  }, [shots]);

  useEffect(() => () => {
    lines?.geometry.dispose();
    lines?.material.dispose();
  }, [lines]);

  useEffect(() => {
    const mesh = dots.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const tint = new Color();
    shots.forEach((shot, i) => {
      const path = wagonPath(shot);
      const end = path[path.length - 1];
      dummy.position.set(end.x, end.y + 0.02, end.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, tint.set(runsColor(shot.runs)).multiplyScalar(1.25));
    });
    mesh.count = shots.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [shots]);

  // The live delivery takes the eye; the wagon wheel steps back while a ball is in play.
  useFrame((_, delta) => {
    if (!lines) return;
    const busy = playback.current.plan !== null && !playback.current.done;
    lines.material.opacity += ((busy ? 0.45 : 0.95) - lines.material.opacity) * Math.min(1, delta * 5);
  });

  if (!lines) return null;
  return (
    <group>
      <primitive object={lines} />
      <instancedMesh key={shots.length} ref={dots} args={[undefined, undefined, shots.length]} frustumCulled={false} renderOrder={3}>
        <circleGeometry args={[0.6, 20]} />
        <meshBasicMaterial transparent opacity={0.95} depthWrite={false} side={DoubleSide} />
      </instancedMesh>
    </group>
  );
}
