// A hand-made match in Cricsheet JSON format (https://cricsheet.org/format/json/), small
// enough to score by hand. It exercises the rules the aggregator has to get right:
// wides, no-balls, byes and leg-byes, a catch, a run-out of the non-striker, a stumping
// off a wide, phases (overs 1, 8 and 17) and a Super Over that must be ignored.

const ball = (batter, bowler, nonStriker, bat, extra = {}) => {
  const extras = extra.extras ?? {};
  const extraRuns = Object.values(extras).reduce((sum, n) => sum + n, 0);
  const delivery = { batter, bowler, non_striker: nonStriker, runs: { batter: bat, extras: extraRuns, total: bat + extraRuns } };
  if (extra.extras) delivery.extras = extras;
  if (extra.wickets) delivery.wickets = extra.wickets;
  return delivery;
};

export const FIXTURE_MATCH = {
  meta: { data_version: '1.1.0', created: '2025-04-02', revision: 1 },
  info: {
    balls_per_over: 6,
    dates: ['2025-04-01'],
    season: '2025',
    teams: ['Alpha', 'Beta'],
    players: {
      Alpha: ['A One', 'A Two', 'A Three'],
      Beta: ['B One', 'B Two', 'B Three'],
    },
    registry: {
      people: { 'A One': 'a1', 'A Two': 'a2', 'A Three': 'a3', 'B One': 'b1', 'B Two': 'b2', 'B Three': 'b3', 'An Umpire': 'u1' },
    },
  },
  innings: [
    {
      team: 'Alpha',
      overs: [
        {
          over: 0,
          deliveries: [
            ball('A One', 'B One', 'A Two', 4),
            ball('A One', 'B One', 'A Two', 0, { extras: { wides: 1 } }),
            ball('A One', 'B One', 'A Two', 1),
            ball('A Two', 'B One', 'A One', 0),
            ball('A Two', 'B One', 'A One', 6),
            ball('A Two', 'B One', 'A One', 2, { extras: { noballs: 1 } }),
            ball('A Two', 'B One', 'A One', 0, {
              wickets: [{ player_out: 'A Two', kind: 'caught', fielders: [{ name: 'B Two' }] }],
            }),
            ball('A Three', 'B One', 'A One', 0, { extras: { legbyes: 1 } }),
          ],
        },
        {
          over: 7,
          deliveries: [
            ball('A One', 'B Two', 'A Three', 1),
            ball('A Three', 'B Two', 'A One', 1, {
              wickets: [{ player_out: 'A One', kind: 'run out', fielders: [{ name: 'B Three' }] }],
            }),
          ],
        },
      ],
    },
    {
      team: 'Beta',
      overs: [
        {
          over: 16,
          deliveries: [
            ball('B One', 'A One', 'B Two', 6),
            ball('B One', 'A One', 'B Two', 0, {
              extras: { wides: 1 },
              wickets: [{ player_out: 'B One', kind: 'stumped', fielders: [{ name: 'A Two' }] }],
            }),
            ball('B Two', 'A One', 'B Three', 2),
            ball('B Two', 'A One', 'B Three', 0, { extras: { byes: 4 } }),
          ],
        },
      ],
    },
    {
      team: 'Alpha',
      super_over: true,
      overs: [{ over: 0, deliveries: [ball('A Two', 'B One', 'A One', 6)] }],
    },
  ],
};
