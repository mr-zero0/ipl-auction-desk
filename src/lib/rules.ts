import type { Franchise, Player } from './types';

export const STARTING_PURSE = 12000;
export const MIN_SQUAD = 18;
export const MAX_SQUAD = 25;
export const MAX_OVERSEAS = 8;
export const MAX_OVERSEAS_XI = 4;
export const RESERVE_PER_SLOT = 30;

export const ROLE_MIN = { WK: 2, BAT: 5, AR: 2, BOWL: 5, SPIN: 2, PACE: 2 } as const;

/** Official stepped ladder: 5L below 1Cr, 10L to 2Cr, 20L to 5Cr, 25L above. */
export function bidIncrement(current: number): number {
  if (current < 100) return 5;
  if (current < 200) return 10;
  if (current < 500) return 20;
  return 25;
}

/** The opening bid is the base price itself; later bids climb the ladder. */
export function nextBidAmount(currentBid: number | null, basePrice: number, steps = 1): number {
  let amount = currentBid === null ? basePrice : currentBid + bidIncrement(currentBid);
  for (let i = 1; i < steps; i++) amount += bidIncrement(amount);
  return amount;
}

export interface RoleCounts {
  WK: number;
  BAT: number;
  AR: number;
  BOWL: number;
  SPIN: number;
  PACE: number;
}

export function roleCounts(squad: Player[]): RoleCounts {
  const c: RoleCounts = { WK: 0, BAT: 0, AR: 0, BOWL: 0, SPIN: 0, PACE: 0 };
  for (const p of squad) {
    c[p.role]++;
    if (p.role === 'BOWL' && p.bowlingType) c[p.bowlingType]++;
  }
  return c;
}

/** Fewest further signings needed to satisfy every role minimum. */
export function roleDeficit(squad: Player[]): number {
  const c = roleCounts(squad);
  const bowlers = Math.max(
    ROLE_MIN.BOWL - c.BOWL,
    Math.max(0, ROLE_MIN.SPIN - c.SPIN) + Math.max(0, ROLE_MIN.PACE - c.PACE),
    0,
  );
  return (
    Math.max(0, ROLE_MIN.WK - c.WK) +
    Math.max(0, ROLE_MIN.BAT - c.BAT) +
    Math.max(0, ROLE_MIN.AR - c.AR) +
    bowlers
  );
}

/** Purse that must stay untouched after buying one more player: (slots still short of 18) x 30L. */
export function reserveAfterNextBuy(squadSize: number): number {
  return Math.max(0, MIN_SQUAD - (squadSize + 1)) * RESERVE_PER_SLOT;
}

export function currentReserve(squadSize: number): number {
  return Math.max(0, MIN_SQUAD - squadSize) * RESERVE_PER_SLOT;
}

export function maxAffordableBid(f: Franchise): number {
  return f.purseRemaining - reserveAfterNextBuy(f.squad.length);
}

export type BidBlock = 'SQUAD_FULL' | 'OVERSEAS_FULL' | 'PURSE' | 'RESERVE' | 'ROLE_BALANCE';

/** Returns why a franchise cannot bid this amount on this player, or null when the bid is legal. */
export function bidBlock(f: Franchise, player: Player, amount: number): BidBlock | null {
  if (f.squad.length >= MAX_SQUAD) return 'SQUAD_FULL';
  if (player.isOverseas && f.overseasCount >= MAX_OVERSEAS) return 'OVERSEAS_FULL';
  if (amount > f.purseRemaining) return 'PURSE';
  if (amount > maxAffordableBid(f)) return 'RESERVE';
  const slotsAfter = MAX_SQUAD - (f.squad.length + 1);
  if (roleDeficit([...f.squad, player]) > slotsAfter) return 'ROLE_BALANCE';
  return null;
}

export const BLOCK_MESSAGE: Record<BidBlock, string> = {
  SQUAD_FULL: 'Squad is full (25)',
  OVERSEAS_FULL: 'Overseas quota full (8)',
  PURSE: 'Not enough purse',
  RESERVE: 'Breaks the 30L-per-slot reserve',
  ROLE_BALANCE: 'Leaves no room for required roles',
};

export function isSquadValid(f: Franchise): boolean {
  return (
    f.squad.length >= MIN_SQUAD &&
    f.squad.length <= MAX_SQUAD &&
    f.overseasCount <= MAX_OVERSEAS &&
    roleDeficit(f.squad) === 0
  );
}

export function formatMoney(lakhs: number): string {
  if (lakhs >= 100) return `₹${(lakhs / 100).toFixed(2)} Cr`;
  return `₹${lakhs} L`;
}

export function formatCr(lakhs: number): string {
  return (lakhs / 100).toFixed(2);
}
