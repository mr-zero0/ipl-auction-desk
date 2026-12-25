import { FRANCHISE_BY_ID, type FranchiseProfile } from '@/data/franchises';
import { overall } from '@/data/players';
import { hashString, type Rng } from './rng';
import {
  bidBlock, maxAffordableBid, MIN_SQUAD, nextBidAmount, ROLE_MIN, roleCounts, roleDeficit,
} from './rules';
import type { Franchise, Player } from './types';

export interface AuctionContext {
  /** 0 at the first lot, 1 at the last lot of the main round. */
  progress: number;
  /** True during recall rounds, when short squads take anyone legal near base price. */
  accelerated: boolean;
  /** Auction seed so each auction produces fresh valuations & bidding battles while remaining reproducible. */
  seed?: number;
  /** Recent distinct bidders on the current lot (excluding holder), modelling realistic multi-paddle duels. */
  recentBidders?: string[];
}

const IDEAL = { WK: 3, BAT: 6, AR: 4, PACE: 4, SPIN: 3 } as const;
const MAX_KEEPERS = 3;
const MAX_ALLROUNDERS = 6;
const MAX_SPECIALIST_BOWL = 8;
const MAX_SPECIALIST_BAT = 7;

function needKey(p: Player): keyof typeof IDEAL {
  return p.role === 'BOWL' ? (p.bowlingType ?? 'PACE') : p.role;
}

/** Need(t, role): share of the ideal role count still missing, boosted below the mandatory minimum. */
export function roleNeed(team: Franchise, player: Player): number {
  const counts = roleCounts(team.squad);
  const key = needKey(player);
  const have = counts[key];
  const need = Math.max(0, (IDEAL[key] - have) / IDEAL[key]);
  return have < ROLE_MIN[key] ? Math.min(1.6, need * 1.65) : need;
}

/** Neutral IPL rupee valuation (in lakhs) scaled by skill, capped status, domestic scarcity and IPL volume. */
export function marketValue(player: Player): number {
  const ovr = overall(player);
  const expFactor = player.isCapped
    ? 0.92 + Math.min(0.16, player.stats.matches / 500)
    : 0.72 + Math.min(0.12, player.stats.matches / 120);
  // Capped Indian starters do not consume an overseas XI slot, so they carry a natural real-world premium.
  const domesticPremium = !player.isOverseas && player.isCapped && ovr >= 74 ? 1.1 : 1;
  const raw = 36 * Math.exp((ovr - 52) / 11.4) * expFactor * domesticPremium;
  // Soft taper above ₹18 Cr keeps marquee superstars realistic (₹19–27.5 Cr instead of flat cap pileups).
  const tapered = raw <= 1800 ? raw : 1800 + 1050 * Math.tanh((raw - 1800) / 1500);
  return Math.max(player.basePrice, tapered);
}

function starPower(player: Player): number {
  const raw = Math.min(1, Math.max(0, (overall(player) - 72) / 25));
  return player.stats.matches >= 50 ? raw : raw * 0.75;
}

function attraction(profile: FranchiseProfile, team: Franchise, player: Player): number {
  return (
    profile.wRole * roleNeed(team, player) +
    profile.wSkill * (overall(player) / 100) +
    profile.wStar * starPower(player)
  );
}

/** BudgetFactor(t): compares remaining spendable purse per mandatory slot against a healthy baseline. */
export function budgetFactor(team: Franchise): number {
  const slots = Math.max(0, MIN_SQUAD - team.squad.length);
  if (slots === 0) return 1.0;
  const spendable = maxAffordableBid(team);
  const perSlot = spendable / slots;
  // ₹4.5 Cr/slot is roomy (~1.08), ₹1.2 Cr/slot is tight (~0.65).
  return Math.min(1.08, Math.max(0.62, 0.55 + (perSlot / 450) * 0.5));
}

