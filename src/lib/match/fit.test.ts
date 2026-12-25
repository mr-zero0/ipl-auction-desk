import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import { measure } from './measure';
import { benchmarks, CORRECTION, WIDE_CORRECTION, OVER_RUNS, OVER_WICKETS, PHASE_KEYS } from './rates';
import { makeLeague } from './testkit';

const OUT = path.join(import.meta.dirname, 'data', 'calibration.json');

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

it('fits calibration.json when MATCH_FIT=1', () => {
  if (process.env.MATCH_FIT !== '1') return;
  const teams = makeLeague();
  const matches = 2500;
  const corr = CORRECTION;
  const wide = WIDE_CORRECTION;
  const overRuns = OVER_RUNS;
  const overWickets = OVER_WICKETS;

  for (let iter = 0; iter < 8; iter += 1) {
    const m = measure({ teams, matches, seed: 101 + iter, perBall: true });
    const damp = 0.65;
    for (let i = 0; i < 2; i += 1) {
      const realInn = benchmarks.phases[i === 0 ? '1' : '2'];
      for (let p = 0; p < 3; p += 1) {
        const sim = m.perBall![i][p];
        const real = realInn[PHASE_KEYS[p]];
        const batKeys = ['0', '1', '2', '3', '4', '6'] as const;
        for (let k = 0; k < 6; k += 1) {
          const bk = batKeys[k];
          const s = sim.bat[Number(bk)];
          const r = real.bat[bk];
          if (s > 0.001 && r > 0.001) {
            corr[i][p][k] = Number(clamp(corr[i][p][k] * ((r / s) ** damp), 0.5, 2.0).toFixed(4));
          }
        }
        if (sim.wicket > 0.002 && real.wicket > 0.002) {
          corr[i][p][6] = Number(clamp(corr[i][p][6] * ((real.wicket / sim.wicket) ** damp), 0.5, 2.0).toFixed(4));
        }
        if (sim.wide > 0.002 && real.wide > 0.002) {
          wide[i][p] = Number(clamp(wide[i][p] * ((real.wide / sim.wide) ** damp), 0.5, 2.0).toFixed(4));
        }
      }
    }
    console.log(`iter ${iter + 1}: inn1=${m.first.mean.toFixed(1)} (real ${benchmarks.innings.first.mean}), inn2=${m.second.mean.toFixed(1)} (real ${benchmarks.innings.second.mean}), allOut2=${m.second.allOutRate.toFixed(3)} (real ${benchmarks.innings.second.allOutRate}), wkts1=${m.first.wickets.toFixed(2)} (real ${benchmarks.innings.first.wickets}), chase=${m.results.chaseSuccess.toFixed(3)}`);
  }

  fs.writeFileSync(OUT, JSON.stringify({ generatedBy: 'src/lib/match/fit.test.ts', matches, correction: corr, wide, overRuns, overWickets }, null, 2) + '\n');
}, 180_000);
