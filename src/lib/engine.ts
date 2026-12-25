import { FRANCHISES } from '@/data/franchises';
import { buildAuctionPool, overall } from '@/data/players';
import { pickAiBidder, type AuctionContext } from './ai';
import { makeRng, shuffle } from './rng';
import {
  bidBlock, formatMoney, MAX_OVERSEAS, MIN_SQUAD, nextBidAmount, RESERVE_PER_SLOT, ROLE_MIN, roleCounts,
  roleDeficit, STARTING_PURSE, type BidBlock,
} from './rules';
import type { BidEvent, Franchise, Player } from './types';

export type LotStage = 'intro' | 'bidding' | 'sold' | 'unsold';
export type FxKind = 'intro' | 'bid' | 'once' | 'twice' | 'sold' | 'unsold';

export const INTRO_SECONDS = 3;
export const BID_CLOCK_SECONDS = 10;
const SOLD_HOLD_SECONDS = 2.4;
const UNSOLD_HOLD_SECONDS = 1.4;
const MAX_ROUNDS = 3;
const TICKER_LENGTH = 24;

export interface SaleRecord {
  playerId: string;
  name: string;
  team: string;
  price: number;
}

export interface AuctionState {
  seed: number;
  userId: string;
  franchises: Franchise[];
  pool: Player[];
  lotIndex: number;
  round: number;
  stage: LotStage;
  stageTime: number;
  clock: number;
  currentBid: number | null;
  holderId: string | null;
  aiTimer: number;
  calledOnce: boolean;
  calledTwice: boolean;
  userPassed: boolean;
  bids: BidEvent[];
  unsold: Player[];
  sales: SaleRecord[];
  ticker: string[];
  callout: string;
  fx: { seq: number; kind: FxKind };
  done: boolean;
  /** True when the user skipped straight to the lot outcome; holds the result on screen until Next lot. */
  holdResult?: boolean;
  /** Players handed out at the floor price after the hammer fell on the last lot. */
  allocated: SaleRecord[];
}

export function createAuction(userId: string, seed: number): AuctionState {
  const state: AuctionState = {
    seed,
    userId,
    franchises: FRANCHISES.map((f) => ({
      id: f.id, name: f.name, code: f.code, primaryColor: f.primaryColor, secondaryColor: f.secondaryColor,
      purseRemaining: STARTING_PURSE, squad: [], overseasCount: 0, archetype: f.archetype,
    })),
    pool: buildAuctionPool(seed),
    lotIndex: 0,
    round: 1,
    stage: 'intro',
    stageTime: 0,
    clock: BID_CLOCK_SECONDS,
    currentBid: null,
    holderId: null,
    aiTimer: 1,
    calledOnce: false,
    calledTwice: false,
    userPassed: false,
    bids: [],
    unsold: [],
    sales: [],
    ticker: ['Welcome to the IPL Mega Auction. Ten franchises, ₹120 Cr each.'],
    callout: '',
    fx: { seq: 0, kind: 'intro' },
    done: false,
    allocated: [],
  };
  openLot(state);
  return state;
}

export function currentPlayer(s: AuctionState): Player | undefined {
  return s.pool[s.lotIndex];
}

export function teamOf(s: AuctionState, id: string): Franchise {
  const team = s.franchises.find((f) => f.id === id);
  if (!team) throw new Error(`Unknown franchise ${id}`);
  return team;
}

export interface LotCategorySummary {
  set: string;
  setCode: string;
  startIndex: number;
  count: number;
}

/** Groups the contiguous auction pool into ordered IPL category lots for the lot-schedule drawer. */
export function lotCategories(pool: Player[]): LotCategorySummary[] {
  const out: LotCategorySummary[] = [];
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    const prev = out[out.length - 1];
    if (prev && prev.set === p.set) {
      prev.count++;
    } else {
      out.push({ set: p.set, setCode: p.setCode ?? '', startIndex: i, count: 1 });
    }
  }
  return out;
}

function context(s: AuctionState): AuctionContext {
  const recentBidders: string[] = [];
  for (let i = s.bids.length - 1; i >= 0 && recentBidders.length < 2; i--) {
    const id = s.bids[i].franchiseId;
    if (id !== s.holderId && !recentBidders.includes(id)) recentBidders.push(id);
  }
  return {
    progress: s.round > 1 ? 1 : s.lotIndex / Math.max(1, s.pool.length - 1),
    accelerated: s.round > 1,
    seed: s.seed,
    recentBidders,
  };
}

function emit(s: AuctionState, kind: FxKind, callout: string) {
  s.fx = { seq: s.fx.seq + 1, kind };
  s.callout = callout;
}

function news(s: AuctionState, line: string) {
  s.ticker.push(line);
  if (s.ticker.length > TICKER_LENGTH) s.ticker.splice(0, s.ticker.length - TICKER_LENGTH);
}

