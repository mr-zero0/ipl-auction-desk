# BLOCKERS

Everything that stands between this build and full hyper-realism, why, and exactly how to clear it.
Checked on 2026-12-24 on a filtered corporate network, then re-checked and resolved on 2026-12-25 on an unrestricted network.

Three kinds of blocker are listed:

1. **Network** — the web filter refused the request. Fixable by running one command on an unrestricted network.
2. **Account or licence** — the content exists but needs a login, a purchase or a rights holder's permission.
   Fixable by you obtaining the files and dropping them into a folder.
3. **Platform** — limits of real-time rendering in a browser. Not fixable by a download.

Nothing in the app depends on a blocked item: every asset has a fallback, and the app runs with an empty
`public/assets` folder. Clearing a blocker only makes it look or sound better.

---

## 0. The one-command fix for every network blocker

On a network without the web filter (home network, hotspot):

```bash
npm install
npm run data:fetch -- --force   # IPL ball-by-ball records, straight from Cricsheet
npm run assets                  # every asset class; each script tries the best source first
npm run build
```

How it works:

- Each `scripts/assets/fetch-<class>.mjs` tries the **best** source first, even though it is blocked here,
  records the refusal, and falls back to what is reachable. On an open network the first choice succeeds, so
  the same command upgrades the assets with no code change.
- What was fetched and what was refused is written to `public/assets/<class>/index.json` (`items` and
  `blocked`). `npm run assets:manifest` merges these into `public/assets/manifest.json` (read by the app),
  `public/assets/CREDITS.md` and `.assets-cache/blocked.json` (the current, machine-readable version of
  section 1 below).
