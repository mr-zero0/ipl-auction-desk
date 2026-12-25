import type { ScoreLine } from './types';

/** Legal balls as the scorer writes overs: 118 -> "19.4". */
export function oversText(balls: number): string {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

export function scoreText(score: ScoreLine): string {
  return `${score.runs}/${score.wickets}`;
}

export function scoreWithOvers(score: ScoreLine): string {
  return `${score.runs}/${score.wickets} (${oversText(score.balls)})`;
}

/** Runs an over; 0 before a ball is bowled. */
export function runRate(runs: number, balls: number): number {
  return balls > 0 ? (runs / balls) * 6 : 0;
}

export function strikeRateText(runs: number, balls: number): string {
  return balls > 0 ? ((runs / balls) * 100).toFixed(1) : '–';
}

export function economyText(runs: number, balls: number): string {
  return balls > 0 ? ((runs / balls) * 6).toFixed(2) : '–';
}

export function signed(value: number, digits = 3): string {
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}`;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
