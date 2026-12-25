import type { DeliveryPlan } from './flight';

/** The delivery on screen and how far into it the scene is. Shared by reference between the scene's parts. */
export interface Playback {
  plan: DeliveryPlan | null;
  /** Seconds of delivery time. */
  t: number;
  done: boolean;
}

export const newPlayback = (): Playback => ({ plan: null, t: 0, done: true });

/** Live numbers of the running scene, for the lab route and for diagnosing a slow device. */
export const stadiumStats = {
  fps: 0,
  frames: 0,
  /** 2 full effects, 1 lighter, 0 no post-processing. */
  tier: 2,
  shot: 'idle',
  planId: null as string | null,
  t: 0,
  photographic: false,
};
