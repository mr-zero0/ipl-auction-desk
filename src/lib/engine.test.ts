import { describe, expect, it } from 'vitest';
import { createAuction, currentPlayer, simulateRemaining, teamOf, tick, userBid, userBidBlock } from './engine';
import { makeRng } from './rng';
import { isSquadValid, MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD, STARTING_PURSE } from './rules';

describe('auction engine', () => {
  it('opens every franchise on 120 Cr with an empty squad', () => {
    const s = createAuction('csk', 1);
    expect(s.franchises).toHaveLength(10);
    for (const f of s.franchises) {
      expect(f.purseRemaining).toBe(STARTING_PURSE);
      expect(f.squad).toHaveLength(0);
    }
    expect(s.pool.length).toBeGreaterThanOrEqual(5);
    expect(s.pool.length + (s.remaining?.length ?? 0)).toBeGreaterThan(250);
  });

  it('resets the clock when the user bids and sells at the hammer', () => {
    const s = createAuction('csk', 2);
    const never = () => 0.999;
    // Park the AI so only the user acts.
    tick(s, 3, never);
    expect(s.stage).toBe('bidding');
    s.aiTimer = 999;
    tick(s, 4, never);
    expect(userBidBlock(s)).toBeNull();
    expect(userBid(s, 1, never)).toBe(true);
    s.aiTimer = 999;
    expect(s.clock).toBe(10);
    expect(userBidBlock(s)).toBe('HOLDING');
    const player = currentPlayer(s);
    tick(s, 6, never);
    expect(s.calledOnce).toBe(true);
    tick(s, 5, never);
    expect(s.stage).toBe('sold');
    const csk = teamOf(s, 'csk');
    expect(csk.squad[0].id).toBe(player?.id);
    expect(csk.purseRemaining).toBe(STARTING_PURSE - (player?.basePrice ?? 0));
  });

  it('marks a player unsold when nobody bids', () => {
    const s = createAuction('csk', 3);
    const never = () => 0.999;
    tick(s, 3, never);
    s.aiTimer = 999;
    tick(s, 10.5, never);
    expect(s.stage).toBe('unsold');
    expect(s.unsold).toHaveLength(1);
  });

  it.each([11, 22, 33, 44, 55])('finishes a full auction with ten legal squads (seed %i)', (seed) => {
    const s = createAuction('rcb', seed);
    simulateRemaining(s, makeRng(seed));
    expect(s.done).toBe(true);
    for (const f of s.franchises) {
      expect(f.squad.length, f.code).toBeGreaterThanOrEqual(MIN_SQUAD);
      expect(f.squad.length, f.code).toBeLessThanOrEqual(MAX_SQUAD);
      expect(f.overseasCount, f.code).toBeLessThanOrEqual(MAX_OVERSEAS);
      expect(f.purseRemaining, f.code).toBeGreaterThanOrEqual(0);
      expect(isSquadValid(f), f.code).toBe(true);
      const spent = f.squad.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);
      expect(spent + f.purseRemaining).toBe(STARTING_PURSE);
    }
    const ids = s.franchises.flatMap((f) => f.squad.map((p) => p.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
