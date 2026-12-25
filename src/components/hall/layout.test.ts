import { describe, expect, it } from 'vitest';
import { indexTablesByTeam, TABLES, tablesForSeed } from './layout';

describe('per-auction table seating', () => {
  it('is deterministic for a given seed and keeps all 10 unique teams on the 10 physical floor slots', () => {
    const a1 = tablesForSeed(42);
    const a2 = tablesForSeed(42);
    expect(a1.map((t) => t.team.id)).toEqual(a2.map((t) => t.team.id));
    expect(new Set(a1.map((t) => t.team.id)).size).toBe(TABLES.length);
    expect(a1.map((t) => [t.x, t.z, t.angle])).toEqual(TABLES.map((t) => [t.x, t.z, t.angle]));
  });

  it('randomizes franchise table positions and user POV across different seeds', () => {
    const orderings = new Set([101, 202, 303, 404, 505].map((seed) => tablesForSeed(seed).map((t) => t.team.id).join(',')));
    expect(orderings.size).toBeGreaterThan(3);

    const by1 = indexTablesByTeam(tablesForSeed(101));
    const by2 = indexTablesByTeam(tablesForSeed(202));
    const changed = TABLES.filter((slot) => by1[slot.team.id].x !== by2[slot.team.id].x || by1[slot.team.id].z !== by2[slot.team.id].z);
    expect(changed.length).toBeGreaterThan(0);
    expect(by1.csk.team.id).toBe('csk');
  });

  it('returns the default layout when seed is omitted', () => {
    expect(tablesForSeed()).toBe(TABLES);
  });
});
