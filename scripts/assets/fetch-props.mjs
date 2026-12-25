// Furniture and set models (asset class "props").
//
//   node --use-system-ca scripts/assets/fetch-props.mjs [--only chair,laptop]
//
// Every prop is written to public/assets/props/<id>.glb as:
//   metres, +Y up, origin on the floor at the centre of the footprint, front facing +Z,
//   at most 30k triangles, WebP textures of at most 1024 px, EXT_meshopt_compression.
//   Positions and UVs stay float32 (meshopt "filter" mode, no quantisation), so a mesh can be
//   instanced straight from its geometry; only normals are packed (octahedral, 8 bit).
//
// Sources are tried best first. A source that is blocked on this network (web filter, login)
// is recorded in blocked[] and the next one is tried, so the same script upgrades the asset on
// an open network. Two ways to fill a gap by hand, no code change needed:
//   1. Save the raw download as .assets-cache/props/dropin/<id>.(glb|gltf|zip|fbx|obj) and re-run.
//      An optional <id>.json next to it may hold { "source": { name, url, author, licence,
//      licenceUrl, attribution }, "description", "up": "y"|"z", "rotateY": deg, "metres": n,
//      "axis": "x"|"y"|"z"|"max" }; without it the model recommended in this script is assumed.
//   2. Put SKETCHFAB_TOKEN=<your API token> into the environment: the recommended Sketchfab
//      models are then fetched through the official download API.
// A raw model saved straight to public/assets/props/<id>.glb is moved into the drop-in folder
// and processed the same way.
//
// Downloads are untrusted data: they stay in .assets-cache/props/, are parsed, never executed.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, getBounds, listTextureSlots, prune, reorder, simplify, weld } from '@gltf-transform/functions';
import { unzipSync } from 'fflate';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import {
  BlockedError, CACHE, USER_AGENT, download, ensureDir, exists, fetchJson, fileBytes, mb, publicDir,
  rel, run, slug, tools, writeIndex,
} from './lib.mjs';

const CLS = 'props';
const TRI_BUDGET = 30_000;
const TEX_MAX = 1024;
const SIZE_BUDGET = 20e6;
const CACHE_DIR = path.join(CACHE, CLS);
const DROPIN_DIR = path.join(CACHE_DIR, 'dropin');
const RAW = 'https://raw.githubusercontent.com';

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? null : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : '1';
};
const ONLY = flag('only') ? new Set(flag('only').split(',').map((s) => s.trim())) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (v, d = 3) => Number(v.toFixed(d));
const QUIET = new Logger(Logger.Verbosity.WARN);

// ---------------------------------------------------------------------------------------------
// Network

/** download() with retries for transient failures. A refusal (403, login, filter page) is not retried. */
async function grab(url, name, { tries = 3, timeoutMs = 300_000 } = {}) {
  let last;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      return await download(url, { cls: CLS, name, timeoutMs });
    } catch (err) {
      last = err;
      const transient = err instanceof BlockedError ? /^network error/.test(err.evidence) : /HTTP 5\d\d|Empty response|terminated|aborted|socket|ECONN/i.test(err.message);
      if (!transient) throw err;
      await sleep(2000 * attempt);
    }
  }
  throw last;
}

/** Fetch [[url, relativePath], ...] into .assets-cache/props/<sub>/. The first file goes alone, so a block shows at once. */
async function fetchSet(sub, files) {
  const out = {};
  const one = async ([url, relPath]) => {
    out[relPath] = await grab(url, `${sub}/${relPath}`);
  };
  await one(files[0]);
  const rest = files.slice(1);
  await Promise.all([0, 1, 2].map(async () => {
    while (rest.length) await one(rest.shift());
  }));
  return out;
}

/** One cheap request that tells whether a catalogue answers here. Returns null when it does. */
async function probe(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
    const body = (await res.text().catch(() => '')).slice(0, 4000);
    if (res.ok) return null;
    const what = /access denied/i.test(body) ? ' "Access Denied" web filter page' : /just a moment|cf-chl|challenge/i.test(body) ? ' browser challenge page (no plain HTTP client admitted)' : '';
    return `HTTP ${res.status}${what}`;
  } catch (err) {
    return `network error: ${err?.cause?.code || err?.cause?.message || err.message}`;
  }
}

// ---------------------------------------------------------------------------------------------
// Small linear algebra (column-major 4x4, as in glTF)