function roleCeilingMultiplier(team: Franchise, player: Player): number {
  const counts = roleCounts(team.squad);
  const key = needKey(player);
  const have = counts[key];
  const ovr = overall(player);
  const existingInRole = team.squad
    .filter((p) => needKey(p) === key)
    .map((p) => overall(p))
    .sort((a, b) => b - a);
  const starterOvr = existingInRole[0] ?? 0;

  // Hard logical cap: no franchise buys a 4th wicketkeeper or hordes 7+ all-rounders.
  if (key === 'WK' && have >= MAX_KEEPERS) return 0;
  if (key === 'AR' && have >= MAX_ALLROUNDERS && ovr < 85) return 0;
  // Don't spend big on extra specialist batters/bowlers once stocked.
  if (player.role === 'BOWL' && counts.BOWL >= MAX_SPECIALIST_BOWL && ovr < 84) return 0;
  if (key === 'BAT' && have >= MAX_SPECIALIST_BAT && ovr < 84) return 0;

  // Backup wicketkeeper discipline: once 2 keepers are signed (at least one starter >= 76), keep 3rd cheap.
  if (key === 'WK' && have >= 2 && starterOvr >= 76 && ovr <= starterOvr) return 0.25;

  // Diminishing returns when already holding strong starters in that role.
  if (have >= ROLE_MIN[key]) {
    if (existingInRole.length >= 2 && existingInRole[1] >= 78 && ovr < existingInRole[1]) return 0.45;
    if (have >= IDEAL[key] && ovr < starterOvr) return 0.35;
  }
  return 1;
}

/** MaxBudget(t): the franchise's private logical valuation ceiling for this player. */
export function valuationCeiling(profile: FranchiseProfile, team: Franchise, player: Player, ctx: AuctionContext): number {
  const ovr = overall(player);
  const size = team.squad.length;
  const need = roleNeed(team, player);
  const improvesRoleDeficit = roleDeficit(team.squad) > roleDeficit([...team.squad, player]);
  const mustFill = size < MIN_SQUAD || improvesRoleDeficit;
  const spendable = maxAffordableBid(team);
  if (spendable < player.basePrice) return 0;

  const roleMult = roleCeilingMultiplier(team, player);

  // Accelerated recall rounds: teams that already have valid squads only chase genuine bargains,
  // and short squads never pile up a 4th keeper or 9th bowler just to hit 18.
  if (ctx.accelerated) {
    if (roleMult === 0 && !improvesRoleDeficit) return 0;
    if (!mustFill) return ovr >= 72 && roleMult > 0.3 ? Math.min(spendable, Math.round(player.basePrice * 1.45)) : 0;
    const cap = Math.max(player.basePrice, Math.min(spendable, player.basePrice + (ovr >= 75 ? 160 : 40)));
    return cap;
  }

  if (roleMult === 0 && !improvesRoleDeficit) return 0;

  // Keep all 10 teams competitive: gently compress raw aggression while preserving distinct franchise affinities.
  const balancedAggression = 0.94 + (profile.aggression - 0.86) * (0.12 / 0.32);
  // Parity boost for unfilled roles & early-wave dampening once a team secures a top starter, so every table builds a balanced XI.
  const counts = roleCounts(team.squad);
  const key = needKey(player);
  const haveInRole = counts[key];
  const bestInRole = team.squad
    .filter((p) => needKey(p) === key)
    .reduce((max, p) => Math.max(max, overall(p)), 0);
  const parityBoost = haveInRole === 0 && !player.isOverseas ? 1.18 : haveInRole === 0 ? 1.1 : 1;
  const earlyStarterDamp = ctx.progress < 0.45 && haveInRole >= 1 && bestInRole >= 78 && key !== 'BAT' && key !== 'PACE'
    ? 0.56
    : ctx.progress < 0.45 && haveInRole >= 2 && key === 'BAT'
      ? 0.62
      : 1;

  const seedKey = ctx.seed ?? 0;
  const noise = 0.84 + 0.32 * (hashString(`${seedKey}:${profile.id}:${player.id}`) / 4294967296);
  // Subtle per-auction franchise temperament so the same team isn't identically passive/aggressive every run.
  const mood = 0.94 + 0.12 * (hashString(`${seedKey}:${profile.id}:mood`) / 4294967296);
  let ceiling =
    marketValue(player) *
    (0.56 + attraction(profile, team, player) * 0.95 + profile.affinity(player) * 0.8) *
    balancedAggression *
    parityBoost *
    earlyStarterDamp *
    mood *
    noise *
    (improvesRoleDeficit ? Math.max(0.95, roleMult) : roleMult);

  if (profile.lateSurge) ceiling *= ctx.progress < 0.35 ? 0.82 : ctx.progress > 0.6 ? 1.22 : 1;

  // Overseas slot scarcity (max 8 in squad, only 4 play in the XI).
  if (player.isOverseas) {
    if (team.overseasCount >= 6 && !improvesRoleDeficit) ceiling *= ovr >= 84 ? 0.78 : 0.45;
    else if (team.overseasCount >= 4 && !improvesRoleDeficit) ceiling *= ovr >= 86 ? 0.92 : 0.72;
  }

  if (size >= MIN_SQUAD && need === 0 && ovr < 80) ceiling *= 0.55;
  if (size >= 22 && need === 0 && ovr < 82) return 0;

  // Single-player spending fence combining purse share AND average remaining slot budget.
  const slotsLeft = Math.max(1, MIN_SQUAD - size);
  const avgPerSlot = spendable / slotsLeft;
  const share = size < 6 ? 0.25 : size < 12 ? 0.36 : size < 18 ? 0.52 : 0.7;
  const slotMultiple = ovr >= 92 ? 4.8 : ovr >= 86 ? 3.9 : ovr >= 78 ? 2.7 : ovr >= 70 ? 1.7 : 1.15;
  const hardFence = size < MIN_SQUAD
    ? Math.min(spendable * share, Math.max(player.basePrice + 10, avgPerSlot * slotMultiple))
    : spendable * share;

  ceiling = Math.min(ceiling, hardFence, spendable);
  // Keep backup keepers strictly realistic even when a team has huge cash left.
  if (needKey(player) === 'WK' && roleCounts(team.squad).WK >= 2 && ovr < 86 && !improvesRoleDeficit) {
    ceiling = Math.min(ceiling, Math.max(player.basePrice, 220));
  }
  // Never leave a ceiling strictly between 0 and base price (cannot place a legal bid anyway).
  return ceiling >= player.basePrice ? Math.round(ceiling) : 0;
}

