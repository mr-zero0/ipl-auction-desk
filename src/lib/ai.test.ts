import { describe, expect, it } from 'vitest';
import { buildAuctionPool, overall } from '@/data/players';
import {
  advanceLot, createAuction, currentPlayer, lotCategories, simulateRemaining, skipCurrentLot, tick,
} from './engine';
import { makeRng } from './rng';
import { isSquadValid, MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD, roleCounts, STARTING_PURSE } from './rules';
import { pickPlayingXI } from './sim';

describe('5-player Indian/Foreign category lots & balanced randomness', () => {
  it('groups players into LOT 1..N of ~5 players alternating Indian & Foreign roles, then Uncapped Indian', () => {
    const pool = buildAuctionPool(101);
    const cats = lotCategories(pool);
    const codes = cats.map((c) => c.setCode);
    const names = cats.map((c) => c.set);

    expect(codes[0]).toBe('LOT 1');
    expect(names[0]).toContain('Indian Wicketkeepers');
    expect(codes[1]).toBe('LOT 2');
    expect(names[1]).toContain('Foreign Wicketkeepers');
    expect(codes[2]).toBe('LOT 3');
    expect(names[2]).toContain('Indian Batters');
    expect(codes[3]).toBe('LOT 4');
    expect(names[3]).toContain('Foreign Batters');
    expect(names[4]).toContain('Indian All-Rounders');
    expect(names[5]).toContain('Foreign All-Rounders');
    expect(names[6]).toContain('Indian Fast Bowlers');
    expect(names[7]).toContain('Foreign Fast Bowlers');
    expect(names[8]).toContain('Indian Spinners');
    expect(names[9]).toContain('Foreign Spinners');

    // First 10 lots each hold 5 players.
    for (let i = 0; i < 10; i++) expect(cats[i].count, codes[i]).toBe(5);
    // Uncapped Indian lots appear after all capped lots and hold exclusively uncapped Indian players.
    const firstUncIdx = pool.findIndex((p) => !p.isCapped);
    expect(firstUncIdx).toBeGreaterThan(0);
    for (let i = firstUncIdx; i < pool.length; i++) {
      expect(pool[i].isCapped, pool[i].name).toBe(false);
      expect(pool[i].isOverseas, pool[i].name).toBe(false);
      expect(pool[i].set, pool[i].name).toContain('Uncapped Indian');
    }
    expect(cats.reduce((sum, c) => sum + c.count, 0)).toBe(pool.length);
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
