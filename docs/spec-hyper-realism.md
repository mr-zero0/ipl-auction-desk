# Spec — hyper-realism round and full tournament

Status: in progress · Owner request: "super hyper realism … whatever it takes; anything blocked goes
into BLOCKERS.md with how to fix it; after the auction the full tournament must run, manual or automatic."

## 1. Goals and acceptance criteria

| # | Goal | Done when |
|---|------|-----------|
| G1 | Photographic 3D auction hall | Hall is lit by a real photographed HDRI, uses scanned PBR materials, real furniture models and rigged, motion-captured people; filmic post-processing; broadcast camera cuts. Falls back to the procedural hall when an asset is missing. |
| G2 | Real data | Every real player carries real IPL career figures computed from ball-by-ball records (2008–2026). Ratings and the match engine are driven by that data. |
| G3 | Real faces and venues | Freely licensed photographs of players and home grounds are shown wherever a player or venue appears, with credit. |
| G4 | Real sound | Sampled hall/crowd/gavel/bat sounds replace synthesised ones where a licensed sample exists; synthesis remains the fallback. |
| G5 | Full tournament after the auction | The auction always leads into the season. **Automatic**: one action simulates all 74 matches. **Manual**: the user plays match by match — picks the XI, calls the toss, sets tactics, watches ball by ball or quick-sims — and can hand over to automatic at any point. Playoffs, Super Over, awards. Season state survives a reload. |
| G6 | BLOCKERS.md | Every realism item that could not be delivered because something blocks it (network filter, login, licence, platform) is listed with evidence, impact, exact fix steps and the drop-in path the app reads. |

Non-goals: official IPL/BCCI/franchise logos or official headshots (trademark and image rights — listed in
BLOCKERS.md with drop-in paths), the Impact Player rule, rain/DLS, RTM cards.

## 2. Network rules (apply to every script and agent)

- Node: start with `node --use-system-ca …`. curl: add `--ssl-revoke-best-effort`. Never switch certificate
  checking off (`-k`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, `strict-ssl=false` are forbidden).
- Requests carry the generic client name `asset-fetch/1.0` and no personal, machine or project details.
- A corporate web filter answers some hosts with HTTP 403 and an "Access Denied" page. That is a deliberate
  block: record it (`blocked[]` in the class index) and move on. Do not try to get round it — no proxies, VPNs,
  web caches or archives, URL tricks, header spoofing or split downloads. Using a different, normally reachable
  source of openly licensed content (a GitHub repository, an npm package, Wikimedia) is fine.
- Reachable: raw.githubusercontent.com, github.com (including `archive/refs/heads/<branch>.zip`), cdn.jsdelivr.net,
  unpkg.com, registry.npmjs.org, en.wikipedia.org (API), api.wikimedia.org, upload.wikimedia.org, www.wikidata.org,
  assets.babylonjs.com, playground.babylonjs.com, threejs.org, www.gstatic.com, ambientcg.com (pages, API and
  thumbnails on acg-media.struffelproductions.com only).
- Blocked by the filter: api.polyhaven.com, dl.polyhaven.org, **ambientcg.com zip downloads**, f003.backblazeb2.com,
  **cricsheet.org zip downloads**, commons.wikimedia.org, data.jsdelivr.com, freesound.org, pixabay.com, mixkit.co,
  kenney.nl, quaternius.com, opengameart.org, huggingface.co, archive.org, sourceforge.net, codeberg.org,
  soundbible.com, sound-effects.bbcrewind.co.uk, bigsoundbank.com, soundjay.com. Login required: mixamo.com,
  sketchfab.com downloads, zapsplat.com.
- api.github.com allows 60 requests an hour for this whole machine. Avoid it: use raw URLs, repository zip
  archives and the HTML tree pages.
- Wikimedia: batch titles (up to 50 per request), at most about 5 requests a second.
- Downloads are untrusted data: they live in `.assets-cache/<class>/`, are never executed, and tools receive
  their paths as arguments.
