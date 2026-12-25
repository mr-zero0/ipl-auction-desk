// Rigged avatars and motion-capture clips (asset class "people").
//
//   node --use-system-ca scripts/assets/fetch-people.mjs [--max 12]
//
// Uses Microsoft Rocketbox (MIT) avatars and motion-capture takes (reusing cached files in
// .assets-cache/people/dl/ and fetching any missing ones from raw.githubusercontent.com).
// Produces:
//   public/assets/people/avatars/<id>.glb
//   public/assets/people/anim/hall-anims.glb
//   public/assets/people/rig.json

import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  CACHE, ensureDir, exists, fileBytes, mb, publicDir, writeIndex,
} from './lib.mjs';
import { buildAvatar, convertFbx, restOfGlb } from './people/avatar.mjs';
import {
  buildSkeleton, cut, cutLoop, denseFromMotion, findLoop, fkFrame, normaliseRoot, seatedComposite, writeClipLibrary,
} from './people/clips.mjs';
import { AVATARS, avatarSources } from './people/config.mjs';
import { readMotion } from './people/motion.mjs';
import { CLASS, SOURCE, fetchSource, pool } from './people/source.mjs';

const SELECTED_IDS = [
  'business-male-01',
  'business-male-02',
  'business-male-03',
  'business-male-04',
  'business-male-05',
  'business-male-06',
  'business-male-07',
  'business-female-01',
  'business-female-02',
  'business-female-03',
  'business-female-04',
  'male-adult-03',
  'male-adult-07',
  'male-adult-08',
  'male-adult-14',
  'female-adult-05',
  'female-adult-15',
];

const ANIMS_DIR = path.join(CACHE, CLASS, 'dl', 'anims');
const ANIMS_WORK = path.join(CACHE, CLASS, 'work', 'anims');

// Motion takes from Rocketbox Animations (MIT). Each is converted from FBX to GLB, then
// trimmed/looped and layered onto a seated base where appropriate.
const SEATED_BASE_TAKE = 'm_sit_table_idle_neutral_01';
const SEATED_TAKES = [
  { take: 'm_sit_table_idle_neutral_01', name: 'sit_idle_neutral_1', tag: 'sit-idle', minSec: 6, maxSec: 12 },
  { take: 'm_sit_table_idle_neutral_02', name: 'sit_idle_neutral_2', tag: 'sit-idle', minSec: 6, maxSec: 12 },
  { take: 'm_sit_table_idle_relaxed_01', name: 'sit_idle_relaxed', tag: 'sit-idle', minSec: 6, maxSec: 12 },
  { take: 'm_sit_table_idle_look_around', name: 'sit_look_around', tag: 'sit-look', minSec: 5, maxSec: 11 },
  { take: 'm_sit_table_gestic_thoughtful', name: 'sit_think', tag: 'sit-think', minSec: 5, maxSec: 10 },
  { take: 'm_sit_table_gestic_shrug_01', name: 'sit_talk_shrug', tag: 'sit-talk', minSec: 4, maxSec: 9 },
  { take: 'm_sit_table_idle_waiting_01', name: 'sit_fidget_wait', tag: 'sit-fidget', minSec: 6, maxSec: 11 },
  { take: 'm_sit_table_idle_touch_face', name: 'sit_fidget_face', tag: 'sit-fidget', minSec: 3, maxSec: 6 },
];
const STAND_TALK_TAKE = { take: 'm_gestic_talk_neutral_01', name: 'stand_talk_host', tag: 'stand-talk', minSec: 6, maxSec: 12 };
const OVERLAY_TAKES = [
  { take: 'm_claphands_01', name: 'clap_01', tag: 'clap', range: [1.0, 6.0] },
  { take: 'm_claphands_02', name: 'clap_02', tag: 'clap', range: [1.0, 6.5] },
  { take: 'm_cheer_01', name: 'cheer_01', tag: 'cheer', range: [0.8, 5.5] },
];

async function ensureAvatarSource(avatar) {
  const srcDir = path.join(CACHE, CLASS, 'dl', 'avatars', avatar.name);
  await ensureDir(srcDir);
  const files = avatarSources(avatar);
  await pool(files, 3, async (f) => {
    const local = path.join(srcDir, f.local);
    if (await exists(local)) return;
    try {
      await fetchSource(f.repo, path.posix.join('avatars', avatar.name, f.local));
    } catch (err) {
      if (!f.optional) throw err;
    }
  });
  return srcDir;
}

