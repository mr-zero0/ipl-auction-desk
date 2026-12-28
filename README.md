# IPL Auction Desk — Unofficial 3D Fan Simulation

> **Disclaimer:** *IPL Auction Desk* is an **unofficial, fun-to-play fan simulation built for entertainment only**. It is **not affiliated with, endorsed by, sponsored by, or connected to** the official Indian Premier League (IPL), the Board of Control for Cricket in India (BCCI), or any franchise. All bids, purses, squads, and simulated match results are purely fictional.

Live URL: https://ipl-auction-desk.vercel.app

Run one franchise through a full-bleed, first-person 3D mega auction against nine logical AI rivals across authentic IPL category lots (`Marquee`, `Capped`, `Uncapped`, `Accelerated`), then take your squad through a calibrated 74-match T20 season — either **match by match** or **simulated in one go**.

## Highlights

- **First-person 3D auction hall**: Manual drag/swipe look (double-click / double-tap reset), HDRI lighting, PBR materials, 17 Rocketbox avatars with mocap, logo/crest-printed 3D paddles, and a live 3D LED stage wall displaying player portraits, career stats, and `BAT`/`BOWL` ratings.
- **Glass war-room wings**: Translucent left/right displays show all 10 franchise purses, active category progress, your role targets, live bids, and top buys (`H` toggles pure FPP view; mobile uses slide-over drawers).
- **Random 5-player category lots & spin wheel**: Crypto-seeded random draws across capped and uncapped Batters, All-Rounders, Wicketkeepers, Fast Bowlers, and Spinners, with upcoming players kept hidden until called, an interactive category spin wheel between lots honoring a 4-lot cooldown, and Accelerated recall rounds.
- **Fair, bias-free AI bidding**: Neutral rupee valuation scaled strictly by overall skill, symmetrical per-seed noise and mood, unfilled-role parity boost, overseas slot scarcity, and 30L-per-slot reserve enforcement — zero hardcoded team, rivalry, country, or experience biases.
- **74-match season engine**: Ball-by-ball simulation calibrated against 2022–2026 IPL records, 3D stadium ball tracker, wagon wheel, scorecards, playoffs, and awards.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # rules, auction engine, match engine, season flow, media & flight tests
npm run build && npm start
```

## Refresh real data & assets

All media assets under `public/assets/` are optional and gracefully fall back to procedural content if removed.

```bash
npm run data:fetch -- --force   # Ball-by-ball IPL data (Cricsheet, 2008–2026)
npm run data                    # Player pool, career figures & phase profiles
npm run assets                  # Fetch/build env, textures, props, people, audio, photos, logos
npm run assets:manifest         # Merge indexes into public/assets/manifest.json & CREDITS.md
node scripts/assets/fetch-photos.mjs --dropin-only && npm run assets:manifest  # Add owner drop-in portraits without overwriting curated crops
```

To re-fit the match engine calibration against the real 2022–2026 IPL benchmarks:

```bash
MATCH_FIT=1 npx vitest run src/lib/match/fit.test.ts
```

## Where things live

| Path | What it holds |
|---|---|
| `src/lib/rules.ts` | Purse, squad limits, bid ladder, 30L-per-slot reserve, role minimums |
| `src/lib/ai.ts` | Franchise utility function and valuation ceilings |
| `src/lib/engine.ts` | Auction state machine: lots, clock, hammer, recall rounds |
| `src/lib/match/` | Calibrated ball-by-ball T20 engine, venues, XI validator, tracking, Super Overs |
| `src/components/hall/` & `src/components/Hall3D.tsx` | Photographic 3D auction hall (FPP seat perspective with drag-to-look, HDRI, PBR, Rocketbox avatars + mocap, LED wall, crest-printed 3D paddles) with procedural fallback |
| `src/components/stadium/` | 3D stadium environment, Hawk-Eye style ball tracker, and wagon wheel |
| `src/components/season/` & `src/components/SeasonScreen.tsx` | Season hub, fixtures, points table/NRR, XI picker, toss, live match centre, scorecards, charts, playoffs, awards |
| `src/store/game.ts`, `src/store/season.ts` | Persisted auction and season state (auto-saved to `localStorage`) |
| `src/worker/season.worker.ts` | Simulates matches off the main thread |
| `scripts/assets/` | Re-runnable asset pipeline (`env`, `textures`, `props`, `people`, `audio`, `photos`, `logos`, `build-manifest`) |
| `src/app/lab/` | Standalone labs: `/lab/hall`, `/lab/stadium`, `/lab/season`, `/lab/hud` |

## Notes

- Money is stored in lakhs (`100 lakh = 1 crore`).
- Player career figures and phase profiles come from Cricsheet IPL ball-by-ball records (2008–2026).
- Unofficial fan simulation; built-in team crests (`src/lib/crest.ts`) are original drawings used as the fallback. This private copy currently includes 11 owner-supplied FootyLogos SVGs under `public/assets/logos/` (trademarked, not redistributable — remove them and rebuild the manifest before any public redistribution).
- Player portraits cover `139` verified free-licensed Wikimedia Commons photos (`110/182` active auction-pool real players; `121/354` generated season dataset). See [BLOCKERS.md](BLOCKERS.md) for licence/account/platform limits and drop-in paths.