- Do not run `npm install`, `next build` or `next dev`. Installed tools: sharp, @gltf-transform/{core,extensions,
  functions,cli}, meshoptimizer, fbx2gltf, @ffmpeg-installer/ffmpeg, fflate, playwright-core, three.
- Memory is tight (about 3 GB free): one browser at a time (`scripts/assets/preview.mjs` enforces this).

## 3. Licence policy

Allowed: CC0 / public domain, CC BY, CC BY-SA, MIT / Apache / BSD, ODC-BY / ODbL data. Every shipped file records
source URL, author, licence and attribution text in its class index. Not allowed: non-free or fair-use files
(for example team logos on Wikipedia), NC or ND licences, anything "all rights reserved", ESPNcricinfo / IPL /
BCCI images (the `imgUrl` column of the dataset must not be used).

## 4. Asset pipeline contract

- `scripts/assets/lib.mjs` — `download`, `fetchJson`, `fetchText`, `BlockedError`, `run`, `tools.ffmpeg`,
  `tools.fbx2gltf`, `writeIndex`, `readIndex`, `slug`, `sha256File`, `publicDir`, `cacheDir`.
- `scripts/assets/preview.mjs` — `glb`, `pano` and `thumb` commands to look at an asset (see its header).
- Each class has one re-runnable script `scripts/assets/fetch-<class>.mjs` that downloads into
  `.assets-cache/<class>/`, writes optimised files to `public/assets/<class>/` and ends with
  `writeIndex('<class>', { generatedBy, items, blocked, notes })`.
- A script tries the best source first even when it is blocked here, records the block, then falls back. Re-running
  the same script on an open network therefore upgrades the asset with no code change.
- `items[]`: `{ id, kind, files: { role: "<class>/<file>" }, source: { name, url, author, licence, licenceUrl,
  attribution }, meta }`. `blocked[]`: `{ what, url, evidence, impact, fix, dropIn }`.
- `scripts/assets/build-manifest.mjs` merges the indexes into `public/assets/manifest.json` and `public/assets/CREDITS.md`.
- The app reads the manifest at runtime (`src/lib/assets.ts`) and falls back to procedural content for anything missing.

Classes: `env` (HDRI lighting + backdrop), `textures` (PBR sets), `props` (furniture and set models),
`people` (avatars + animation clips), `audio`, `photos` (players, venues).

## 5. Data contract

- Raw data: `.assets-cache/ipl-data/` — `json/*.json` (one Cricsheet-format file per IPL match, 2008–2026, 1,243
  matches), `Ball_By_Ball_Match_Data.csv`, `Match_Info.csv`, `2024_players_details.csv` (styles, date of birth),
  `people.csv`, `names.csv`. Source: Cricsheet via github.com/ritesh-ojha/IPL-DATASET (MIT).
- `src/data/players.ts` keeps `buildAuctionPool(seed)` and `overall(p)`. `Player` gains optional fields only.
  `Player.key` is `slug(name)` (`src/lib/slug.ts`) and is the join key for photos and profiles.
- `src/data/profiles.json` — `Record<Player.key, PlayerProfile>` (`src/lib/profile-types.ts`), real phase-wise
  batting and bowling splits. The match engine receives profiles as an argument and falls back to ratings.

## 6. Match engine contract (`src/lib/match/**`)

Pure TypeScript, seeded and serialisable, built test-first.
- Ball-by-ball T20 with the laws that shape a scorecard: 20 overs, four-over bowler limit, no consecutive overs,
  wides, no-balls and free hits, byes and leg-byes, strike rotation, all dismissal kinds, chase ends on passing the
  target, Super Over (repeated until decided) for ties.
- Each ball yields an event with commentary and the data a 3D ball-tracker and wagon wheel need.
- Works two ways from the same code: instant (`simulate…`) and stepped (create → next ball / over → finish), taking
  user decisions (XI, batting order, toss call, batting intent, next bowler) when supplied and choosing sensibly when not.