const cs = (deg) => {
  const r = (deg * Math.PI) / 180;
  const snap = (v) => (Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v);
  return [snap(Math.cos(r)), snap(Math.sin(r))];
};
const M = {
  mul(...ms) {
    return ms.reduce((a, b) => {
      const o = new Array(16);
      for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    });
  },
  scale: (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
  move: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  rotX: (deg) => { const [c, s] = cs(deg); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
  rotY: (deg) => { const [c, s] = cs(deg); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
  rotZ: (deg) => { const [c, s] = cs(deg); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
};

// ---------------------------------------------------------------------------------------------
// Triangle soups: { part, material, pos, nor, tan, uv, col, idx }. Every source (glTF, FBX, OBJ) is
// flattened into soups in model space, edited there, and written back as a fresh node tree.

function applyMatrix(soups, a) {
  const c00 = a[5] * a[10] - a[9] * a[6], c01 = -(a[1] * a[10] - a[9] * a[2]), c02 = a[1] * a[6] - a[5] * a[2];
  const c10 = -(a[4] * a[10] - a[8] * a[6]), c11 = a[0] * a[10] - a[8] * a[2], c12 = -(a[0] * a[6] - a[4] * a[2]);
  const c20 = a[4] * a[9] - a[8] * a[5], c21 = -(a[0] * a[9] - a[8] * a[1]), c22 = a[0] * a[5] - a[4] * a[1];
  const det = a[0] * c00 + a[4] * c01 + a[8] * c02;
  const sign = det < 0 ? -1 : 1;
  for (const s of soups) {
    const p = s.pos;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      p[i] = a[0] * x + a[4] * y + a[8] * z + a[12];
      p[i + 1] = a[1] * x + a[5] * y + a[9] * z + a[13];
      p[i + 2] = a[2] * x + a[6] * y + a[10] * z + a[14];
    }
    const n = s.nor;
    if (n) {
      for (let i = 0; i < n.length; i += 3) {
        const x = n[i], y = n[i + 1], z = n[i + 2];
        let nx = sign * (c00 * x + c01 * y + c02 * z), ny = sign * (c10 * x + c11 * y + c12 * z), nz = sign * (c20 * x + c21 * y + c22 * z);
        const l = Math.hypot(nx, ny, nz) || 1;
        n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
      }
    }
    const tg = s.tan;
    if (tg) {
      for (let i = 0; i < tg.length; i += 4) {
        const x = tg[i], y = tg[i + 1], z = tg[i + 2];
        const tx = a[0] * x + a[4] * y + a[8] * z, ty = a[1] * x + a[5] * y + a[9] * z, tz = a[2] * x + a[6] * y + a[10] * z;
        const l = Math.hypot(tx, ty, tz) || 1;
        tg[i] = tx / l; tg[i + 1] = ty / l; tg[i + 2] = tz / l; tg[i + 3] *= sign;
      }
    }
    if (det < 0) for (let i = 0; i < s.idx.length; i += 3) { const t = s.idx[i + 1]; s.idx[i + 1] = s.idx[i + 2]; s.idx[i + 2] = t; }
  }
  return soups;
}

function bounds(soups) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const s of soups) for (const i of s.idx) for (let k = 0; k < 3; k += 1) {
    const v = s.pos[i * 3 + k];
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
  return { min, max, size: max.map((v, k) => v - min[k]), centre: max.map((v, k) => (v + min[k]) / 2) };
}

const triangles = (soups) => soups.reduce((a, s) => a + s.idx.length / 3, 0);

function compact(s) {
  const n = s.pos.length / 3;
  const remap = new Int32Array(n).fill(-1);
  let m = 0;
  for (const i of s.idx) if (remap[i] < 0) { remap[i] = m; m += 1; }
  const take = (arr, k) => {
    if (!arr) return null;
    const out = new Float32Array(m * k);
    for (let i = 0; i < n; i += 1) if (remap[i] >= 0) for (let c = 0; c < k; c += 1) out[remap[i] * k + c] = arr[i * k + c];
    return out;
  };
  return { ...s, pos: take(s.pos, 3), nor: take(s.nor, 3), tan: take(s.tan, 4), uv: take(s.uv, 2), col: take(s.col, 4), idx: s.idx.map((i) => remap[i]) };
}

/** Split one soup by a per-triangle key; triangles whose key is null are dropped. */
function splitSoup(s, keyOfTriangle) {
  const groups = new Map();
  for (let t = 0; t < s.idx.length; t += 3) {
    const key = keyOfTriangle(s.idx[t], s.idx[t + 1], s.idx[t + 2], s);
    if (key == null) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s.idx[t], s.idx[t + 1], s.idx[t + 2]);
  }
  return [...groups].map(([key, tri]) => compact({ ...s, part: key, idx: Uint32Array.from(tri) }));
}

/** Smooth normals with a crease angle, for sources that ship none. Vertices are split at creases. */
function computeNormals(s, creaseDeg = 50) {
  const { pos, idx } = s;
  const nTri = idx.length / 3;
  const eps = Math.max(...bounds([s]).size) * 1e-6 || 1e-9;
  const ids = new Map();
  const pid = new Uint32Array(pos.length / 3);
  for (let i = 0; i < pid.length; i += 1) {
    const key = `${Math.round(pos[i * 3] / eps)},${Math.round(pos[i * 3 + 1] / eps)},${Math.round(pos[i * 3 + 2] / eps)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    pid[i] = ids.get(key);
  }
  const fn = new Float32Array(nTri * 3), fu = new Float32Array(nTri * 3);
  const adj = Array.from({ length: ids.size }, () => []);
  for (let t = 0; t < nTri; t += 1) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    fn.set([nx, ny, nz], t * 3);
    fu.set([nx / l, ny / l, nz / l], t * 3);
    for (let k = 0; k < 3; k += 1) adj[pid[idx[t * 3 + k]]].push(t);
  }
  const cosT = Math.cos((creaseDeg * Math.PI) / 180);
  const P = new Float32Array(nTri * 9), N = new Float32Array(nTri * 9), UV = s.uv ? new Float32Array(nTri * 6) : null, I = new Uint32Array(nTri * 3);
  for (let t = 0; t < nTri; t += 1) {
    for (let k = 0; k < 3; k += 1) {
      const v = idx[t * 3 + k], o = t * 3 + k;
      let nx = 0, ny = 0, nz = 0;
      for (const t2 of adj[pid[v]]) {
        if (fu[t2 * 3] * fu[t * 3] + fu[t2 * 3 + 1] * fu[t * 3 + 1] + fu[t2 * 3 + 2] * fu[t * 3 + 2] >= cosT) { nx += fn[t2 * 3]; ny += fn[t2 * 3 + 1]; nz += fn[t2 * 3 + 2]; }
      }
      const l = Math.hypot(nx, ny, nz);
      if (l > 0) { nx /= l; ny /= l; nz /= l; } else { nx = fu[t * 3]; ny = fu[t * 3 + 1]; nz = fu[t * 3 + 2]; }
      P.set([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], o * 3);
      N.set([Math.round(nx * 1e4) / 1e4, Math.round(ny * 1e4) / 1e4, Math.round(nz * 1e4) / 1e4], o * 3);
      if (UV) UV.set([s.uv[v * 2], s.uv[v * 2 + 1]], o * 2);
      I[o] = o;
    }
  }
  return { ...s, pos: P, nor: N, tan: null, uv: UV, col: null, idx: I };
}

function mergeSoups(list) {
  const nv = list.reduce((a, s) => a + s.pos.length / 3, 0), ni = list.reduce((a, s) => a + s.idx.length, 0);
  const hasUv = list.some((s) => s.uv), hasTan = list.every((s) => s.tan);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = hasUv ? new Float32Array(nv * 2) : null, idx = new Uint32Array(ni);
  const tan = hasTan ? new Float32Array(nv * 4) : null;
  let vo = 0, io = 0;
  for (const s of list) {
    pos.set(s.pos, vo * 3);
    nor.set(s.nor, vo * 3);
    if (s.uv) uv.set(s.uv, vo * 2);
    if (tan) tan.set(s.tan, vo * 4);
    for (let i = 0; i < s.idx.length; i += 1) idx[io + i] = s.idx[i] + vo;
    vo += s.pos.length / 3;
    io += s.idx.length;
  }
  return { pos, nor, tan, uv, idx };
}

/** Flatten every triangle mesh of the default scene into soups in world space. */
function extractSoups(doc) {
  const soups = [];
  const root = doc.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const floats = (acc, comps) => {
    const n = acc.getCount(), size = acc.getElementSize(), out = new Float32Array(n * comps), el = [];
    for (let i = 0; i < n; i += 1) {
      acc.getElement(i, el);
      for (let k = 0; k < comps; k += 1) out[i * comps + k] = k < size ? el[k] : 1;
    }
    return out;
  };
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION');
      if (prim.getMode() !== 4 || !P) continue;
      const I = prim.getIndices(), N = prim.getAttribute('NORMAL'), T = prim.getAttribute('TANGENT'), UV = prim.getAttribute('TEXCOORD_0'), C = prim.getAttribute('COLOR_0');
      const soup = {
        part: node.getName() || mesh.getName() || 'mesh',
        material: prim.getMaterial(),
        pos: floats(P, 3),
        nor: N ? floats(N, 3) : null,
        tan: N && T ? floats(T, 4) : null,
        uv: UV ? floats(UV, 2) : null,
        col: C ? floats(C, 4) : null,
        idx: I ? Uint32Array.from(I.getArray()) : Uint32Array.from({ length: P.getCount() }, (_, i) => i),
      };
      applyMatrix([soup], node.getWorldMatrix());
      soups.push(soup);
    }
  });
  return soups;
}

/**
 * Replace the node tree of `doc` by one built from soups. One part: the root node carries the mesh.
 * Several parts: root node "<id>" with one child per part. A part may name a parent part and a pivot
 * (model space); its node then sits at the pivot, so rotating the node moves the part correctly.
 */
function buildScene(doc, id, soups, partDefs = {}) {
  const root = doc.getRoot();
  for (const list of [root.listAnimations(), root.listSkins(), root.listCameras(), root.listScenes(), root.listNodes(), root.listMeshes()]) for (const p of list) p.dispose();
  const buffer = root.listBuffers()[0] ?? doc.createBuffer();
  const scene = doc.createScene(id);
  root.setDefaultScene(scene);
  const top = doc.createNode(id);
  scene.addChild(top);
  const names = [...new Set(soups.map((s) => s.part))];
  const single = names.length === 1;
  const fallback = () => doc.createMaterial('default').setRoughnessFactor(0.6).setMetallicFactor(0);
  const nodes = new Map();
  for (const name of names) {
    const pivot = partDefs[name]?.pivot || [0, 0, 0];
    const mesh = doc.createMesh(single ? id : name);
    const byMaterial = new Map();
    for (const s of soups) {
      if (s.part !== name || !s.idx.length) continue;
      const key = s.material || null;
      if (!byMaterial.has(key)) byMaterial.set(key, []);
      byMaterial.get(key).push(s.nor ? s : computeNormals(s));
    }
    for (const [material, group] of byMaterial) {
      const m = mergeSoups(group);
      for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k += 1) m.pos[i + k] -= pivot[k];
      const prim = doc.createPrimitive().setMaterial(material || fallback())
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(m.pos).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(m.nor).setBuffer(buffer));
      if (m.uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(m.uv).setBuffer(buffer));
      if (m.tan && m.uv && (material?.getNormalTexture() ?? null)) prim.setAttribute('TANGENT', doc.createAccessor().setType('VEC4').setArray(m.tan).setBuffer(buffer));
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(m.idx).setBuffer(buffer));
      mesh.addPrimitive(prim);
    }
    if (single) top.setMesh(mesh);
    else nodes.set(name, doc.createNode(name).setMesh(mesh));
  }
  for (const [name, node] of nodes) {
    const def = partDefs[name] || {};
    const pivot = def.pivot || [0, 0, 0];
    const parentPivot = (def.parent && partDefs[def.parent]?.pivot) || [0, 0, 0];
    node.setTranslation(pivot.map((v, k) => v - parentPivot[k]));
    ((def.parent && nodes.get(def.parent)) || top).addChild(node);
  }
}

// ---------------------------------------------------------------------------------------------
// Readers

let ioPromise;
function getIO() {
  ioPromise ??= (async () => {
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
    const deps = { 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder };
    try {
      const draco3d = (await import('draco3dgltf')).default;
      deps['draco3d.decoder'] = await draco3d.createDecoderModule();
    } catch {
      // Draco-compressed drop-ins cannot be read without draco3dgltf; everything else works.
    }
    return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies(deps);
  })();
  return ioPromise;
}

async function readGltf(file) {
  const doc = await (await getIO()).read(file);
  doc.setLogger(QUIET);
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_mesh_quantization'].includes(ext.extensionName)) ext.dispose();
  }
  return { doc, soups: extractSoups(doc) };
}

async function readFbx(file) {
  const out = file.replace(/\.fbx$/i, '.fbx2gltf');
  if (!(await exists(`${out}.glb`))) await run(tools.fbx2gltf, ['--binary', '--input', file, '--output', out]);
  return readGltf(`${out}.glb`);
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
async function textureFromFile(doc, name, file) {
  let buf = await fsp.readFile(file);
  let mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) { buf = await sharp(buf).png().toBuffer(); mime = 'image/png'; }
  return doc.createTexture(name).setImage(new Uint8Array(buf)).setMimeType(mime).setURI(`${name}${mime === 'image/jpeg' ? '.jpg' : `.${mime.slice(6)}`}`);
}
const textureFromBuffer = (doc, name, buf, mime = 'image/png') => doc.createTexture(name).setImage(new Uint8Array(buf)).setMimeType(mime).setURI(`${name}.${mime.slice(6)}`);

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function parseMtl(text) {
  const mats = new Map();
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const sp = line.search(/\s/);
    const head = (sp < 0 ? line : line.slice(0, sp)).toLowerCase();
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
    if (head === 'newmtl') { cur = { name: rest }; mats.set(rest, cur); }
    else if (!cur) continue;
    else if (['kd', 'ks', 'ke'].includes(head)) cur[head] = rest.split(/\s+/).slice(0, 3).map(Number);
    else if (['ns', 'd', 'tr', 'pr', 'pm'].includes(head)) cur[head] = Number(rest.split(/\s+/)[0]);
    else if (head.startsWith('map_') || head === 'bump' || head === 'norm') cur[head] = rest.startsWith('-') ? rest.split(/\s+/).pop() : rest;
  }
  return mats;
}

/** Wavefront OBJ (+MTL, textures next to it) -> Document + soups. One soup per object/material pair. */
async function readObj(file) {
  const dir = path.dirname(file);
  const V = [], VT = [], VN = [], groups = new Map();
  let material = 'default', object = path.basename(file, path.extname(file)), mtllib = null;
  const text = await fsp.readFile(file, 'utf8');
  const abs = (token, count) => (Number(token) < 0 ? count + Number(token) : Number(token) - 1);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const sp = line.search(/\s/);
    const head = sp < 0 ? line : line.slice(0, sp);
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
    if (head === 'v') { const p = rest.split(/\s+/); V.push(+p[0], +p[1], +p[2]); }
    else if (head === 'vt') { const p = rest.split(/\s+/); VT.push(+p[0], +(p[1] ?? 0)); }
    else if (head === 'vn') { const p = rest.split(/\s+/); VN.push(+p[0], +p[1], +p[2]); }
    else if (head === 'usemtl') material = rest || 'default';
    else if (head === 'o' || head === 'g') object = rest || object;
    else if (head === 'mtllib') mtllib = rest;
    else if (head === 'f') {
      const key = `${object}\u0001${material}`;
      if (!groups.has(key)) groups.set(key, { object, material, pos: [], uv: [], nor: [], idx: [], seen: new Map(), hasUv: false, hasNor: true });
      const g = groups.get(key);
      const corners = rest.split(/\s+/).map((corner) => {
        const [a, b, c] = corner.split('/');
        const vi = abs(a, V.length / 3), ti = b ? abs(b, VT.length / 2) : -1, ni = c ? abs(c, VN.length / 3) : -1;
        const id = `${vi}/${ti}/${ni}`;
        if (!g.seen.has(id)) {
          g.seen.set(id, g.pos.length / 3);
          g.pos.push(V[vi * 3], V[vi * 3 + 1], V[vi * 3 + 2]);
          if (ti >= 0) { g.uv.push(VT[ti * 2], 1 - VT[ti * 2 + 1]); g.hasUv = true; } else g.uv.push(0, 0);
          if (ni >= 0) g.nor.push(VN[ni * 3], VN[ni * 3 + 1], VN[ni * 3 + 2]); else { g.nor.push(0, 0, 0); g.hasNor = false; }
        }
        return g.seen.get(id);
      });
      for (let i = 1; i + 1 < corners.length; i += 1) g.idx.push(corners[0], corners[i], corners[i + 1]);
    }
  }
  const doc = new Document();
  doc.setLogger(QUIET);
  doc.createBuffer();
  const mtlFile = mtllib && path.join(dir, path.basename(mtllib));
  const mtl = mtlFile && (await exists(mtlFile)) ? parseMtl(await fsp.readFile(mtlFile, 'utf8')) : new Map();
  const materials = new Map();
  const textures = new Map();
  const texture = async (ref) => {
    const f = path.join(dir, path.basename(ref.replace(/\\/g, '/')));
    if (!(await exists(f))) return null;
    if (!textures.has(f)) textures.set(f, await textureFromFile(doc, slug(path.basename(f, path.extname(f))), f));
    return textures.get(f);
  };
  for (const g of groups.values()) {
    if (materials.has(g.material)) continue;
    const m = mtl.get(g.material) || {};
    const mat = doc.createMaterial(g.material).setMetallicFactor(m.pm ?? 0).setRoughnessFactor(m.pr ?? Math.min(1, Math.max(0.2, Math.sqrt(2 / ((m.ns ?? 30) + 2)))));
    const base = m.map_kd ? await texture(m.map_kd) : null;
    const kd = base || !m.kd ? [1, 1, 1] : m.kd.map(srgbToLinear);
    const alpha = m.d ?? (m.tr !== undefined ? 1 - m.tr : 1);
    mat.setBaseColorFactor([...kd, alpha]);
    if (alpha < 0.999) mat.setAlphaMode('BLEND');
    if (base) mat.setBaseColorTexture(base);
    const normal = m.norm ? await texture(m.norm) : null;
    if (normal) mat.setNormalTexture(normal);
    materials.set(g.material, mat);
  }
  const soups = [...groups.values()].map((g) => ({
    part: g.object, material: materials.get(g.material), pos: Float32Array.from(g.pos), nor: g.hasNor ? Float32Array.from(g.nor) : null,
    tan: null, uv: g.hasUv ? Float32Array.from(g.uv) : null, col: null, idx: Uint32Array.from(g.idx),
  }));
  return { doc, soups };
}

/** Unpack a zip (untrusted) into a folder next to it and return the folder. Paths are sanitised. */
async function unzip(file) {
  const dir = `${file}.files`;
  if (await exists(dir)) return dir;
  const entries = unzipSync(new Uint8Array(await fsp.readFile(file)));
  for (const [name, data] of Object.entries(entries)) {
    const clean = name.split(/[\\/]+/).filter((part) => part && part !== '..' && !/^[a-z]:$/i.test(part)).join('/');
    if (!clean || name.endsWith('/')) continue;
    const dest = path.join(dir, clean);
    await ensureDir(path.dirname(dest));
    await fsp.writeFile(dest, data);
  }
  return dir;
}

async function findFiles(dir, pattern) {
  const out = [];
  for (const entry of await fsp.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && pattern.test(entry.name)) out.push(path.join(entry.parentPath ?? entry.path, entry.name));
  }
  return out.sort();
}

/** Read whatever a person or a catalogue hands over: glb, gltf, fbx, obj, or a zip of those. */
async function readAny(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.glb' || ext === '.gltf') return readGltf(file);
  if (ext === '.fbx') return readFbx(file);
  if (ext === '.obj') return readObj(file);
  if (ext === '.zip') {
    const dir = await unzip(file);
    for (const pattern of [/\.glb$/i, /\.gltf$/i, /\.fbx$/i, /\.obj$/i]) {
      const hits = await findFiles(dir, pattern);
      if (hits.length) return readAny(hits[0]);
    }
    throw new Error(`${rel(file)} holds no glb, gltf, fbx or obj`);
  }
  throw new Error(`${rel(file)}: unsupported model format`);
}

// ---------------------------------------------------------------------------------------------
// Writer: normalise, simplify, compress, measure

function toFloor(soups) {
  const b = bounds(soups);
  applyMatrix(soups, M.move(-b.centre[0], -b.min[1], -b.centre[2]));
  return soups;
}

const countTriangles = (doc) => doc.getRoot().listMeshes().reduce((a, mesh) => a + mesh.listPrimitives().reduce((b, p) => b + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0);

async function compressTextures(doc, id) {
  const textures = doc.getRoot().listTextures();
  for (const tex of textures) {
    const image = tex.getImage();
    if (!image) continue;
    const slots = listTextureSlots(tex);
    const normal = slots.some((s) => /normal/i.test(s));
    const data = slots.some((s) => /metallicRoughness|occlusion/i.test(s));
    let img = sharp(Buffer.from(image));
    const { width, height } = await img.metadata();
    if (Math.max(width, height) > TEX_MAX) img = img.resize(TEX_MAX, TEX_MAX, { fit: 'inside', kernel: 'lanczos3' });
    const buf = await img.webp({ quality: normal ? 94 : data ? 88 : 90, smartSubsample: true, effort: 6 }).toBuffer();
    const role = normal ? 'normal' : slots.some((s) => /baseColor/i.test(s)) ? 'basecolor' : data ? 'orm' : slots.some((s) => /emissive/i.test(s)) ? 'emissive' : 'map';
    let name = `${id}-${role}`;
    for (let n = 2; textures.some((t) => t !== tex && t.getName() === name); n += 1) name = `${id}-${role}-${n}`;
    tex.setName(name).setImage(new Uint8Array(buf)).setMimeType('image/webp').setURI(`${name}.webp`);
  }
  if (textures.length) doc.createExtension(EXTTextureWebP).setRequired(true);
}

/** Build, optimise and write public/assets/props/<id>.glb, then measure the file that was written. */
async function writeProp(id, doc, soups, partDefs, dir) {
  const io = await getIO();
  const sourceTriangles = triangles(soups);
  buildScene(doc, id, soups, partDefs);
  await doc.transform(dedup(), prune(), weld());
  let tris = countTriangles(doc);
  for (const error of [0.002, 0.01, 0.05]) {
    if (tris <= TRI_BUDGET) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: (TRI_BUDGET * 0.98) / tris, error, lockBorder: false }), prune());
    tris = countTriangles(doc);
  }
  await compressTextures(doc, id);
  await doc.transform(prune(), reorder({ encoder: MeshoptEncoder, target: 'size' }));
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const file = path.join(dir ? await ensureDir(dir) : await publicDir(CLS), `${id}.glb`);
  await fsp.writeFile(file, await io.writeBinary(doc));

  const check = await io.read(file);
  const root = check.getRoot();
  const b = getBounds(root.getDefaultScene() || root.listScenes()[0]);
  const measured = {
    size: b.max.map((v, k) => round(v - b.min[k])),
    triangles: countTriangles(check),
    sourceTriangles,
    origin: { minY: round(b.min[1], 4), centreX: round((b.min[0] + b.max[0]) / 2, 4), centreZ: round((b.min[2] + b.max[2]) / 2, 4) },
    textures: await Promise.all(root.listTextures().map(async (t) => {
      const { width, height } = await sharp(Buffer.from(t.getImage())).metadata();
      return `${t.getName()} ${width}x${height} ${t.getMimeType().slice(6)}`;
    })),
    nodes: root.listNodes().map((n) => n.getName()),
  };
  if (measured.triangles > TRI_BUDGET) throw new Error(`${id}: ${measured.triangles} triangles after simplification, over the ${TRI_BUDGET} budget`);
  return { file, measured };
}

export { M, applyMatrix, bounds, buildScene, compact, computeNormals, extractSoups, fetchSet, getIO, grab, probe, readAny, readFbx, readGltf, readObj, splitSoup, textureFromBuffer, textureFromFile, toFloor, triangles, writeProp };
export { CACHE_DIR, CLS, DROPIN_DIR, ONLY, RAW, SIZE_BUDGET, round, sleep };

// ---------------------------------------------------------------------------------------------
// Real prop catalogue (Poly Haven CC0 1.0 + Khronos CC0 sample models + owner drop-ins)

function scaleToFit(soups, { height, width, depth, max }) {
  const b = bounds(soups);
  let factor = 1;
  if (height && b.size[1] > 0) factor = height / b.size[1];
  else if (width && b.size[0] > 0) factor = width / b.size[0];
  else if (depth && b.size[2] > 0) factor = depth / b.size[2];
  else if (max && Math.max(...b.size) > 0) factor = max / Math.max(...b.size);
  applyMatrix(soups, M.scale(factor));
  return toFloor(soups);
}

async function fetchPolyHavenModel(assetId, sub) {
  const files = await fetchJson(`https://api.polyhaven.com/files/${assetId}`);
  const info = await fetchJson(`https://api.polyhaven.com/info/${assetId}`).catch(() => ({}));
  const gltf = files?.gltf?.['1k']?.gltf || files?.gltf?.['2k']?.gltf;
  if (!gltf?.url) throw new Error(`Poly Haven model ${assetId}: no glTF download`);
  const list = [[gltf.url, path.basename(gltf.url)]];
  for (const [incRel, incMeta] of Object.entries(gltf.include || {})) {
    if (incMeta?.url) list.push([incMeta.url, incRel.replace(/\\/g, '/')]);
  }
  const downloaded = await fetchSet(`${sub}/polyhaven-${assetId}`, list);
  const entryFile = downloaded[path.basename(gltf.url)];
  const authors = info?.authors ? Object.keys(info.authors).join(', ') : 'Poly Haven';
  return {
    file: entryFile,
    source: {
      name: `Poly Haven (${assetId})`,
      url: `https://polyhaven.com/a/${assetId}`,
      author: authors,
      licence: 'CC0 1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attribution: `${info?.name || assetId} by ${authors}, Poly Haven (CC0).`,
    },
  };
}

const PROPS = [
  {
    id: 'chair',
    description: 'Wooden banquet/dining chair',
    fit: { height: 0.90 },
    meta: { height: 0.90, yaw: round(Math.PI, 4) },
    source: async () => {
      const local = path.join(CACHE_DIR, 'chair', 'github-mirror', 'dining_chair_02_1k.gltf');
      if (await exists(local)) {
        return {
          file: local,
          source: {
            name: 'Poly Haven (dining_chair_02)',
            url: 'https://polyhaven.com/a/dining_chair_02',
            author: 'Kuutti Siitonen (Poly Haven)',
            licence: 'CC0 1.0',
            licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
            attribution: 'Dining Chair 02 by Kuutti Siitonen, Poly Haven (CC0).',
          },
        };
      }
      return fetchPolyHavenModel('dining_chair_02', 'chair');
    },
  },
  {
    id: 'laptop',
    description: 'Classic laptop computer',
    fit: { width: 0.34 },
    meta: { width: 0.34, yaw: 0 },
    source: () => fetchPolyHavenModel('classic_laptop', 'laptop'),
  },
  {
    id: 'water-bottle',
    description: 'Water bottle prop',
    fit: { height: 0.22 },
    meta: { height: 0.22, yaw: 0 },
    source: async () => {
      const cached = path.join(CACHE_DIR, 'water-bottle', 'khronos', 'WaterBottle.glb');
      const file = (await exists(cached))
        ? cached
        : await grab(`${RAW}/KhronosGroup/glTF-Sample-Assets/main/Models/WaterBottle/glTF-Binary/WaterBottle.glb`, 'water-bottle/khronos/WaterBottle.glb');
      return {
        file,
        source: {
          name: 'Khronos glTF Sample Assets (WaterBottle)',
          url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/WaterBottle',
          author: 'Microsoft / Khronos Group',
          licence: 'CC0 1.0',
          licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          attribution: 'WaterBottle sample asset, Khronos glTF-Sample-Assets (CC0).',
        },
      };
    },
  },
  {
    id: 'tv-camera',
    description: 'Broadcast studio video camera',
    fit: { height: 1.75 },
    meta: { height: 1.75, yaw: 0 },
    source: () => fetchPolyHavenModel('vintage_video_camera', 'tv-camera'),
  },
  {
    id: 'trophy',
    description: 'Ornate brass trophy vessel',
    fit: { height: 0.62 },
    meta: { height: 0.62, yaw: 0 },
    source: () => fetchPolyHavenModel('brass_vase_01', 'trophy'),
  },
];

async function findDropIn(id) {
  await ensureDir(DROPIN_DIR);
  for (const ext of ['glb', 'gltf', 'zip', 'fbx', 'obj']) {
    const file = path.join(DROPIN_DIR, `${id}.${ext}`);
    if (await exists(file)) return file;
  }
  return null;
}

async function runMain() {
  const items = [];
  const blocked = [];
  const notes = [
    'lectern and microphone use detailed procedural geometry with CC0 scanned walnut PBR in src/components/hall/Set.tsx.',
    'stumps use detailed procedural cricket stumps and bails in src/components/stadium/Wickets.tsx.',
    'Drop custom GLB/FBX/OBJ files into .assets-cache/props/dropin/<id>.<ext> to override any prop.',
  ];

  for (const spec of PROPS) {
    if (ONLY && !ONLY.has(spec.id)) continue;
    process.stdout.write(`  ${spec.id.padEnd(14)} `);
    try {
      const drop = await findDropIn(spec.id);
      let file;
      let source;
      if (drop) {
        file = drop;
        const metaFile = path.join(DROPIN_DIR, `${spec.id}.json`);
        const meta = (await exists(metaFile)) ? JSON.parse(await fsp.readFile(metaFile, 'utf8')) : {};
        source = meta.source || { name: 'Supplied by the owner', url: rel(drop), licence: 'Supplied by the owner' };
      } else {
        ({ file, source } = await spec.source());
      }
      const { doc, soups } = await readAny(file);
      if (!soups.length) throw new Error('no triangle meshes found');
      if (spec.meta?.rotateY) applyMatrix(soups, M.rotY(spec.meta.rotateY));
      scaleToFit(soups, spec.fit);
      const { file: outFile, measured } = await writeProp(spec.id, doc, soups, {});
      items.push({
        id: spec.id,
        kind: 'prop',
        files: { glb: `${CLS}/${spec.id}.glb` },
        source,
        meta: { name: spec.description, ...spec.meta, size: measured.size, triangles: measured.triangles },
      });
      console.log(`OK (${mb(await fileBytes(outFile))}, ${measured.triangles} tris, size=[${measured.size.join('x')}])`);
    } catch (err) {
      if (err instanceof BlockedError) {
        blocked.push({
          what: `Prop model "${spec.id}" (${spec.description})`,
          url: err.url,
          evidence: err.evidence,
          impact: `Prop "${spec.id}" falls back to procedural geometry.`,
          fix: 'Re-run npm run assets -- props on an open network.',
          dropIn: `.assets-cache/props/dropin/${spec.id}.glb`,
        });
      }
      console.log(`FAIL: ${err.message}`);
    }
  }

  await writeIndex(CLS, {
    generatedBy: 'scripts/assets/fetch-props.mjs',
    items,
    blocked,
    notes,
  });
  console.log(`props: ${items.length}/${PROPS.length} shipped, ${blocked.length} blocked`);
  if (items.length === 0) process.exitCode = 1;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntry) {
  runMain().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
