import { it } from 'vitest';
import { measure } from './measure';
import { makeLeague } from './testkit';
import { benchmarks } from './rates';

it('scratch: measure', () => {
  const m = measure({ teams: makeLeague(), matches: 1500, seed: 7, perBall: true });
  const r = (x: number, d = 3) => Number(x.toFixed(d));
  console.log('ms/match', r(m.msPerMatch));
  console.log('first', JSON.stringify(m.first, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('real ', JSON.stringify({ mean: benchmarks.innings.first.mean, sd: benchmarks.innings.first.sd, share200: benchmarks.innings.first.share200, allOut: benchmarks.innings.first.allOutRate, wickets: benchmarks.innings.first.wickets, extras: benchmarks.innings.first.extras }));
  console.log('second', JSON.stringify(m.second, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('real  ', JSON.stringify({ mean: benchmarks.innings.second.mean, sd: benchmarks.innings.second.sd, allOut: benchmarks.innings.second.allOutRate, wickets: benchmarks.innings.second.wickets, balls: benchmarks.innings.second.ballsFaced }));
  console.log('results', JSON.stringify(m.results, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('toss', JSON.stringify(m.toss, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('individual', JSON.stringify(m.individual, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('bowling', JSON.stringify(m.bowling, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('overall', JSON.stringify(m.overall, (k, v) => (typeof v === 'number' ? r(v, 4) : v)));
  console.log('dismissals', JSON.stringify(m.dismissals, (k, v) => (typeof v === 'number' ? r(v) : v)));
  console.log('teams', Object.entries(m.teams).map(([id, t]) => `${id} ${(t.won / t.played).toFixed(2)}`).join(' '));
  console.log('venues', Object.entries(m.venues).map(([id, v]) => `${id.slice(0, 8)} ${v.firstInningsMean.toFixed(0)}/${v.chaseSuccess.toFixed(2)}`).join(' '));
  const keys = ['pp', 'mid', 'death'] as const;
  for (let i = 0; i < 2; i++) for (let p = 0; p < 3; p++) {
    const sim = m.perBall![i][p];
    const real = benchmarks.phases[i === 0 ? '1' : '2'][keys[p]];
    console.log(`inn${i + 1} ${keys[p]} sim rr ${sim.runRate.toFixed(2)} real ${real.runRate} | 4s ${sim.bat[4].toFixed(4)}/${real.bat['4']} 6s ${sim.bat[6].toFixed(4)}/${real.bat['6']} wkt ${sim.wicket.toFixed(4)}/${real.wicket} dot0 ${sim.bat[0].toFixed(3)}/${real.bat['0']} wide ${sim.wide.toFixed(4)}/${real.wide}`);
  }
}, 600000);
