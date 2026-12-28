import { describe, expect, it } from 'vitest';
import { FRANCHISES } from '@/data/franchises';
import { buildAuctionPool, lotCategoryId, OPENING_CATEGORY_IDS, overall } from '@/data/players';
import {
  advanceLot, CATEGORY_COOLDOWN, createAuction, currentPlayer, lotCategories, simulateRemaining, skipCurrentLot,
  spinNextLot, tick, wheelCategories,
} from './engine';
import { makeRng } from './rng';
import { isSquadValid, MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD, roleCounts, STARTING_PURSE } from './rules';
import { pickPlayingXI } from './sim';

describe('random 5-player category lots & spin-wheel cooldown', () => {
  it('opens LOT 1 with a Capped Indian Bat/Bowl/AR category and enforces 4-category cooldown across random lots', () => {
    const pool = buildAuctionPool(101);
    const cats = lotCategories(pool);
    expect(cats[0].setCode).toBe('LOT 1');
    expect(cats[0].count).toBeGreaterThanOrEqual(5);
    expect(cats[0].count).toBeLessThanOrEqual(6);

    // First lot holds exclusively capped Indian Batters / All-Rounders / Fast Bowlers / Spinners.
    const openingIds = new Set<string>(OPENING_CATEGORY_IDS);
    const firstLot = pool.slice(0, cats[0].count);
    const firstCatId = lotCategoryId(firstLot[0]);
    expect(openingIds.has(firstCatId)).toBe(true);
    for (const p of firstLot) {
      expect(lotCategoryId(p)).toBe(firstCatId);
      expect(p.isCapped).toBe(true);
      expect(p.isOverseas).toBe(false);
    }

    // Every single lot consists strictly of one category, and early/mid lots never repeat inside the cooldown window.
    const catSeq = cats.map((c) => lotCategoryId(pool[c.startIndex]));
    for (const c of cats) {
      const id = lotCategoryId(pool[c.startIndex]);
      for (let i = c.startIndex; i < c.startIndex + c.count; i++) {
        expect(lotCategoryId(pool[i]), `${c.setCode} ${pool[i].name}`).toBe(id);
      }
    }
    for (let i = 1; i < Math.min(25, catSeq.length); i++) {
      const prevWindow = catSeq.slice(Math.max(0, i - CATEGORY_COOLDOWN), i);
      expect(prevWindow.includes(catSeq[i]), `LOT ${i + 1} repeated too soon`).toBe(false);
    }
    expect(cats.reduce((sum, c) => sum + c.count, 0)).toBe(pool.length);
  });

  it('pauses on awaitingSpin after each 5-player lot, greys out last 4 categories, and spins a fresh random lot', () => {
    const s = createAuction('csk', 42);
    const firstLotLen = s.pool.length;
    const firstCat = s.recentCategories![0];
    expect(s.awaitingSpin).toBe(false);
    expect(firstLotLen).toBeGreaterThanOrEqual(5);

    // Settle every player in LOT 1
    for (let i = 0; i < firstLotLen; i++) {
      skipCurrentLot(s, makeRng(100 + i));
      advanceLot(s, makeRng(200 + i));
    }

    expect(s.awaitingSpin).toBe(true);
    expect(currentPlayer(s)).toBeUndefined();
    const opts = wheelCategories(s);
    const played = opts.find((o) => o.id === firstCat)!;
    expect(played.disabled).toBe(true);
    expect(played.cooldownLeft).toBe(CATEGORY_COOLDOWN);

    // Clock stays paused while awaiting the spin wheel.
    const fxBefore = s.fx.seq;
    tick(s, 10, makeRng(300));
    expect(s.awaitingSpin).toBe(true);
    expect(s.fx.seq).toBe(fxBefore);

    // Trying to force a locked category safely falls back to an eligible category.
    const pickedCat = spinNextLot(s, makeRng(400), firstCat);
    expect(pickedCat).not.toBeNull();
    expect(pickedCat).not.toBe(firstCat);
    expect(s.awaitingSpin).toBe(false);
    expect(s.lotNumber).toBe(2);
    expect(currentPlayer(s)?.setCode).toBe('LOT 2');

    // Run 3 more lots and verify all 4 most recent categories are locked on the wheel.
    for (let lot = 0; lot < 3; lot++) {
      const len = s.pool.length - s.lotIndex;
      for (let i = 0; i < len; i++) {
        skipCurrentLot(s, makeRng(500 + lot * 10 + i));
        advanceLot(s, makeRng(600 + lot * 10 + i));
      }
      if (lot < 2) spinNextLot(s, makeRng(700 + lot));
    }
    const optsAfter5 = wheelCategories(s);
    const last4 = s.recentCategories!.slice(-CATEGORY_COOLDOWN);
    for (const id of last4) {
      const o = optsAfter5.find((x) => x.id === id)!;
      expect(o.disabled, id).toBe(true);
      expect(o.cooldownLeft, id).toBeGreaterThan(0);
    }
  });

  it('randomises player order and final sales across seeds while keeping every team balanced and deterministic per seed', () => {
    const p1 = buildAuctionPool(101);
    const p2 = buildAuctionPool(202);
    const p1Again = buildAuctionPool(101);

    expect(p1.map((p) => p.id)).toEqual(p1Again.map((p) => p.id));
    expect(p1.slice(0, 25).map((p) => p.id)).not.toEqual(p2.slice(0, 25).map((p) => p.id));

    const a1 = createAuction('rcb', 101);
    const a2 = createAuction('rcb', 202);
    simulateRemaining(a1, makeRng(101));
    simulateRemaining(a2, makeRng(202));

    const buyers1 = new Map(a1.sales.map((s) => [s.playerId, `${s.team}:${s.price}`]));
    let diff = 0;
    for (const s of a2.sales) {
      if (buyers1.has(s.playerId) && buyers1.get(s.playerId) !== `${s.team}:${s.price}`) diff++;
    }
    expect(diff).toBeGreaterThan(80);

    // Random subset selection inside the same category lot across independent RNGs.
    const subsets = new Set<string>();
    for (let k = 0; k < 8; k++) {
      const test = createAuction('csk', 42);
      for (let i = 0; i < test.pool.length; i++) {
        skipCurrentLot(test, makeRng(900 + i));
        advanceLot(test, makeRng(950 + i));
      }
      const targetCat = wheelCategories(test).find((o) => !o.disabled)!.id;
      const startLen = test.pool.length;
      spinNextLot(test, makeRng(1000 + k * 37), targetCat);
      subsets.add(test.pool.slice(startLen).map((p) => p.id).join(','));
    }
    expect(subsets.size).toBeGreaterThan(1);

    // Every franchise finishes with a competitive, balanced Playing XI.
    const xiStrengths = a1.franchises.map((f) => {
      const xi = pickPlayingXI(f.squad);
      return xi.reduce((sum, p) => sum + overall(p), 0) / xi.length;
    });
    expect(Math.max(...xiStrengths) - Math.min(...xiStrengths)).toBeLessThan(12);
  });
});

