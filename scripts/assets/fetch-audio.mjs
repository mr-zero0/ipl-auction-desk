// Recorded sound effects and ambience beds (asset class "audio").
//
//   node --use-system-ca scripts/assets/fetch-audio.mjs
//
// Processes freely licensed recordings (CC0, Public Domain, CC BY, CC BY-SA) cached in
// .assets-cache/audio/raw/ via ffmpeg into optimised OGG Vorbis + MP3 takes under
// public/assets/audio/. Produces all 11 ids required by src/lib/audio.ts:
//   hall-ambience, gavel, applause-short, applause-long, crowd-gasp,
//   stadium-ambience, crowd-cheer, crowd-roar-big, crowd-groan, bat-hit, stumps.

import path from 'node:path';
import {
  CACHE, exists, fileBytes, mb, publicDir, run, tools, writeIndex,
} from './lib.mjs';

const CLS = 'audio';
const RAW_DIR = path.join(CACHE, CLS, 'raw');

// Every entry references verified free-licensed Wikimedia Commons recordings.
const SPECS = [
  {
    id: 'hall-ambience',
    kind: 'loop',
    raw: 'geroezemoes-voor-aanvang-van-een-voorstelling-soundcloud-beeld-en-geluid.ogg',
    filter: 'atrim=start=15:duration=28,asetpts=PTS-STARTPTS,highpass=f=70,lowpass=f=6500,loudnorm=I=-22:TP=-3:LRA=7,afade=t=in:st=0:d=1.2,afade=t=out:st=26.5:d=1.5',
    gain: 0.6,
    seamless: false,
    source: {
      name: 'Wikimedia Commons (Beeld en Geluid)',
      url: 'https://commons.wikimedia.org/wiki/File:Geroezemoes_voor_aanvang_van_een_voorstelling_-_SoundCloud_-_Beeld_en_Geluid.ogg',
      author: 'Beeld en Geluid',
      licence: 'CC BY-SA 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      attribution: 'Room murmur before a performance by Beeld en Geluid, CC BY-SA 3.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'gavel',
    kind: 'sfx',
    raw: 'knocking-on-wood-or-door.ogg',
    // Crisp double wooden tap resembling an auction gavel strike.
    filter: 'atrim=start=0.05:duration=0.75,asetpts=PTS-STARTPTS,highpass=f=120,equalizer=f=900:t=q:w=1.2:g=4,loudnorm=I=-14:TP=-1:LRA=6,afade=t=out:st=0.6:d=0.15',
    gain: 0.95,
    source: {
      name: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/wiki/File:Knocking_on_wood_or_door.ogg',
      author: 'stephan',
      licence: 'Public domain',
      attribution: 'Knocking on wood by stephan, Public domain, via Wikimedia Commons.',
    },
  },
  {
    id: 'applause-short',
    kind: 'sfx',
    raw: 'applaus-van-een-middelgroot-gezelschap-soundcloud-beeld-en-geluid.ogg',
    filter: 'atrim=start=1.5:duration=3.6,asetpts=PTS-STARTPTS,highpass=f=100,loudnorm=I=-18:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.15,afade=t=out:st=2.5:d=1.1',
    gain: 0.78,
    source: {
      name: 'Wikimedia Commons (Beeld en Geluid)',
      url: 'https://commons.wikimedia.org/wiki/File:Applaus_van_een_middelgroot_gezelschap_-_SoundCloud_-_Beeld_en_Geluid.ogg',
      author: 'Beeld en Geluid',
      licence: 'CC BY-SA 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      attribution: 'Applause of a medium-sized audience by Beeld en Geluid, CC BY-SA 3.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'applause-long',
    kind: 'sfx',
    raw: 'applaus-en-bijval-van-een-middelgroot-gezelschap-soundcloud-beeld-en-geluid.ogg',
    filter: 'atrim=start=1.0:duration=6.5,asetpts=PTS-STARTPTS,highpass=f=100,loudnorm=I=-16:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.2,afade=t=out:st=4.8:d=1.7',
    gain: 0.85,
    source: {
      name: 'Wikimedia Commons (Beeld en Geluid)',
      url: 'https://commons.wikimedia.org/wiki/File:Applaus_en_bijval_van_een_middelgroot_gezelschap_-_SoundCloud_-_Beeld_en_Geluid.ogg',
      author: 'Beeld en Geluid',
      licence: 'CC BY-SA 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      attribution: 'Applause and cheers by Beeld en Geluid, CC BY-SA 3.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'crowd-gasp',
    kind: 'sfx',
    raw: 'ohhh-ahhh.ogg',
    filter: 'atrim=start=0:duration=2.4,asetpts=PTS-STARTPTS,highpass=f=100,loudnorm=I=-17:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.08,afade=t=out:st=1.7:d=0.7',
    gain: 0.82,
    source: {
      name: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/wiki/File:Ohhh_ahhh.ogg',
      author: 'starlite',
      licence: 'Public domain',
      attribution: 'Ohhh ahhh crowd reaction by starlite, Public domain, via Wikimedia Commons.',
    },
  },
  {
    id: 'stadium-ambience',
    kind: 'loop',
    raw: 'wielerstadion-amsterdam-algemene-sfeer-van-een-wielerwedstrijd-soundcloud-beeld-en-geluid.ogg',
    filter: 'atrim=start=12:duration=28,asetpts=PTS-STARTPTS,highpass=f=80,lowpass=f=6800,loudnorm=I=-23:TP=-3:LRA=7,afade=t=in:st=0:d=1.2,afade=t=out:st=26.5:d=1.5',
    gain: 0.55,
    seamless: false,
    source: {
      name: 'Wikimedia Commons (Beeld en Geluid)',
      url: 'https://commons.wikimedia.org/wiki/File:Wielerstadion_Amsterdam,_geroezemoes_bij_een_wielerwedstrijd_-_SoundCloud_-_Beeld_en_Geluid.ogg',
      author: 'Beeld en Geluid',
      licence: 'CC BY-SA 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      attribution: 'Stadium atmosphere by Beeld en Geluid, CC BY-SA 3.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'crowd-cheer',
    kind: 'sfx',
    raw: 'arrowhead-stadium-crowd-noise.wav',
    filter: 'atrim=start=0.5:duration=4.2,asetpts=PTS-STARTPTS,highpass=f=90,loudnorm=I=-17:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.15,afade=t=out:st=3.0:d=1.2',
    gain: 0.8,
    source: {
      name: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/wiki/File:Arrowhead_Stadium_crowd_noise.wav',
      author: 'Kj1595',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      attribution: 'Stadium crowd cheer by Kj1595, CC BY-SA 4.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'crowd-roar-big',
    kind: 'sfx',
    raw: 'viborg-ff-oprykning-2013.ogg',
    filter: 'atrim=start=1.0:duration=5.8,asetpts=PTS-STARTPTS,highpass=f=85,loudnorm=I=-15:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.2,afade=t=out:st=4.2:d=1.6',
    gain: 0.88,
    source: {
      name: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/wiki/File:Viborg_FF_oprykning_2013.ogg',
      author: 'Lars Schmidt',
      licence: 'CC BY-SA 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      attribution: 'Stadium crowd roar by Lars Schmidt, CC BY-SA 3.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'crowd-groan',
    kind: 'sfx',
    raw: 'wielerstadion-amsterdam-afkeurende-reacties-bij-een-wielerwedstrijd-soundcloud-beeld-en-ge.ogg',
    filter: 'atrim=start=2.0:duration=3.2,asetpts=PTS-STARTPTS,highpass=f=90,loudnorm=I=-18:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.12,afade=t=out:st=2.2:d=1.0',
    gain: 0.78,
    source: {
      name: 'Wikimedia Commons (Beeld en Geluid)',
      url: 'https://commons.wikimedia.org/wiki/File:Wielerstadion_Amsterdam,_afkeurende_reacties_bij_een_wielerwedstrijd_-_SoundCloud_-_Beeld_en_Geluid.ogg',
      author: 'Beeld en Geluid',
      licence: 'CC BY-SA 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      attribution: 'Stadium crowd groan by Beeld en Geluid, CC BY-SA 3.0, via Wikimedia Commons.',
    },
  },
  {
    id: 'bat-hit',
    kind: 'sfx',
    raw: 'hitting-wooden-pole.ogg',
    filter: 'atrim=start=0:duration=0.45,asetpts=PTS-STARTPTS,highpass=f=220,equalizer=f=1800:t=q:w=1.5:g=5,loudnorm=I=-13:TP=-1:LRA=5,afade=t=out:st=0.3:d=0.15',
    gain: 0.9,
    source: {
      name: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/wiki/File:Hitting_wooden_pole.ogg',
      author: 'stephan',
      licence: 'Public domain',
      attribution: 'Wooden strike (used for bat impact) by stephan, Public domain, via Wikimedia Commons.',
    },
  },
  {
    id: 'stumps',
    kind: 'sfx',
    raw: 'hitting-wooden-pole.ogg',
    // Layered quick wood clatter representing stumps and bails rattling.
    filter: 'atrim=start=0:duration=0.95,asetpts=PTS-STARTPTS,highpass=f=280,aecho=0.8:0.7:55|125:0.7|0.45,loudnorm=I=-14:TP=-1:LRA=6,afade=t=out:st=0.72:d=0.23',
    gain: 0.88,
    source: {
      name: 'Wikimedia Commons',
      url: 'https://commons.wikimedia.org/wiki/File:Hitting_wooden_pole.ogg',
      author: 'stephan',
      licence: 'Public domain',
      attribution: 'Wooden clatter (stumps effect) by stephan, Public domain, via Wikimedia Commons.',
    },
  },
];

async function encode(src, outDir, id, filter, isLoop) {
  const oggName = `${id}.ogg`;
  const m4aName = `${id}.m4a`;
  const oggPath = path.join(outDir, oggName);
  const m4aPath = path.join(outDir, m4aName);
  const channels = isLoop ? '2' : '1';
  const rate = '44100';

  await run(tools.ffmpeg, [
    '-y', '-i', src, '-vn', '-af', filter,
    '-ac', channels, '-ar', rate, '-c:a', 'libvorbis', '-q:a', isLoop ? '3' : '4',
    oggPath,
  ]);
  await run(tools.ffmpeg, [
    '-y', '-i', src, '-vn', '-af', filter,
    '-ac', channels, '-ar', rate, '-c:a', 'aac', '-b:a', isLoop ? '96k' : '96k', '-movflags', '+faststart',
    m4aPath,
  ]);
  return {
    files: { ogg: `${CLS}/${oggName}`, m4a: `${CLS}/${m4aName}` },
    bytes: (await fileBytes(oggPath)) + (await fileBytes(m4aPath)),
  };
}

async function main() {
  const out = await publicDir(CLS);
  const items = [];
  const blocked = [];

  for (const spec of SPECS) {
    process.stdout.write(`  ${spec.id.padEnd(18)} `);
    const src = path.join(RAW_DIR, spec.raw);
    if (!(await exists(src))) {
      console.log(`MISSING raw file (${spec.raw})`);
      continue;
    }
    try {
      const { files, bytes } = await encode(src, out, spec.id, spec.filter, spec.kind === 'loop');
      items.push({
        id: spec.id,
        kind: spec.kind,
        files,
        source: spec.source,
        meta: {
          name: spec.id,
          gain: spec.gain,
          ...(spec.kind === 'loop' ? { seamless: Boolean(spec.seamless) } : {}),
        },
      });
      console.log(`OK (${mb(bytes)}, ogg+m4a)`);
    } catch (err) {
      console.log(`FAIL: ${err.message.split('\n')[0]}`);
    }
  }

  await writeIndex(CLS, {
    generatedBy: 'scripts/assets/fetch-audio.mjs',
    items,
    blocked,
    notes: [
      'Every effect ships in both OGG Vorbis and AAC/M4A for cross-browser playback.',
      'All recordings come from Wikimedia Commons under CC BY-SA or Public Domain.',
      'Drop replacement files into public/assets/audio/ under the same filenames to swap in custom recordings.',
    ],
  });
  console.log(`audio: ${items.length}/${SPECS.length} shipped`);
  if (items.length === 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
