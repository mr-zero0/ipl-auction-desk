import type { TrackedBall, WagonShot } from './types';

export interface SampleDelivery {
  label: string;
  note: string;
  ball: TrackedBall;
}

/** Fixed deliveries for the lab route and the tests: one of each thing the tracker has to show. */
export const SAMPLE_DELIVERIES: SampleDelivery[] = [
  {
    label: 'Dot',
    note: 'Pace, back of a length outside off, left alone',
    ball: {
      id: 'sample-dot', bowlerType: 'PACE', speedKph: 141, rightHanded: true, length: 7.4, line: 0.38,
      atStumps: { line: 0.52, height: 1.05 }, hitsStumps: false, outcome: 'dot', runs: 0,
    },
  },
  {
    label: 'Single',
    note: 'Pace on the pads, worked to deep square leg',
    ball: {
      id: 'sample-single', bowlerType: 'PACE', speedKph: 134, rightHanded: true, length: 5.2, line: -0.08,
      atStumps: { line: -0.2, height: 0.62 }, hitsStumps: false, outcome: 'runs', runs: 1,
      shot: { angleDeg: 104, distance: 46, aerial: false },
    },
  },
  {
    label: 'Four',
    note: 'Half-volley, cover drive along the ground',
    ball: {
      id: 'sample-four', bowlerType: 'PACE', speedKph: 137, rightHanded: true, length: 3.1, line: 0.3,
      atStumps: { line: 0.36, height: 0.42 }, hitsStumps: false, outcome: 'four', runs: 4,
      shot: { angleDeg: 304, distance: 66, aerial: false },
    },
  },
  {
    label: 'Six',
    note: 'Slot ball, lofted over long-on',
    ball: {
      id: 'sample-six', bowlerType: 'PACE', speedKph: 132, rightHanded: true, length: 3.6, line: 0.04,
      atStumps: { line: 0.02, height: 0.55 }, hitsStumps: false, outcome: 'six', runs: 6,
      shot: { angleDeg: 22, distance: 89, aerial: true },
    },
  },
  {
    label: 'Bowled',
    note: 'Full and quick, nips back into off stump',
    ball: {
      id: 'sample-bowled', bowlerType: 'PACE', speedKph: 146, rightHanded: true, length: 2.6, line: 0.22,
      atStumps: { line: 0.07, height: 0.46 }, hitsStumps: true, outcome: 'wicket', runs: 0,
    },
  },
  {
    label: 'Wide',
    note: 'Pace sliding down the leg side',
    ball: {
      id: 'sample-wide', bowlerType: 'PACE', speedKph: 138, rightHanded: true, length: 5.8, line: -0.72,
      atStumps: { line: -1.02, height: 0.82 }, hitsStumps: false, outcome: 'wide', runs: 1,
    },
  },
  {
    label: 'Spin',
    note: 'Leg-break, pitches on middle and turns past the edge',
    ball: {
      id: 'sample-spin', bowlerType: 'SPIN', speedKph: 87, rightHanded: true, length: 4.3, line: -0.04,
      atStumps: { line: 0.3, height: 0.68 }, hitsStumps: false, outcome: 'dot', runs: 0,
    },
  },
  {
    label: 'Left-hander',
    note: 'Left-hander drives through cover for two',
    ball: {
      id: 'sample-left', bowlerType: 'PACE', speedKph: 139, rightHanded: false, length: 3.8, line: 0.34,
      atStumps: { line: 0.4, height: 0.5 }, hitsStumps: false, outcome: 'runs', runs: 2,
      shot: { angleDeg: 58, distance: 55, aerial: false },
    },
  },
  {
    label: 'Defended',
    note: 'On middle stump, dead bat: the track runs on to show it was hitting',
    ball: {
      id: 'sample-defended', bowlerType: 'PACE', speedKph: 143, rightHanded: true, length: 5.4, line: 0.06,
      atStumps: { line: 0.01, height: 0.52 }, hitsStumps: false, outcome: 'dot', runs: 0,
    },
  },
  {
    label: 'Caught',
    note: 'Slower ball, skied to deep mid-wicket and held',
    ball: {
      id: 'sample-caught', bowlerType: 'PACE', speedKph: 118, rightHanded: true, length: 4.6, line: 0.1,
      atStumps: { line: 0.05, height: 0.74 }, hitsStumps: false, outcome: 'wicket', runs: 0,
      shot: { angleDeg: 64, distance: 58, aerial: true },
    },
  },
];

/** A plausible innings for the wagon wheel of the lab: a right-hander strong square of the wicket. */
export const SAMPLE_WAGON: WagonShot[] = [
  { angleDeg: 304, distance: 66, runs: 4, aerial: false },
  { angleDeg: 22, distance: 89, runs: 6, aerial: true },
  { angleDeg: 104, distance: 46, runs: 1, aerial: false },
  { angleDeg: 78, distance: 62, runs: 4, aerial: false },
  { angleDeg: 61, distance: 82, runs: 6, aerial: true },
  { angleDeg: 255, distance: 38, runs: 1, aerial: false },
  { angleDeg: 281, distance: 51, runs: 2, aerial: false },
  { angleDeg: 338, distance: 44, runs: 1, aerial: false },
  { angleDeg: 12, distance: 58, runs: 2, aerial: true },
  { angleDeg: 148, distance: 57, runs: 4, aerial: false },
  { angleDeg: 196, distance: 49, runs: 4, aerial: false },
  { angleDeg: 121, distance: 35, runs: 1, aerial: false },
  { angleDeg: 318, distance: 63, runs: 3, aerial: false },
  { angleDeg: 232, distance: 30, runs: 1, aerial: false },
  { angleDeg: 86, distance: 40, runs: 1, aerial: false },
  { angleDeg: 352, distance: 75, runs: 4, aerial: false },
  { angleDeg: 43, distance: 54, runs: 2, aerial: false },
  { angleDeg: 97, distance: 91, runs: 6, aerial: true },
  { angleDeg: 291, distance: 29, runs: 1, aerial: false },
  { angleDeg: 170, distance: 33, runs: 1, aerial: false },
];