function openLot(s: AuctionState) {
  const p = currentPlayer(s);
  if (!p) return;
  s.stage = 'intro';
  s.stageTime = 0;
  s.clock = BID_CLOCK_SECONDS;
  s.currentBid = null;
  s.holderId = null;
  s.calledOnce = false;
  s.calledTwice = false;
  s.userPassed = false;
  s.holdResult = false;
  s.bids = [];
  emit(s, 'intro', `${p.name}, ${p.country}. Base price ${formatMoney(p.basePrice)}.`);
}

function placeBid(s: AuctionState, franchiseId: string, amount: number, rng: () => number) {
  const p = currentPlayer(s);
  if (!p) return;
  const team = teamOf(s, franchiseId);
  const war = s.bids.length === 11;
  s.currentBid = amount;
  s.holderId = franchiseId;
  s.clock = BID_CLOCK_SECONDS;
  s.calledOnce = false;
  s.calledTwice = false;
  s.bids.push({
    id: `${p.id}-${s.bids.length}`, playerId: p.id, franchiseId, amount, timestamp: Date.now(),
    isUser: franchiseId === s.userId,
  });
  // Big-money bids get a slightly longer pause, the way a real table confers before going again.
  s.aiTimer = 0.45 + rng() * 1.45 + (amount >= 1000 ? rng() * 1.0 : 0);
  emit(s, 'bid', `${formatMoney(amount)} with ${team.name}.`);
  news(s, `${team.code} bids ${formatMoney(amount)} for ${p.name}`);
  if (war) news(s, `Bidding war erupts for ${p.name}!`);
}

function closeLot(s: AuctionState) {
  const p = currentPlayer(s);
  if (!p) return;
  s.stageTime = 0;
  if (s.holderId && s.currentBid !== null) {
    const team = teamOf(s, s.holderId);
    team.purseRemaining -= s.currentBid;
    team.squad.push({ ...p, soldPrice: s.currentBid, soldTo: team.id });
    if (p.isOverseas) team.overseasCount++;
    s.sales.push({ playerId: p.id, name: p.name, team: team.id, price: s.currentBid });
    s.stage = 'sold';
    emit(s, 'sold', `SOLD to ${team.name} for ${formatMoney(s.currentBid)}!`);
    news(s, `SOLD: ${p.name} to ${team.code} for ${formatMoney(s.currentBid)}`);
  } else {
    s.unsold.push(p);
    s.stage = 'unsold';
    emit(s, 'unsold', `${p.name} goes UNSOLD.`);
    news(s, `UNSOLD: ${p.name}`);
  }
}

function someoneStillNeedsPlayers(s: AuctionState): boolean {
  return s.franchises.some((f) => f.squad.length < MIN_SQUAD || roleDeficit(f.squad) > 0);
}

function advance(s: AuctionState, rng: () => number) {
  s.lotIndex++;
  if (s.lotIndex < s.pool.length) {
    if (s.pool[s.lotIndex].set !== s.pool[s.lotIndex - 1].set) news(s, `Now on the floor: ${s.pool[s.lotIndex].set}`);
    openLot(s);
    return;
  }
  if (s.round < MAX_ROUNDS && s.unsold.length > 0 && someoneStillNeedsPlayers(s)) {
    s.round++;
    const accNo = s.round - 1;
    s.pool = shuffle(s.unsold, rng).map((p) => ({ ...p, set: `Accelerated Round ${accNo}`, setCode: `ACC${accNo}` }));
    s.unsold = [];
    s.lotIndex = 0;
    news(s, `Accelerated round ${accNo}: ${s.pool.length} unsold players return`);
    openLot(s);
    return;
  }
  finalize(s);
}

function missingRole(squad: Player[]): ((p: Player) => boolean) | null {
  const c = roleCounts(squad);
  if (c.WK < ROLE_MIN.WK) return (p) => p.role === 'WK';
  if (c.BAT < ROLE_MIN.BAT) return (p) => p.role === 'BAT';
  if (c.AR < ROLE_MIN.AR) return (p) => p.role === 'AR';
  if (c.SPIN < ROLE_MIN.SPIN) return (p) => p.role === 'BOWL' && p.bowlingType === 'SPIN';
  if (c.PACE < ROLE_MIN.PACE) return (p) => p.role === 'BOWL' && p.bowlingType === 'PACE';
  if (c.BOWL < ROLE_MIN.BOWL) return (p) => p.role === 'BOWL';
  return null;
}

/** After the last lot, any squad still short is topped up from the unsold pool at the 30L floor. */
function finalize(s: AuctionState) {
  const available = s.unsold.slice().sort((a, b) => overall(b) - overall(a));
  for (const team of s.franchises) {
    for (;;) {
      const roleFilter = missingRole(team.squad);
      if (!roleFilter && team.squad.length >= MIN_SQUAD) break;
      const fits = (p: Player) => !p.isOverseas || team.overseasCount < MAX_OVERSEAS;
      const idx = available.findIndex((p) => fits(p) && (!roleFilter || roleFilter(p)));
      if (idx === -1) break;
      const [p] = available.splice(idx, 1);
      const price = Math.min(RESERVE_PER_SLOT, team.purseRemaining);
      team.purseRemaining -= price;
      team.squad.push({ ...p, soldPrice: price, soldTo: team.id });
      if (p.isOverseas) team.overseasCount++;
      s.allocated.push({ playerId: p.id, name: p.name, team: team.id, price });
    }
  }
  s.unsold = available;
  s.done = true;
  s.callout = 'The auction is closed. Squads are locked.';
  news(s, 'Auction closed. All squads locked and audited.');
}

