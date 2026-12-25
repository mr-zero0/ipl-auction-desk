import { describe, expect, it } from 'vitest';
import { FRANCHISES } from '@/data/franchises';
import profilesJson from '@/data/profiles.json';
import { createAuction, simulateRemaining } from '@/lib/engine';
import type { PlayerProfiles } from '@/lib/profile-types';
import { trackedBall, wagonShot } from '@/components/season/adapt';
import {
  advance, awards, bestXI, championOf, createSeason, isComplete, matchSetup, nextFixture, recordMatch, seasonContext, standings,
} from '@/components/season/league';
import { createMatch, decideToss, finishMatch, nextBall } from '@/components/season/match-api';

const PROFILES = profilesJson as unknown as PlayerProfiles;

describe('full auction -> season -> match -> awards flow', () => {
  it('completes a full 74-match manual/auto season with real profiles and tracked balls', () => {
    const auction = createAuction('rcb', 42);
    simulateRemaining(auction);
    expect(auction.done).toBe(true);

    const teams = auction.franchises.map((f) => {
      const meta = FRANCHISES.find((x) => x.id === f.id)!;
      return { id: f.id, name: meta.name, code: meta.code, squad: f.squad };
    });
    const ctx = seasonContext(teams, PROFILES);
    const season = createSeason(teams.map((t) => t.id), auction.userId, auction.seed);
    expect(season.fixtures).toHaveLength(74);

    // Step match 1 ball-by-ball with full tracking enabled (manual mode contract).
    const first = nextFixture(season)!;
    const st = createMatch(matchSetup(season, first, ctx, { detail: 'full', user: false }));
    if (st.status === 'toss') decideToss(st);
    const b0 = nextBall(st);
    expect(b0).not.toBeNull();
    expect(trackedBall(first.id, b0!, true)).not.toBeNull();
    const rest = finishMatch(st);
    const allEvents = [b0!, ...rest];
    const shots = allEvents.map((e) => wagonShot(e, true)).filter((s) => s !== null);
    expect(shots.length).toBeGreaterThan(0);
    recordMatch(season, first.id, st, [shots]);

    // Hand over to automatic simulation to complete the remaining 73 matches (including playoffs).
    const played = advance(season, ctx, 'end');
    expect(played).toBe(73);
    expect(isComplete(season)).toBe(true);

    const table = standings(season);
    expect(table).toHaveLength(10);
    expect(table.every((r) => r.played === 14)).toBe(true);

    const champion = championOf(season);
    expect(champion).not.toBeNull();
    expect(teams.some((t) => t.id === champion!.championId)).toBe(true);

    expect(awards(season)).toHaveLength(3);
    expect(bestXI(season)).toHaveLength(11);
  });
});
