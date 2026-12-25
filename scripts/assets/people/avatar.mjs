// Build one shippable avatar GLB from a Rocketbox FBX and its TGA textures.
//
//   FBX --FBX2glTF--> raw.glb (skinned mesh, 80 "Bip01 ..." joints, placeholder textures)
//   + TGA textures --> WebP (colour, normal, roughness from the specular map, RGBA cards)
//   --> Y-up metric mesh under an identity node, quantised + meshopt-compressed GLB.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, sortPrimitiveWeights, transformPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { ensureDir, exists, fileBytes, run, tools } from '../lib.mjs';
import { cardTexture, colourTexture, finishMask, normalTexture, rasteriseUvMask, roughnessTexture } from './textures.mjs';

export const AVATAR_DEFAULTS = {
  colourSize: 1024,
  colourQuality: 82,
  bodyNormalSize: 1024,
  headNormalSize: 1024,
  normalQuality: 80,
  roughSize: 512,
  roughQuality: 80,
  hairMaxSize: 1024,
  hairQuality: 82,
  hairAlphaQuality: 90,
  // Blended, as the library's own Unity importer sets it ("Fade"): the cards carry soft strand tips
  // and eyelashes that an alpha test turns into speckle.
  hairAlphaMode: 'BLEND',
  hairAlphaCutoff: 0.4,
  hairAlphaGain: 1,
  hairRoughness: 0.66,
  normalFlipGreen: false,
  // Hair cards get normals that point away from the skull (blended with the card's own face normal),
  // so a head of hair shades as one volume instead of as separate planes.
  hairNormalRadial: 0.7,
  // roughness = clamp(base - gain * specular, min, max)
  headRough: { base: 0.74, gain: 1.1, min: 0.36, max: 0.8 },
  bodyRough: { base: 0.92, gain: 1.5, min: 0.32, max: 0.95 },
  eyeRoughness: 0.12,
  handRoughness: 0.6,
};

/** Node names the way three.js binds them (PropertyBinding.sanitizeNodeName): "Bip01 L Hand" -> "Bip01_L_Hand". */
export const sanitise = (name) => name.replace(/\s/g, '_').replace(/[[\].:/]/g, '');

let ioPromise = null;
export function gltfIO() {
  if (!ioPromise) {
    ioPromise = (async () => {
      await MeshoptEncoder.ready;
      await MeshoptDecoder.ready;
      return new NodeIO()
        .registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
        .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
    })();
  }
  return ioPromise;
}

