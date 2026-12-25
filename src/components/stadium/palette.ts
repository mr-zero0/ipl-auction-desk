/** The app's design tokens (src/app/globals.css) for use inside the 3D scene. */
export const TOKENS = {
  ink: '#060a13',
  panel: '#0e1626',
  text: '#eaf0ff',
  muted: '#93a0bd',
  gold: '#e8b84b',
  go: '#34d399',
  warn: '#fbbf24',
  stop: '#f87171',
} as const;

/** Colour of a shot in the wagon wheel and of the ball's trail off the bat. */
export function runsColor(runs: number): string {
  if (runs >= 6) return TOKENS.stop;
  if (runs >= 4) return TOKENS.gold;
  if (runs === 3) return TOKENS.go;
  if (runs === 2) return TOKENS.text;
  return TOKENS.muted;
}

export const RUNS_LEGEND: { label: string; color: string }[] = [
  { label: '1', color: runsColor(1) },
  { label: '2', color: runsColor(2) },
  { label: '3', color: runsColor(3) },
  { label: '4', color: runsColor(4) },
  { label: '6', color: runsColor(6) },
];
