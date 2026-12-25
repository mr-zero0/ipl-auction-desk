import { useSyncExternalStore } from 'react';
import type { CamName, Quality } from './types';

/**
 * Overrides for the hall that are not part of HallProps: the lab page (and nothing else) sets
 * them to lock a camera or a quality tier, so that frames can be captured consistently.
 */
export interface HallControl {
  cam: CamName;
  quality: Quality | 'auto';
}

let control: HallControl = { cam: 'auto', quality: 'auto' };
const listeners = new Set<() => void>();

export function setHallControl(next: Partial<HallControl>): void {
  const merged = { ...control, ...next };
  if (merged.cam === control.cam && merged.quality === control.quality) return;
  control = merged;
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const snapshot = () => control;

export function useHallControl(): HallControl {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** What the hall is doing right now; published as window.__hall for the lab page and screenshots. */
export interface HallReport {
  /** Frames per second over the last measuring window (0 until the first window closes). */
  fps: number;
  quality: Quality;
  /** The shot on air. */
  cam: string;
  /** photo: the photographic hall; procedural: the generated fallback; static: no WebGL. */
  mode: 'photo' | 'procedural' | 'static';
  /** True once the photographic scene has drawn its first frames. */
  ready: boolean;
  /** Resolution scale the frame-rate governor has settled on (1 = the tier's full resolution). */
  scale: number;
  /** Elements of the photographic hall that are drawn procedurally because their asset is missing. */
  standIns: string[];
  /** Why the hall fell back, when it did. */
  note: string;
}

export const hallReport: HallReport = { fps: 0, quality: 'low', cam: 'wide', mode: 'procedural', ready: false, scale: 1, standIns: [], note: '' };

declare global {
  interface Window {
    __hall?: HallReport;
  }
}

export function publishReport(patch: Partial<HallReport>): void {
  Object.assign(hallReport, patch);
  if (typeof window !== 'undefined') window.__hall = hallReport;
}