/** Advances the live auction clock. `dt` is in seconds of auction time. */
export function tick(s: AuctionState, dt: number, rng: () => number = Math.random) {
  if (s.done) return;
  const p = currentPlayer(s);
  if (!p) return;
  s.stageTime += dt;

  if (s.stage === 'intro') {
    if (s.stageTime >= INTRO_SECONDS) {
      s.stage = 'bidding';
      s.stageTime = 0;
      s.clock = BID_CLOCK_SECONDS;
      s.aiTimer = 0.6 + rng() * 2;
    }
    return;
  }

  if (s.stage === 'sold' || s.stage === 'unsold') {
    if (s.holdResult) return;
    if (s.stageTime >= (s.stage === 'sold' ? SOLD_HOLD_SECONDS : UNSOLD_HOLD_SECONDS)) advance(s, rng);
    return;
  }

  s.clock -= dt;
  s.aiTimer -= dt;
  if (s.aiTimer <= 0) {
    const bid = pickAiBidder(s.franchises, s.userId, p, s.currentBid, s.holderId, context(s), rng);
    if (bid) {
      placeBid(s, bid.franchiseId, bid.amount, rng);
      return;
    }
    s.aiTimer = 1.5;
  }

  const holder = s.holderId ? teamOf(s, s.holderId).name : null;
  if (!s.calledOnce && s.clock <= 5) {
    s.calledOnce = true;
    emit(s, 'once', holder && s.currentBid !== null
      ? `Going once at ${formatMoney(s.currentBid)} to ${holder}!`
      : `Any bids for ${p.name}?`);
  }
  if (!s.calledTwice && s.clock <= 2.5) {
    s.calledTwice = true;
    emit(s, 'twice', `Going twice! Last call for ${p.name}!`);
  }
  if (s.clock <= 0) {
    s.clock = 0;
    closeLot(s);
  }
}

/** Why the user cannot make this bid right now, or null if they can. */
export function userBidBlock(s: AuctionState, steps = 1): BidBlock | 'HOLDING' | 'CLOSED' | null {
  const p = currentPlayer(s);
  if (!p || s.done || s.stage !== 'bidding') return 'CLOSED';
  if (s.holderId === s.userId) return 'HOLDING';
  return bidBlock(teamOf(s, s.userId), p, nextBidAmount(s.currentBid, p.basePrice, steps));
}

export function userBid(s: AuctionState, steps = 1, rng: () => number = Math.random): boolean {
  if (userBidBlock(s, steps)) return false;
  const p = currentPlayer(s);
  if (!p) return false;
  s.userPassed = false;
  placeBid(s, s.userId, nextBidAmount(s.currentBid, p.basePrice, steps), rng);
  return true;
}

/**
 * Skips the bidding wait for the current lot: lets every eligible AI franchise bid logically
 * up to its ceiling, drops the hammer, and pauses on the SOLD / UNSOLD outcome so the user sees
 * the exact final price and buyer. Calling again while already on SOLD / UNSOLD advances to the next lot.
 */
export function skipCurrentLot(s: AuctionState, rng: () => number = Math.random) {
  if (s.done) return;
  const p = currentPlayer(s);
  if (!p) return;
  if (s.stage === 'sold' || s.stage === 'unsold') {
    advance(s, rng);
    return;
  }
  s.stage = 'bidding';
  for (;;) {
    const bid = pickAiBidder(s.franchises, s.userId, p, s.currentBid, s.holderId, context(s), rng);
    if (!bid) break;
    placeBid(s, bid.franchiseId, bid.amount, rng);
  }
  s.clock = 0;
  closeLot(s);
  s.holdResult = true;
}

/** Moves immediately from a settled lot (SOLD / UNSOLD) onto the next player. */
export function advanceLot(s: AuctionState, rng: () => number = Math.random) {
  if (s.done) return;
  if (s.stage === 'sold' || s.stage === 'unsold') {
    advance(s, rng);
  }
}

/** Lets the remaining franchises fight it out for the current lot with no clock, then drops the hammer. */
function resolveLotInstantly(s: AuctionState, rng: () => number) {
  const p = currentPlayer(s);
  if (!p) return;
  if (s.stage === 'intro' || s.stage === 'bidding') {
    for (;;) {
      const bid = pickAiBidder(s.franchises, s.userId, p, s.currentBid, s.holderId, context(s), rng);
      if (!bid) break;
      placeBid(s, bid.franchiseId, bid.amount, rng);
    }
    closeLot(s);
  }
  advance(s, rng);
}

/** Runs every remaining lot to completion without the user bidding. */
export function simulateRemaining(s: AuctionState, rng: () => number = Math.random) {
  while (!s.done) resolveLotInstantly(s, rng);
}

export function seededRng(seed: number) {
  return makeRng(seed);
}