async function ensureMotionGlb(take) {
  const fbx = path.join(ANIMS_DIR, `${take}.max.fbx`);
  if (!(await exists(fbx))) {
    await fetchSource(`Animations/${take}.max.fbx`, path.posix.join('anims', `${take}.max.fbx`));
  }
  return convertFbx(fbx, path.join(ANIMS_WORK, take));
}

async function main() {
  const maxArg = process.argv.indexOf('--max');
  const limit = maxArg >= 0 ? Number(process.argv[maxArg + 1]) || SELECTED_IDS.length : SELECTED_IDS.length;
  const avatars = SELECTED_IDS.slice(0, limit).map((id) => AVATARS.find((a) => a.id === id)).filter(Boolean);

  const outRoot = await publicDir(CLASS);
  const avatarOutDir = await ensureDir(path.join(outRoot, 'avatars'));
  const animOutDir = await ensureDir(path.join(outRoot, 'anim'));

  const items = [];
  const blocked = [];
  let referenceRest = null;
  let referenceHipSeated = 0.56;

  console.log(`Building ${avatars.length} Rocketbox avatars (MIT)...`);
  for (const avatar of avatars) {
    process.stdout.write(`  ${avatar.id.padEnd(22)} `);
    try {
      const srcDir = await ensureAvatarSource(avatar);
      const workDir = path.join(CACHE, CLASS, 'work', 'avatars', avatar.name);
      const outFile = path.join(avatarOutDir, `${avatar.id}.glb`);
      const res = await buildAvatar(avatar, { srcDir, workDir, outFile });
      if (!referenceRest && avatar.gender === 'male') referenceRest = res.rest;
      items.push({
        id: `avatar/${avatar.id}`,
        kind: 'avatar',
        files: { glb: `${CLASS}/avatars/${avatar.id}.glb` },
        source: SOURCE,
        meta: {
          name: avatar.id,
          gender: avatar.gender,
          style: avatar.style,
          height: res.height,
          triangles: res.triangles,
        },
      });
      console.log(`OK (${mb(res.bytes)}, ${res.triangles} tris, h=${res.height}m)`);
    } catch (err) {
      console.log(`FAIL: ${err.message}`);
    }
  }

  if (!referenceRest) {
    const fallbackRaw = path.join(CACHE, CLASS, 'work', 'avatars', 'Business_Male_01', 'raw.glb');
    if (await exists(fallbackRaw)) referenceRest = await restOfGlb(fallbackRaw);
  }

  if (referenceRest) {
    console.log('Building motion-capture clip library...');
    const skel = buildSkeleton(referenceRest);
    const clips = [];

    // Load neutral standing frame for seated layering.
    const standIdleGlb = await ensureMotionGlb('m_idle_neutral_01');
    const standIdleMotion = await readMotion(standIdleGlb);
    const standIdleDense = normaliseRoot(denseFromMotion(standIdleMotion, skel), skel, { yaw: 'mean', centre: 'mean' }).clip;
    const neutralFrame = fkFrame(skel, standIdleDense, 0);

    // Base seated loop.
    const baseGlb = await ensureMotionGlb(SEATED_BASE_TAKE);
    const baseMotion = await readMotion(baseGlb);
    const baseDense = denseFromMotion(baseMotion, skel);
    const baseLoopInfo = findLoop(baseDense, skel, { minSec: 6, maxSec: 12, blendSec: 0.6 });
    const baseLoop = normaliseRoot(
      cutLoop(baseDense, baseLoopInfo.a, baseLoopInfo.b, Math.round(0.6 * baseDense.fps)),
      skel,
      { yaw: 'mean', centre: 'mean' },
    ).clip;

    // Measure pelvis height in the seated base so rig.json tells People.tsx the exact lift.
    let hipSum = 0;
    for (let f = 0; f < baseLoop.frames; f += 1) hipSum += baseLoop.root[f * 3 + 1];
    referenceHipSeated = Number((hipSum / baseLoop.frames - 0.12).toFixed(3));

    for (const spec of SEATED_TAKES) {
      try {
        const glb = await ensureMotionGlb(spec.take);
        const m = await readMotion(glb);
        const dense = denseFromMotion(m, skel);
        const maxLen = Math.min(spec.maxSec, m.duration - 0.4);
        const minLen = Math.min(spec.minSec, Math.max(1.5, maxLen - 0.5));
        const loop = findLoop(dense, skel, { minSec: minLen, maxSec: maxLen, blendSec: 0.5 });
        const cutClip = cutLoop(dense, loop.a, loop.b, Math.round(0.5 * dense.fps));
        const norm = normaliseRoot(cutClip, skel, { yaw: 'mean', centre: 'mean' }).clip;
        clips.push({ name: spec.name, tag: spec.tag, loop: true, clip: norm });
        console.log(`  clip ${spec.name.padEnd(20)} OK (${spec.tag}, ${((norm.frames - 1) / norm.fps).toFixed(1)}s)`);
      } catch (err) {
        console.log(`  clip ${spec.name}: FAIL (${err.message})`);
      }
    }

    // Standing host clip.
    try {
      const glb = await ensureMotionGlb(STAND_TALK_TAKE.take);
      const m = await readMotion(glb);
      const dense = denseFromMotion(m, skel);
      const loop = findLoop(dense, skel, { minSec: STAND_TALK_TAKE.minSec, maxSec: STAND_TALK_TAKE.maxSec, blendSec: 0.6 });
      const norm = normaliseRoot(cutLoop(dense, loop.a, loop.b, Math.round(0.6 * dense.fps)), skel, { yaw: 'mean', centre: 'mean' }).clip;
      clips.push({ name: STAND_TALK_TAKE.name, tag: STAND_TALK_TAKE.tag, loop: true, clip: norm });
      console.log(`  clip ${STAND_TALK_TAKE.name.padEnd(20)} OK (${STAND_TALK_TAKE.tag}, ${((norm.frames - 1) / norm.fps).toFixed(1)}s)`);
    } catch (err) {
      console.log(`  clip ${STAND_TALK_TAKE.name}: FAIL (${err.message})`);
    }

    // Seated applause & cheering upper-body overlays.
    for (const spec of OVERLAY_TAKES) {
      try {
        const glb = await ensureMotionGlb(spec.take);
        const m = await readMotion(glb);
        const dense = denseFromMotion(m, skel);
        const a = Math.min(dense.frames - 2, Math.round(spec.range[0] * dense.fps));
        const b = Math.min(dense.frames - 1, Math.round(spec.range[1] * dense.fps));
        const trimmed = normaliseRoot(cut(dense, a, b), skel, { yaw: 'first', centre: 'first' }).clip;
        const seated = seatedComposite(skel, baseLoop, trimmed, neutralFrame, { arms: 'upper' });
        clips.push({ name: spec.name, tag: spec.tag, loop: true, clip: seated });
        console.log(`  clip ${spec.name.padEnd(20)} OK (${spec.tag}, ${((seated.frames - 1) / seated.fps).toFixed(1)}s)`);
      } catch (err) {
        console.log(`  clip ${spec.name}: FAIL (${err.message})`);
      }
    }

    const animFile = path.join(animOutDir, 'hall-anims.glb');
    const lib = await writeClipLibrary(animFile, skel, clips);
    console.log(`  wrote hall-anims.glb (${mb(lib.bytes)}, ${lib.clips.length} clips)`);

    items.push({
      id: 'anim/hall',
      kind: 'animation',
      files: { glb: `${CLASS}/anim/hall-anims.glb` },
      source: SOURCE,
      meta: {
        name: 'Hall motion-capture clips',
        clips: lib.clips.map((c) => ({ name: c.name, tags: [c.tag], duration: c.duration, loop: c.loop })),
      },
    });

    const upperBodyMask = skel.bodyNames.filter(
      (n) => !/^Bip01($|_(Pelvis|Spine|Footsteps|[LR]_(Thigh|Calf|Foot|Toe\d*))$)/.test(n),
    );
    const rig = {
      family: 'Microsoft Rocketbox (3ds Max Biped)',
      rootBone: 'Bip01',
      bones: skel.bodyNames,
      upperBodyMask,
      seated: { seatHeight: referenceHipSeated },
    };
    const rigFile = path.join(outRoot, 'rig.json');
    await fsp.writeFile(rigFile, JSON.stringify(rig, null, 2) + '\n');
    items.push({
      id: 'rig',
      kind: 'rig',
      files: { json: `${CLASS}/rig.json` },
      source: SOURCE,
      meta: { name: 'Rocketbox Biped rig metadata' },
    });
  }

  await writeIndex(CLASS, {
    generatedBy: 'scripts/assets/fetch-people.mjs',
    items,
    blocked,
    notes: [
      'Avatars and motion capture are Microsoft Rocketbox (MIT licence).',
      `${avatars.length} formal/business avatars shipped (no casual/traditional repeats).`,
    ],
  });
  console.log(`people: ${items.length} items shipped (${mb(await items.reduce(async (acc, i) => (await acc) + (await fileBytes(path.join(outRoot, Object.values(i.files)[0].replace(/^people\//, '')))), Promise.resolve(0)))})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