describe('logical AI bidding & instant lot skip', () => {
  it('prices stars monotonically higher than mid/bench players and avoids keeper/AR hoarding', () => {
    const s = createAuction('rcb', 11);
    simulateRemaining(s, makeRng(11));

    const sold = s.franchises.flatMap((f) =>
      f.squad.map((p) => ({ ovr: overall(p), price: p.soldPrice ?? 0, base: p.basePrice })),
    );
    const avg = (lo: number, hi: number) => {
      const sub = sold.filter((x) => x.ovr >= lo && x.ovr <= hi);
      return sub.reduce((sum, x) => sum + x.price, 0) / Math.max(1, sub.length);
    };

    expect(avg(83, 100)).toBeGreaterThan(avg(75, 82));
    expect(avg(75, 82)).toBeGreaterThan(avg(65, 74));
    expect(avg(65, 74)).toBeGreaterThan(avg(0, 64));

    for (const f of s.franchises) {
      const c = roleCounts(f.squad);
      expect(f.squad.length).toBeGreaterThanOrEqual(MIN_SQUAD);
      expect(f.squad.length).toBeLessThanOrEqual(MAX_SQUAD);
      expect(f.overseasCount).toBeLessThanOrEqual(MAX_OVERSEAS);
      expect(c.WK).toBeLessThanOrEqual(3);
      expect(c.AR).toBeLessThanOrEqual(6);
      expect(isSquadValid(f)).toBe(true);
      const spent = f.squad.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);
      expect(spent + f.purseRemaining).toBe(STARTING_PURSE);
    }
  });

  it('has zero hardcoded team, rivalry, country, or player-type bias across all 10 franchises', () => {
    const sample = createAuction('csk', 7).pool;
    const base = FRANCHISES[0];
    for (const f of FRANCHISES) {
      expect(f.wRole).toBe(base.wRole);
      expect(f.wSkill).toBe(base.wSkill);
      expect(f.wStar).toBe(base.wStar);
      expect(f.aggression).toBe(1);
      expect(f.rivals).toHaveLength(0);
      expect(f.lateSurge).toBeFalsy();
      for (const p of sample) expect(f.affinity(p)).toBe(0);
    }
  });

  it('skipCurrentLot settles only the active lot and holds the final price and buyer until advanceLot', () => {
    const s = createAuction('rcb', 7);
    const first = currentPlayer(s)!;
    skipCurrentLot(s, makeRng(7));

    expect(s.lotIndex).toBe(0);
    expect(s.stage === 'sold' || s.stage === 'unsold').toBe(true);
    expect(s.holdResult).toBe(true);
    if (s.stage === 'sold') {
      expect(s.holderId).not.toBeNull();
      expect(s.currentBid).toBeGreaterThanOrEqual(first.basePrice);
      const winner = s.franchises.find((f) => f.id === s.holderId)!;
      expect(winner.squad.some((p) => p.id === first.id && p.soldPrice === s.currentBid)).toBe(true);
    }

    // Clock stays paused on the settled result so the user can clearly read who bought the player.
    tick(s, 10, makeRng(8));
    expect(s.lotIndex).toBe(0);
    expect(s.stage === 'sold' || s.stage === 'unsold').toBe(true);

    advanceLot(s, makeRng(9));
    expect(s.lotIndex).toBe(1);
    expect(s.stage).toBe('intro');
    expect(s.holdResult).toBe(false);
  });
});
