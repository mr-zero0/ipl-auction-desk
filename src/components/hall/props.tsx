'use client';

import { useEffect, useMemo } from 'react';
import { Box3, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three';
import { useGLB, type PropAsset } from './assets';

/** How a downloaded model is fitted into the scene: scaled to a real size and stood on its base. */
export interface PropFit {
  /** Scale the model so that its height is this many metres (takes precedence over width). */
  height?: number;
  /** Scale the model so that its widest horizontal side is this many metres. */
  width?: number;
  /** Turn the model about Y so that its front looks down -Z (towards the stage). */
  yaw?: number;
}

const _box = new Box3();
const _size = new Vector3();
const _centre = new Vector3();

/** Matrix that scales the model to the requested size, turns it and puts its base centre on the origin. */
function fitMatrix(root: Object3D, fit: PropFit): Matrix4 {
  root.updateMatrixWorld(true);
  _box.setFromObject(root);
  _box.getSize(_size);
  _box.getCenter(_centre);
  const scale = fit.height ? fit.height / Math.max(_size.y, 1e-6) : fit.width ? fit.width / Math.max(_size.x, _size.z, 1e-6) : 1;
  const toBase = new Matrix4().makeTranslation(-_centre.x, -_box.min.y, -_centre.z);
  const turn = new Matrix4().makeRotationY(fit.yaw ?? 0);
  return new Matrix4().makeScale(scale, scale, scale).multiply(turn).multiply(toBase);
}

interface InstancedPropProps {
  asset: PropAsset;
  fit: PropFit;
  /** One matrix per copy (position and heading in the room). */
  placements: Matrix4[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Adjust the model's materials once (for example to tone a colour down). */
  tune?: (material: Material) => void;
}

/** Many copies of one downloaded model, drawn with one instanced draw call per mesh of the model. */
export function InstancedProp({ asset, fit, placements, castShadow = true, receiveShadow = true, tune }: InstancedPropProps) {
  const gltf = useGLB(asset.url);
  const meshes = useMemo(() => {
    const base = fitMatrix(gltf.scene, fit);
    const out: InstancedMesh[] = [];
    const matrix = new Matrix4();
    gltf.scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      if (tune) materials.forEach(tune);
      const inst = new InstancedMesh(node.geometry, node.material, placements.length);
      const local = new Matrix4().multiplyMatrices(base, node.matrixWorld);
      placements.forEach((placement, i) => {
        matrix.multiplyMatrices(placement, local);
        inst.setMatrixAt(i, matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      inst.computeBoundingSphere();
      out.push(inst);
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fit and tune are static per call site
  }, [gltf, placements, castShadow, receiveShadow]);

  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  return (
    <>
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}

interface PropModelProps {
  asset: PropAsset;
  fit: PropFit;
  position?: [number, number, number];
  rotation?: [number, number, number];
  castShadow?: boolean;
}

/** A single copy of a downloaded model. */
export function PropModel({ asset, fit, position, rotation, castShadow = true }: PropModelProps) {
  const gltf = useGLB(asset.url);
  const object = useMemo(() => {
    const copy = gltf.scene.clone(true);
    copy.applyMatrix4(fitMatrix(gltf.scene, fit));
    copy.traverse((node) => {
      if (node instanceof Mesh) {
        node.castShadow = castShadow;
        node.receiveShadow = true;
      }
    });
    return copy;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fit is static per call site
  }, [gltf, castShadow]);
  return (
    <group position={position} rotation={rotation}>
      <primitive object={object} />
    </group>
  );
}

const _q = new Quaternion();
const _one = new Vector3(1, 1, 1);
const _up = new Vector3(0, 1, 0);

/** Placement matrix: stand at (x, y, z) turned by `heading` about Y. */
export function placeAt(x: number, y: number, z: number, heading = 0): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), _q.setFromAxisAngle(_up, heading).clone(), _one);
}
