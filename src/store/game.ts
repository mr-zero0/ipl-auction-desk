'use client';

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import {
  advanceLot, createAuction, simulateRemaining, skipCurrentLot, spinNextLot, tick, userBid, type AuctionState,
} from '@/lib/engine';
import type { SeasonResult } from '@/lib/types';
import { clearSavedSeason, hasSavedSeason, readSavedSeason } from './season';

export type Screen = 'select' | 'auction' | 'squads' | 'season';
/** How the tournament after the auction is played: match by match, or simulated in one go. */
export type SeasonMode = 'manual' | 'auto';

const SAVE_KEY = 'ipl-auction-save-v1';
/** Once the user passes on a lot there is nothing to wait for, so the hall plays on fast-forward. */
const PASSED_FAST_FORWARD = 6;

interface GameState {
  screen: Screen;
  auction: AuctionState | null;
  season: SeasonResult | null;
  seasonMode: SeasonMode | null;
  speed: number;
  muted: boolean;
  voice: boolean;
  start: (userId: string) => void;
  resume: () => boolean;
  tick: (seconds: number) => void;
  bid: (steps: number) => boolean;
  pass: () => void;
  skipLot: () => void;
  nextLot: () => void;
  spinCategory: (categoryId: string) => void;
  simulateRest: () => void;
  setSpeed: (speed: number) => void;
  toggleMuted: () => void;
  toggleVoice: () => void;
  goTo: (screen: Screen) => void;
  /** Leave the auction for the tournament in the chosen mode. */
  startSeason: (mode: SeasonMode) => void;
  setSeason: (season: SeasonResult) => void;
  reset: () => void;
}

function save(auction: AuctionState | null) {
  try {
    if (auction) localStorage.setItem(SAVE_KEY, JSON.stringify(auction));
    else localStorage.removeItem(SAVE_KEY);
  } catch (error) {
    // Storage can be full or blocked (private mode); the game still runs, it just cannot be resumed.
    console.warn('Could not save the auction', error);
  }
}

export function hasSavedAuction(): boolean {
  try {
    return localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

function freshSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] & 0x7fffffff;
  }
  return Math.floor(Math.random() * 2 ** 31);
}

/** Cryptographically backed uniform RNG in [0, 1) so every wheel spin, lot draw, and player order is truly random. */
function cryptoRng(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

export const useGame = create<GameState>()(
  immer((set, get) => ({
    screen: 'select',
    auction: null,
    season: null,
    seasonMode: null,
    speed: 1,
    muted: false,
    voice: false,

    start: (userId) => {
      clearSavedSeason();
      const auction = createAuction(userId, freshSeed());
      set({ auction, season: null, seasonMode: null, screen: 'auction' });
      save(auction);
    },

    resume: () => {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return false;
        const auction = JSON.parse(raw) as AuctionState;
        const savedSeason = hasSavedSeason(auction.seed) ? readSavedSeason() : null;
        if (auction.done && savedSeason) {
          set({ auction, season: null, seasonMode: savedSeason.mode, screen: 'season' });
        } else {
          set({ auction, season: null, seasonMode: null, screen: auction.done ? 'squads' : 'auction' });
        }
        return true;
      } catch (error) {
        console.warn('Saved auction could not be read', error);
        return false;
      }
    },

    tick: (seconds) => {
      const before = get().auction;
      if (!before || before.done) return;
      const lotKey = `${before.round}:${before.lotIndex}`;
      set((s) => {
        if (!s.auction) return;
        tick(s.auction, seconds * s.speed * (s.auction.userPassed ? PASSED_FAST_FORWARD : 1), cryptoRng);
      });
      const after = get().auction;
      if (after && (after.done || `${after.round}:${after.lotIndex}` !== lotKey)) save(after);
    },

    bid: (steps) => {
      let placed = false;
      set((s) => {
        if (s.auction) placed = userBid(s.auction, steps, cryptoRng);
      });
      return placed;
    },

    pass: () =>
      set((s) => {
        if (s.auction && s.auction.holderId !== s.auction.userId) s.auction.userPassed = true;
      }),

    skipLot: () => {
      set((s) => {
        if (s.auction && !s.auction.done) skipCurrentLot(s.auction, cryptoRng);
      });
      save(get().auction);
    },

    nextLot: () => {
      set((s) => {
        if (s.auction && !s.auction.done) advanceLot(s.auction, cryptoRng);
      });
      save(get().auction);
    },

    spinCategory: (categoryId) => {
      set((s) => {
        if (s.auction && !s.auction.done) spinNextLot(s.auction, cryptoRng, categoryId);
      });
      save(get().auction);
    },

    simulateRest: () => {
      set((s) => {
        if (s.auction) simulateRemaining(s.auction, cryptoRng);
      });
      save(get().auction);
    },

    setSpeed: (speed) => set({ speed }),
    toggleMuted: () => set((s) => ({ muted: !s.muted })),
    toggleVoice: () => set((s) => ({ voice: !s.voice })),
    goTo: (screen) => set({ screen }),
    startSeason: (mode) => {
      const current = get().auction;
      if (current && !hasSavedSeason(current.seed)) clearSavedSeason();
      set({ seasonMode: mode, screen: 'season' });
    },
    setSeason: (season) => set({ season }),

    reset: () => {
      save(null);
      clearSavedSeason();
      set({ auction: null, season: null, seasonMode: null, screen: 'select' });
    },
  })),
);