- Real venues (ten home grounds) with profiles derived from the data; toss; mild home advantage.
- Season state machine: 70 league fixtures + Qualifier 1, Eliminator, Qualifier 2, Final; points and true NRR;
  Orange Cap, Purple Cap, MVP, best XI; play next / simulate until / simulate all; JSON save and resume.
- Calibrated against the real ball-by-ball data and guarded by distribution tests.

## 7. Frontend changes

Files: `src/components/hall/**` and `Hall3D.tsx` (same `HallProps`); `src/components/season/**`, `SeasonScreen.tsx`,
`src/store/season.ts`, `src/store/game.ts`, `src/app/page.tsx`; `src/components/stadium/**`;
`AuctionScreen.tsx`, `ui.tsx`, `TeamSelect.tsx`, `SquadsScreen.tsx`, `globals.css`, `src/lib/audio.ts`;
`src/lib/assets.ts`, `src/lib/slug.ts`.

- **Hall** — HDRI environment with ground projection, PBR floor/stage/tables, model chairs, animated seated
  delegations (idle, look, talk, clap; arm raise with paddle on a bid), standing auctioneer with gavel strike,
  LED wall showing the lot's photograph, AO + bloom + depth of field + filmic tone mapping + grain, soft shadows,
  camera cuts (wide, auctioneer, bidding table, LED wall). Quality tiers; reduced-motion honoured.
- **Auction HUD** — real photograph in the hexagonal portrait (silhouette fallback), real stat lines, photo credit,
  sampled audio, credits screen listing every asset and licence.
- **Auction → season** — the auction-closed card offers "Play the season" (manual) and "Simulate the season"
  (automatic); squads screen offers the same two actions.
- **Season hub** — fixtures, table, next match card with venue photograph; Automatic and Manual controls; sim to my
  next match; sim the rest.
- **Match centre (manual)** — XI picker with validation (11 players, at most 4 overseas, a keeper, five bowling
  options), toss call, batting-intent control, optional bowler choice, live ball-by-ball feed with speed control,
  full scorecards, worm/Manhattan, wagon wheel, 3D ball tracker in the stadium environment.
- **Playoffs and awards** — bracket, final, trophy presentation, caps, MVP, best XI.
- State: season state lives in `src/store/season.ts`, saved to localStorage after every match.
- Every screen: loading, empty and error states; 375 / 768 / 1440 px; keyboard reachable; visible focus.

## 8. Contracts between the parts

| Contract | Where | Notes |
|---|---|---|
| Hall | `HallProps`, `HallBoard` in `src/components/Hall3D.tsx` | `board.playerKey` lets the hall show the lot's photograph on the LED wall. The procedural hall stays as the fallback. |
| Auction → season | `useGame().startSeason('manual' \| 'auto')`, `seasonMode` in `src/store/game.ts` | Called by the auction-closed card and the squads screen. `resume()` and `reset()` cover the season save as well. |
| Match centre ↔ 3D ground | `src/components/stadium/types.ts` (`TrackedBall`, `WagonShot`, `Stadium3DProps`) | Angles use the standard wagon-wheel picture; the file defines the convention. |
| Sound | `audio.play(id)`, `audio.loop(id, on)` in `src/lib/audio.ts` | Ids: hall-ambience, gavel, applause-short, applause-long, crowd-gasp, stadium-ambience, crowd-cheer, crowd-roar-big, crowd-groan, bat-hit, stumps. Returns false when no sample exists, so callers synthesise. |
| Photographs and badges | `src/components/media/PlayerPhoto.tsx`, `TeamCrest.tsx`, `src/lib/crest.ts` | Manifest ids `player/<key>`, `venue/<slug>`, class `logos` id `<teamId>`. |
| Owner-supplied files | `assets-dropin/logos/`, `assets-dropin/photos/players/`, `assets-dropin/photos/venues/` | Ingested by the fetch scripts and recorded as "supplied by the owner". See BLOCKERS.md section 2. |

Tooling: `scripts/dev/shot.mjs` (drive the running app and take screenshots on the real GPU),
`scripts/assets/preview.mjs` (look at a model, panorama or texture), lab routes under `src/app/lab/`.
