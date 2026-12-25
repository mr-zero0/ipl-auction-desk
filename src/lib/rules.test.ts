import { describe, expect, it } from 'vitest';
import { bidBlock, bidIncrement, maxAffordableBid, nextBidAmount, roleDeficit } from './rules';
import type { Franchise, Player, Role } from './types';

let n = 0;
function player(role: Role, extra: Partial<Player> = {}): Player {
  return {
    id: `p${n++}`,
    name: 'Test',
    country: 'India',
    isOverseas: false,
    isCapped: true,
    role,
    basePrice: 30,
    stats: { matches: 0, runs: 0, strikeRate: 0, wickets: 0, economy: 0 },
    bat: 50,
    bowl: 50,
    set: 'T',
    ...extra,
  };
}

function team(squad: Player[], purse: number): Franchise {
  return {
    id: 't',
    name: 'T',
    code: 'T',
    primaryColor: '#000',
    secondaryColor: '#fff',
    purseRemaining: purse,
    squad,
    overseasCount: squad.filter((p) => p.isOverseas).length,
    archetype: '',
  };
}

describe('bid ladder', () => {
  it('uses the official tiers', () => {
    expect(bidIncrement(30)).toBe(5);
    expect(bidIncrement(95)).toBe(5);
    expect(bidIncrement(100)).toBe(10);
    expect(bidIncrement(200)).toBe(20);
    expect(bidIncrement(500)).toBe(25);
    expect(bidIncrement(2000)).toBe(25);
  });

  it('opens at base price and then climbs', () => {
    expect(nextBidAmount(null, 200)).toBe(200);
    expect(nextBidAmount(200, 200)).toBe(220);
    expect(nextBidAmount(95, 30)).toBe(100);
    expect(nextBidAmount(480, 30, 2)).toBe(525);
  });
});

describe('reserve safeguard', () => {
  it('holds 90L back when buying player 15', () => {
    const squad = Array.from({ length: 14 }, () => player('BAT'));
    const f = team(squad, 500);
    expect(maxAffordableBid(f)).toBe(410);
    expect(bidBlock(f, player('BOWL', { bowlingType: 'PACE' }), 415)).toBe('RESERVE');
  });

  it('needs no reserve once 18 are signed', () => {
    const f = team(Array.from({ length: 18 }, () => player('BAT')), 500);
    expect(maxAffordableBid(f)).toBe(500);
  });
});

describe('squad limits', () => {
  it('blocks a ninth overseas player', () => {
    const squad = Array.from({ length: 8 }, () => player('BAT', { isOverseas: true }));
    expect(bidBlock(team(squad, 5000), player('AR', { isOverseas: true }), 100)).toBe('OVERSEAS_FULL');
  });

  it('blocks a 26th player', () => {
    const squad = Array.from({ length: 25 }, () => player('BAT'));
    expect(bidBlock(team(squad, 5000), player('AR'), 100)).toBe('SQUAD_FULL');
  });

  it('counts the full role deficit of an empty squad', () => {
    expect(roleDeficit([])).toBe(14);
  });

  it('requires two spinners and two quicks among the bowlers', () => {
    const squad = [
      ...Array.from({ length: 5 }, () => player('BOWL', { bowlingType: 'PACE' })),
      ...Array.from({ length: 5 }, () => player('BAT')),
      player('WK'),
      player('WK'),
      player('AR'),
      player('AR'),
    ];
    expect(roleDeficit(squad)).toBe(2);
  });

  it('blocks a signing that leaves no room for required roles', () => {
    const squad = Array.from({ length: 12 }, () => player('BAT'));
    // 12 batters: 13 slots left, 9 still required. A 17th batter would leave 8 slots for 9 roles.
    const sixteen = [...squad, ...Array.from({ length: 4 }, () => player('BAT'))];
    expect(bidBlock(team(sixteen, 5000), player('BAT'), 100)).toBe('ROLE_BALANCE');
    expect(bidBlock(team(sixteen, 5000), player('WK'), 100)).toBeNull();
  });
});