/** FBX -> GLB through FBX2glTF (cached in the work folder). */
export async function convertFbx(fbx, outBase, extraArgs = []) {
  const glb = `${outBase}.glb`;
  if ((await exists(glb)) && (await fsp.stat(glb)).mtimeMs >= (await fsp.stat(fbx)).mtimeMs) return glb;
  await ensureDir(path.dirname(outBase));
  const tmp = await ensureDir(path.join(path.dirname(outBase), 'fbx-tmp'));
  await run(tools.fbx2gltf, ['--binary', '--fbx-temp-dir', tmp, ...extraArgs, '--input', fbx, '--output', outBase]);
  if (!(await exists(glb))) throw new Error(`FBX2glTF produced no ${glb}`);
  return glb;
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/** Inverse of a rigid-plus-uniform-scale matrix is enough here, but a general inverse is safer. */
function invert(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) throw new Error('singular matrix');
  const d = 1 / det;
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * d, (a02 * b10 - a01 * b11 - a03 * b09) * d, (a31 * b05 - a32 * b04 + a33 * b03) * d, (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d, (a00 * b11 - a02 * b08 + a03 * b07) * d, (a32 * b02 - a30 * b05 - a33 * b01) * d, (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d, (a01 * b08 - a00 * b10 - a03 * b06) * d, (a30 * b04 - a31 * b02 + a33 * b00) * d, (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d, (a00 * b09 - a01 * b07 + a02 * b06) * d, (a31 * b01 - a30 * b03 - a32 * b00) * d, (a20 * b03 - a21 * b01 + a22 * b00) * d,
  ];
}

/** Triangles of a primitive whose three corners are mostly driven by the joints in `jointSet`. */
function trianglePicker(prim, jointSet) {
  const joints = prim.getAttribute('JOINTS_0');
  const weights = prim.getAttribute('WEIGHTS_0');
  const indices = prim.getIndices().getArray();
  const count = joints.getCount();
  const share = new Float32Array(count);
  const j = [0, 0, 0, 0];
  const w = [0, 0, 0, 0];
  for (let i = 0; i < count; i += 1) {
    joints.getElement(i, j);
    weights.getElement(i, w);
    let sum = 0;
    let total = 0;
    for (let k = 0; k < 4; k += 1) {
      total += w[k];
      if (jointSet.has(j[k])) sum += w[k];
    }
    share[i] = total > 0 ? sum / total : 0;
  }
  return (t) => share[indices[t * 3]] >= 0.5 && share[indices[t * 3 + 1]] >= 0.5 && share[indices[t * 3 + 2]] >= 0.5;
}

/**
 * Hair and eyelash cards are authored for a two-sided shader that never flips normals: their vertex
 * normals are bent freely and the triangle winding is arbitrary. three.js flips the normal of a
 * back-facing fragment, so a card whose winding disagrees with its normals is shaded from behind
 * (a washed-out grey sheen). Wind every triangle so that its front faces away from the skull, and
 * rebuild the normals from the geometry, blended towards the radial direction.
 */
function rebuildCardNormals(prim, centre, radialShare) {
  const pos = prim.getAttribute('POSITION');
  const indices = prim.getIndices();
  const idx = indices.getArray().slice();
  const count = pos.getCount();
  const radial = new Float32Array(count * 3);
  const p = [0, 0, 0];
  for (let i = 0; i < count; i += 1) {
    pos.getElement(i, p);
    const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    radial.set([d[0] / len, d[1] / len, d[2] / len], i * 3);
  }
  const accum = new Float32Array(count * 3);
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const c = [0, 0, 0];
  let flipped = 0;
  for (let t = 0; t < idx.length; t += 3) {
    pos.getElement(idx[t], a);
    pos.getElement(idx[t + 1], b);
    pos.getElement(idx[t + 2], c);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; // length = 2 x area
    let out = 0;
    for (let k = 0; k < 3; k += 1) {
      const v = idx[t + k] * 3;
      out += g[0] * radial[v] + g[1] * radial[v + 1] + g[2] * radial[v + 2];
    }
    if (out < 0) {
      const swap = idx[t + 1];
      idx[t + 1] = idx[t + 2];
      idx[t + 2] = swap;
      g[0] = -g[0];
      g[1] = -g[1];
      g[2] = -g[2];
      flipped += 1;
    }
    for (let k = 0; k < 3; k += 1) {
      const v = idx[t + k] * 3;
      accum[v] += g[0];
      accum[v + 1] += g[1];
      accum[v + 2] += g[2];
    }
  }
  const normal = prim.getAttribute('NORMAL');
  for (let i = 0; i < count; i += 1) {
    const gl = Math.hypot(accum[i * 3], accum[i * 3 + 1], accum[i * 3 + 2]) || 1;
    const n = [0, 1, 2].map((k) => radialShare * radial[i * 3 + k] + (1 - radialShare) * (accum[i * 3 + k] / gl));
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    normal.setElement(i, [n[0] / len, n[1] / len, n[2] / len]);
  }
  indices.setArray(idx);
  return flipped;
}

async function jointMask(prim, jointNames, pattern, size) {
  const set = new Set();
  jointNames.forEach((name, i) => {
    if (pattern.test(name)) set.add(i);
  });
  const pick = trianglePicker(prim, set);
  const mask = rasteriseUvMask({ uv: prim.getAttribute('TEXCOORD_0').getArray(), indices: prim.getIndices().getArray(), size, pick, grow: 2, blur: 1.2 });
  let covered = 0;
  for (const v of mask.mask) if (v) covered += 1;
  return { mask: await finishMask(mask), covered: covered / (size * size) };
}

/**
 * Rest pose of the skeleton (Bip01 and every skin joint), keyed by sanitised node name:
 * { parent, t, r, world } with local translation / rotation and the joint's world position.
 */
export function collectRest(doc) {
  const root = doc.getRoot();
  const joints = new Set(root.listSkins()[0].listJoints());
  const rest = {};
  for (const node of root.listNodes()) {
    const name = sanitise(node.getName());
    if (!joints.has(node) && name !== 'Bip01') continue;
    const parent = node.getParentNode();
    const wm = node.getWorldMatrix();
    rest[name] = {
      parent: parent ? sanitise(parent.getName()) : null,
      t: Array.from(node.getTranslation()),
      r: Array.from(node.getRotation()),
      world: [wm[12], wm[13], wm[14]],
    };
  }
  return rest;
}

/** Rest pose of an avatar GLB on disk (FBX2glTF output or a shipped avatar). */
export async function restOfGlb(file) {
  const io = await gltfIO();
  return collectRest(await io.read(file));
}

/**
 * Read a written avatar back the way a viewer would (meshopt decoded, quantisation undone) and check
 * the skin: every vertex has weights that sum to one and joint indices inside the skin.
 */
export async function checkSkin(file) {
  const io = await gltfIO();
  const doc = await io.read(file);
  const skin = doc.getRoot().listSkins()[0];
  const jointCount = skin.listJoints().length;
  let vertices = 0;
  let bad = 0;
  let worstSum = 0;
  const j = [0, 0, 0, 0];
  const w = [0, 0, 0, 0];
  for (const prim of doc.getRoot().listMeshes()[0].listPrimitives()) {
    const joints = prim.getAttribute('JOINTS_0');
    const weights = prim.getAttribute('WEIGHTS_0');
    for (let i = 0; i < joints.getCount(); i += 1) {
      joints.getElement(i, j);
      weights.getElement(i, w);
      const sum = w[0] + w[1] + w[2] + w[3];
      const ok = Number.isFinite(sum) && Math.abs(sum - 1) < 0.02 && j.every((v, k) => w[k] === 0 || (v >= 0 && v < jointCount));
      if (!ok) bad += 1;
      worstSum = Math.max(worstSum, Math.abs(sum - 1));
      vertices += 1;
    }
  }
  return { vertices, joints: jointCount, badVertices: bad, worstWeightSumError: +worstSum.toFixed(4) };
}

/**
 * @param avatar  { id, name, tex, gender, style, glasses? } (see config.mjs)
 * @param dirs    { srcDir, workDir, outFile }
 * @returns       facts for the index: height, triangles, bytes, joint names, rest pose ...
 */
export async function buildAvatar(avatar, { srcDir, workDir, outFile }, overrides = {}) {
  const o = { ...AVATAR_DEFAULTS, ...overrides };
  const io = await gltfIO();
  const rawGlb = await convertFbx(path.join(srcDir, `${avatar.name}.fbx`), path.join(workDir, 'raw'));
  const doc = await io.read(rawGlb);
  const root = doc.getRoot();
  for (const anim of root.listAnimations()) anim.dispose();
  // Ship the names three.js will bind animation tracks to, so that no tool has to guess the mapping.
  for (const node of root.listNodes()) node.setName(sanitise(node.getName()));

  const skin = root.listSkins()[0];
  if (!skin || root.listSkins().length !== 1) throw new Error(`${avatar.name}: expected exactly one skin`);
  const joints = skin.listJoints();
  const jointNames = joints.map((n) => n.getName());

  const meshNode = root.listNodes().find((n) => n.getMesh());
  const mesh = meshNode.getMesh();

  // Helper nodes that are neither joints nor ancestors of joints (Bip01 Footsteps) are dead weight.
  const keep = new Set([meshNode]);
  for (const joint of joints) {
    for (let n = joint; n && n.propertyType === 'Node'; n = n.getParentNode()) keep.add(n);
  }
  for (const node of root.listNodes()) {
    if (!keep.has(node)) node.dispose();
  }

  // Bake the mesh node's transform (FBX Z-up -> glTF Y-up) into the vertices, so that the mesh sits
  // under an identity node in metres. Inverse bind matrices absorb the inverse.
  const world = meshNode.getWorldMatrix();
  const worldInverse = invert(world);
  for (const prim of mesh.listPrimitives()) {
    transformPrimitive(prim, world);
    prim.setAttribute('COLOR_0', null); // white vertex colours in some exports; three.js would multiply them in
    sortPrimitiveWeights(prim, 4);
  }
  const ibm = skin.getInverseBindMatrices();
  const m = new Array(16);
  for (let i = 0; i < ibm.getCount(); i += 1) {
    ibm.getElement(i, m);
    ibm.setElement(i, multiply(m, worldInverse));
  }
  meshNode.setMatrix(IDENTITY);
  meshNode.setName('Avatar');
  mesh.setName(avatar.id);

  // Measurements in the bind pose.
  let minY = Infinity;
  let maxY = -Infinity;
  let triangles = 0;
  const byMaterial = {};
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const mn = pos.getMin([]);
    const mx = pos.getMax([]);
    const role = prim.getMaterial().getName().replace(/^[a-z]\d+_/i, '');
    byMaterial[role] = prim;
    if (role === 'body' || role === 'head') {
      minY = Math.min(minY, mn[1]);
      maxY = Math.max(maxY, mx[1]);
    }
    triangles += prim.getIndices().getCount() / 3;
  }
  for (const role of ['body', 'head']) {
    if (!byMaterial[role]) throw new Error(`${avatar.name}: no "${role}" material (found ${Object.keys(byMaterial).join(', ')})`);
  }

  const tga = (suffix) => path.join(srcDir, `${avatar.tex}_${suffix}.tga`);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const texture = (name, buffer) => doc.createTexture(name).setImage(buffer).setMimeType('image/webp');
  const textureBytes = {};
  const note = (name, buffer) => {
    textureBytes[name] = buffer.length;
    return buffer;
  };

  // --- body
  {
    const prim = byMaterial.body;
    const mat = prim.getMaterial();
    const hands = await jointMask(prim, jointNames, /^Bip01_[LR]_(Hand|Finger)/, o.roughSize);
    const colour = note('bodyColour', await colourTexture(workDir, 'body-colour', tga('body_color'), { size: o.colourSize, quality: o.colourQuality }));
    const normal = note('bodyNormal', await normalTexture(workDir, 'body-normal', tga('body_normal'), { size: o.bodyNormalSize, quality: o.normalQuality, flipGreen: o.normalFlipGreen }));
    const rough = note('bodyRough', await roughnessTexture(workDir, 'body-rough', tga('body_specular'), {
      size: o.roughSize, quality: o.roughQuality, ...o.bodyRough,
      masks: [{ mask: hands.mask, value: o.handRoughness }], maskKey: `hands:${hands.covered.toFixed(5)}:${o.handRoughness}`,
    }));
    mat.setName('body')
      .setExtras({})
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(texture('body_colour', colour))
      .setNormalTexture(texture('body_normal', normal))
      .setMetallicRoughnessTexture(texture('body_roughness', rough))
      .setMetallicFactor(0)
      .setRoughnessFactor(1)
      .setAlphaMode('OPAQUE')
      .setDoubleSided(false);
  }

  // --- head
  {
    const prim = byMaterial.head;
    const mat = prim.getMaterial();
    const eyes = await jointMask(prim, jointNames, /^Bip01_[LR]Eye$/, o.roughSize);
    const colour = note('headColour', await colourTexture(workDir, 'head-colour', tga('head_color'), { size: o.colourSize, quality: o.colourQuality }));
    const normal = note('headNormal', await normalTexture(workDir, 'head-normal', tga('head_normal'), { size: o.headNormalSize, quality: o.normalQuality, flipGreen: o.normalFlipGreen }));
    const rough = note('headRough', await roughnessTexture(workDir, 'head-rough', tga('head_specular'), {
      size: o.roughSize, quality: o.roughQuality, ...o.headRough,
      masks: [{ mask: eyes.mask, value: o.eyeRoughness }], maskKey: `eyes:${eyes.covered.toFixed(5)}:${o.eyeRoughness}`,
    }));
    mat.setName('head')
      .setExtras({})
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(texture('head_colour', colour))
      .setNormalTexture(texture('head_normal', normal))
      .setMetallicRoughnessTexture(texture('head_roughness', rough))
      .setMetallicFactor(0)
      .setRoughnessFactor(1)
      .setAlphaMode('OPAQUE')
      .setDoubleSided(false);
  }

  // --- hair and eyelash cards
  if (byMaterial.opacity) {
    const mat = byMaterial.opacity.getMaterial();
    const headJoint = joints.find((j) => j.getName() === 'Bip01_Head');
    const hw = headJoint.getWorldMatrix();
    rebuildCardNormals(byMaterial.opacity, [hw[12], hw[13] + 0.085, hw[14] + 0.01], o.hairNormalRadial);
    const colour = note('hair', await cardTexture(workDir, 'hair', tga('opacity_color'), {
      maxSize: o.hairMaxSize, quality: o.hairQuality, alphaQuality: o.hairAlphaQuality, alphaGain: o.hairAlphaGain,
    }));
    mat.setName('hair')
      .setExtras({})
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(texture('hair_colour', colour))
      .setNormalTexture(null)
      .setMetallicFactor(0)
      .setRoughnessFactor(o.hairRoughness)
      .setAlphaMode(o.hairAlphaMode)
      .setDoubleSided(true);
    if (o.hairAlphaMode === 'MASK') mat.setAlphaCutoff(o.hairAlphaCutoff);
  }

  // --- spectacles: opaque frame, lenses cut out (alpha-tested, so depth-based post effects stay correct)
  if (byMaterial.glasses) {
    const mat = byMaterial.glasses.getMaterial();
    const colour = note('glasses', await cardTexture(workDir, 'glasses', tga('glasses_opacity_color'), { maxSize: 512, quality: 85, alphaQuality: 100, alphaGain: 1, bleed: 8 }));
    const normal = note('glassesNormal', await normalTexture(workDir, 'glasses-normal', tga('glasses_normal'), { size: 512, quality: 85 }));
    mat.setName('glasses')
      .setExtras({})
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(texture('glasses_colour', colour))
      .setNormalTexture(texture('glasses_normal', normal))
      .setMetallicFactor(0)
      .setRoughnessFactor(0.3)
      .setAlphaMode('MASK')
      .setAlphaCutoff(0.5)
      .setDoubleSided(true);
  }

  const rest = collectRest(doc);

  await doc.transform(dedup(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await ensureDir(path.dirname(outFile));
  await io.write(outFile, doc);
  const skinCheck = await checkSkin(outFile);

  return {
    id: avatar.id,
    file: outFile,
    bytes: await fileBytes(outFile),
    triangles,
    height: +(maxY - minY).toFixed(3),
    floorY: +minY.toFixed(4),
    hipHeight: +rest.Bip01.world[1].toFixed(4),
    eyeHeight: rest.Bip01_LEye ? +rest.Bip01_LEye.world[1].toFixed(4) : null,
    skinCheck,
    jointNames,
    rest,
    materials: Object.keys(byMaterial),
    textureBytes,
  };
}