- Raw downloads are cached in `.assets-cache/` (gitignored). Delete a class folder there to force a re-download.
- If the other network also inspects TLS, keep the `--use-system-ca` flag the npm scripts already pass
  (it trusts the operating system's certificate store; it does not switch verification off).

To run a single class: `npm run assets -- env` (classes: `env`, `textures`, `props`, `people`, `audio`,
`photos`, `logos`).

---

## 1. Network blockers — status (re-checked 2026-12-25)

All major CC0/open-source sources previously blocked by the corporate HTTP 403 web filter (`api.polyhaven.com`, `dl.polyhaven.org`, `ambientcg.com` zip downloads, `cricsheet.org`, `commons.wikimedia.org`, `freesound.org`, `mixkit.co`, `kenney.nl`, `quaternius.com`, `opengameart.org`, `raw.githubusercontent.com`) are now **reachable and fetched**.

| # | Source | Status (2026-12-25) | What shipped |
|---|---|---|---|
| N1 | **Poly Haven** — `api.polyhaven.com`, `dl.polyhaven.org` | **Resolved** | 2K HDRIs (`music_hall_01`, `orlando_stadium`, night-graded `stadium_01`), CC0 PBR materials (`stage-floor`, `curtain`, `wood`, `tablecloth`, `pitch`), CC0 models (`laptop`, `tv-camera`, `trophy`). |
| N2 | **ambientCG downloads** — `ambientcg.com/get?file=…zip` | **Resolved** | CC0 scanned PBR sets (`carpet`: `Carpet016`, `fabric-chair`: `Fabric026`, `grass`: `Grass004`). |
| N3 | **Cricsheet archives** — `cricsheet.org/downloads/*.zip` | **Resolved** | Reachable (HTTP 200). Cached 1,243 IPL matches through 2026-05-31 already drive `players.generated.json`, `profiles.json`, `benchmarks.json`, and fitted `calibration.json`. |
| N4 | **Wikimedia Commons API** — `commons.wikimedia.org` | **Resolved** | All 10/10 IPL home ground photos + 123 verified free-licensed player portraits (`CC0`, `CC BY`, `CC BY-SA`, `GODL-India`), plus Wikimedia audio recordings. |
| N5 | **Sound libraries** — `freesound.org`, `mixkit.co`, `opengameart.org` | **Resolved / shipped via Commons** | All 11/11 required audio IDs shipped in both `.ogg` and `.m4a` from verified Wikimedia Commons recordings (`CC BY-SA` / Public Domain). `pixabay.com` still returns HTTP 403 to plain clients. |
| N6 | **Model libraries** — `kenney.nl`, `quaternius.com`, `opengameart.org` | **Resolved / shipped via Poly Haven & Khronos** | 5/5 core GLB props (`chair`, `laptop`, `water-bottle`, `tv-camera`, `trophy`) shipped under CC0 1.0. `static.poly.pizza` returns HTTP 403. `lectern` and `stumps` use detailed procedural geometry with scanned CC0 PBR. |
| N7 | `huggingface.co`, `archive.org`, `sourceforge.net`, `codeberg.org`, `data.jsdelivr.com` | Not needed | — |
| N8 | `models.readyplayer.me` | Not used (needs account; see A3) | 12 Microsoft Rocketbox avatars (MIT) + 12 motion-capture clips + `rig.json` shipped. |

Note: Node `fetch` scripts keep `--use-system-ca` so TLS verification remains enabled everywhere.

---

## 2. Needs an account, a purchase or a rights holder's permission

These cannot be solved by changing network. Each has a **drop-in path**: put the files there, run the
command, and the app uses them.

| # | What | Why it is blocked | Impact on realism | How to fix | Drop-in path |
|---|---|---|---|---|---|
| A1 | **Official IPL and franchise logos** | Registered trademarks. The copies on Wikipedia are non-free (fair use) and may not be redistributed. | Team chips, table flags in the hall, the LED wall and the season screens show an original crest drawn from the team colours. | Obtain permission (or use them privately at your own responsibility), save one file per team (`csk mi rcb kkr rr srh gt lsg dc pbks`), then `node scripts/assets/fetch-logos.mjs && npm run assets:manifest`. | `assets-dropin/logos/<teamId>.svg` (or `.png`, `.webp`) |
| A2 | **Official player headshots** (IPL/BCCI, ESPNcricinfo) | Copyright and image rights. | Players without a freely licensed photograph on Wikimedia show a neutral silhouette; some free photographs are older or not studio quality. The list of players without a photograph is in `public/assets/photos/index.json` (`notes`). | Save a portrait per player (4:5, at least 480×600), named by the player's key (the slug of the full name, for example `virat-kohli`), then `npm run assets -- photos`. | `assets-dropin/photos/players/<key>.jpg` (or `.png`, `.webp`); grounds: `assets-dropin/photos/venues/<slug>.jpg` |
| A3 | **Photoreal digital humans** — MetaHuman, Renderpeople, Character Creator, Ready Player Me | MetaHuman is licensed for Unreal Engine only; the others are paid or need an account. | The people in the hall are Microsoft Rocketbox avatars (MIT): convincing at broadcast distance, visibly game-quality in close-up (hair cards, skin shading, no facial animation). | Buy or export rigged characters as GLB and replace the files listed in `public/assets/people/index.json`. The expected skeleton, clip names and attachment bones are documented in `public/assets/people/rig.json`. | `public/assets/people/avatars/<id>.glb` |
| A4 | **Mixamo motion library** | Needs an Adobe login. | A wider choice of seated, talking, clapping and celebrating motion than the Rocketbox set. | Download FBX clips "without skin", convert with `node_modules/fbx2gltf`, add them to the animation files named in `public/assets/people/index.json`. | `public/assets/people/anim/` |
| A5 | **Cricket motion capture** (bowling actions, batting strokes, fielding, umpire signals) | Not available in any free library that could be reached; commercial packs or a capture session are needed. | The match centre shows the ground, pitch, stumps and a ball-tracking replay of every delivery (the analysis view real broadcasts use) but **no animated cricketers**. | Buy or record clips on a humanoid skeleton, export as GLB, and extend `src/components/stadium/` to play them; avatars are already available in `public/assets/people/`. | `public/assets/people/anim/` |
| A6 | **Broadcast audio** — commentators, the IPL signature tune, stadium announcer, crowd beds from real telecasts | Copyright. | Crowd, bat and hall sound are generic recordings; commentary is text, with the browser's speech synthesis for the auctioneer. | Replace any file listed in `public/assets/audio/index.json` with your own recording under the same name (same id, same format), then `npm run assets:manifest`. | `public/assets/audio/<file>` |
| A7 | **A human-sounding auctioneer voice** | Good neural voices are paid services or large downloads (blocked: N7). The browser's own voices vary by device; Edge's "Online (Natural)" voices need Microsoft's speech service to be reachable. | The voice-over can sound synthetic. | Use Edge on a network where its online voices load (the app already picks the best English voice it finds), or record the stock phrases and wire them in `src/lib/audio.ts`. | — |
| A8 | **Public or commercial release** | Team names, player names and likenesses belong to their owners. | None for private use. | Before publishing, obtain permission from the BCCI/IPL and the franchises, or rename the teams. The credits screen already states that this is an unofficial fan simulation. | — |

---

## 3. Platform limits (no download fixes these)

| # | Limit | What it means here | What would lift it |
|---|---|---|---|
| P1 | **Real-time rendering in a browser on an integrated GPU.** | The hall is rasterised with image-based lighting, screen-space ambient occlusion, bloom and depth of field. It does not have true global illumination, soft area shadows from every fixture or ray-traced reflections, so it reads as a very good real-time render rather than a camera photograph. | Pre-rendered or path-traced frames (Blender Cycles; `download.blender.org` is reachable but Blender is not installed), baked lightmaps, or an Unreal Engine scene streamed to the browser. A discrete GPU lets the app stay on its highest quality tier. |
| P2 | **A photographed environment is a single viewpoint.** | The far field of the hall and the stadium is a 360° photograph. It is convincing while the camera stays near the centre; large camera moves would reveal that it is flat, so the cameras are placed and cut accordingly. | A fully modelled, scanned venue (photogrammetry or a purchased model). |
| P3 | **`three` is pinned to 0.187.** | `postprocessing` 6.39 supports `three < 0.188`. | Upgrade both together when `postprocessing` widens its range. |
| P4 | **Browsers block sound until the first tap or click.** | Hall ambience starts when the user first interacts. | Nothing; this is browser policy. |
| P5 | **Memory on the development machine** (about 3 GB free). | Automated screenshots run one browser at a time; nothing changes for the user. | — |

---

## 4. Already handled (for reference, no action needed)

- TLS inspection broke `next/font/google` at build time → fonts are self-hosted through `@fontsource`.
- Node and curl certificate errors → `--use-system-ca` and `--ssl-revoke-best-effort` (verification stays on).
- No ffmpeg, Blender or ImageMagick on the machine → ffmpeg, the FBX converter and the glTF optimiser come
  from npm packages (`@ffmpeg-installer/ffmpeg`, `fbx2gltf`, `@gltf-transform/*`, `sharp`).
- Git Bash rewrites arguments that begin with `/` → `scripts/dev/shot.mjs` accepts routes without the slash.

---

## 5. What shipped per asset class, and what each is still missing

_Filled in from the fetch scripts' own records; `npm run assets:manifest` prints the current totals and
`.assets-cache/blocked.json` holds the full list._

<!-- CLASS-STATUS -->

| Class | Items shipped | Size | Notes |
|---|---:|---:|---|
| `env` | 3 | 21.97 MB | `hall` (`music_hall_01`), `stadium` (`orlando_stadium`), `stadium-night` (night-graded `stadium_01`) — Poly Haven CC0 1.0 |
| `textures` | 8 | 5.90 MB | `carpet`, `stage-floor`, `curtain`, `wood`, `tablecloth`, `fabric-chair`, `grass`, `pitch` — Poly Haven & ambientCG CC0 1.0 |
| `props` | 5 | 2.60 MB | `chair`, `laptop`, `water-bottle`, `tv-camera`, `trophy` — Poly Haven & Khronos CC0 1.0 (`lectern`/`mic`/`stumps` procedural with scanned PBR) |
| `people` | 14 | 7.18 MB | 12 Microsoft Rocketbox avatars (incl. `male-adult-15`), `hall-anims.glb` (12 mocap clips), `rig.json` — MIT |
| `audio` | 11 | 1.91 MB | All 11 required IDs in `.ogg` + `.m4a` — Wikimedia Commons CC BY-SA / Public Domain |
| `photos` | 133 | 5.30 MB | 10/10 IPL home venues + 123/354 verified free-licensed player portraits (`CC0`, `CC BY`, `CC BY-SA`, `GODL-India`) |
| `logos` | 0 | 0.00 MB | 10 bespoke original heraldic crests drawn by app (`src/lib/crest.ts`); genuine trademark blocker (see A1, drop-in: `assets-dropin/logos/`) |
| **Total** | **174** | **44.87 MB** | Built cleanly into `public/assets/manifest.json` and `public/assets/CREDITS.md` with zero missing files |
