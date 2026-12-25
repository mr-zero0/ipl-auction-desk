import profilesJson from '@/data/profiles.json';
import {
  involves, nextFixture, recordMatch, seasonContext, simulateFixture, type Season, type SeasonTeam,
} from '@/components/season/league';
import type { PlayerProfiles } from '@/lib/profile-types';

const PROFILES = profilesJson as unknown as PlayerProfiles;

export type SeasonWorkerRequest = {
  season: Season;
  teams: SeasonTeam[];
  stop: 'end' | 'user';
  fixtureId?: string;
};

export type SeasonWorkerMessage =
  | { type: 'progress'; played: number; total: number }
  | { type: 'done'; season: Season }
  | { type: 'error'; message: string };

addEventListener('message', (event: MessageEvent<SeasonWorkerRequest>) => {
  try {
    const { season, teams, stop, fixtureId } = event.data;
    const ctx = seasonContext(teams, PROFILES);
    const total = season.fixtures.length;

    if (fixtureId) {
      const fixture = season.fixtures.find((f) => f.id === fixtureId);
      if (fixture && !season.results[fixture.id] && fixture.homeId && fixture.awayId) {
        recordMatch(season, fixture.id, simulateFixture(season, fixture, ctx));
      }
    } else {
      let played = Object.keys(season.results).length;
      for (;;) {
        const fixture = nextFixture(season);
        if (!fixture || (stop === 'user' && involves(fixture, season.userId))) break;
        recordMatch(season, fixture.id, simulateFixture(season, fixture, ctx));
        played += 1;
        if (played % 4 === 0 || played === total) {
          (self as unknown as Worker).postMessage({ type: 'progress', played, total } satisfies SeasonWorkerMessage);
        }
      }
    }
    (self as unknown as Worker).postMessage({ type: 'done', season } satisfies SeasonWorkerMessage);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    (self as unknown as Worker).postMessage({ type: 'error', message } satisfies SeasonWorkerMessage);
  }
});