/** U(i, t): positive only while the next legal bid stays logically below the team's ceiling. */
export function utility(
  team: Franchise,
  player: Player,
  price: number,
  holderId: string | null,
  ctx: AuctionContext,
): number {
  const profile = FRANCHISE_BY_ID[team.id];
  const ceiling = valuationCeiling(profile, team, player, ctx);
  if (ceiling <= 0 || price > ceiling) return -1;
  const base = attraction(profile, team, player);
  const rivalry = holderId && profile.rivals.includes(holderId) ? 1.08 : 1;
  const pricePenalty = base * (price / ceiling) ** 2;
  return base * budgetFactor(team) * rivalry - pricePenalty;
}

export interface AiBid {
  franchiseId: string;
  amount: number;
}

/** Asks every AI franchise whether it wants the next bid and picks one, favouring active bidding-war duellists. */
export function pickAiBidder(
  teams: Franchise[],
  userId: string | null,
  player: Player,
  currentBid: number | null,
  holderId: string | null,
  ctx: AuctionContext,
  rng: Rng,
): AiBid | null {
  const amount = nextBidAmount(currentBid, player.basePrice);
  const recent = new Set(ctx.recentBidders ?? []);
  const willing: Array<{ id: string; w: number }> = [];
  for (const team of teams) {
    if (team.id === userId || team.id === holderId) continue;
    if (bidBlock(team, player, amount)) continue;
    const u = utility(team, player, amount, holderId, ctx);
    if (u <= 0) continue;
    // Sharpen preference & reward recent bidders so real 2-3 table IPL duels form naturally.
    const duelBoost = recent.has(team.id) ? 1.45 : 1;
    willing.push({ id: team.id, w: Math.pow(u, 1.55) * duelBoost });
  }
  if (willing.length === 0) return null;
  let roll = rng() * willing.reduce((sum, item) => sum + item.w, 0);
  for (const item of willing) {
    roll -= item.w;
    if (roll <= 0) return { franchiseId: item.id, amount };
  }
  return { franchiseId: willing[willing.length - 1].id, amount };
}
