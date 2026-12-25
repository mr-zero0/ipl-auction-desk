/**
 * Contract between the match centre and the 3D stadium view.
 *
 * Field directions use the standard wagon-wheel picture: seen from above with the
 * bowler running in from the bottom and the striker at the top end of the pitch.
 *   0 deg   straight back down the ground, past the bowler
 *   90 deg  square, to the right of the picture (leg side of a right-hander)
 *   180 deg behind the wicket
 *   270 deg square, to the left of the picture (off side of a right-hander)
 * For a left-hander off and leg swap sides; angles stay absolute.
 */
export type DeliveryOutcome = 'dot' | 'runs' | 'four' | 'six' | 'wicket' | 'wide' | 'noball' | 'bye' | 'legbye';

export interface TrackedBall {
  /** Changes with every ball; a new id starts the animation. */
  id: string;
  bowlerType: 'PACE' | 'SPIN';
  speedKph: number;
  rightHanded: boolean;
  /** Metres from the striker's stumps to where the ball pitches; null for a full toss. */
  length: number | null;
  /** Metres from the middle-stump line where it pitches; positive is the off side of this striker. */
  line: number;
  /** Where it passes the striker's stumps: metres off the middle-stump line (positive off side) and height in metres. */
  atStumps: { line: number; height: number };
  hitsStumps: boolean;
  outcome: DeliveryOutcome;
  runs: number;
  /** Present when the ball was hit somewhere worth drawing. */
  shot?: { angleDeg: number; distance: number; aerial: boolean };
}

export interface WagonShot {
  angleDeg: number;
  distance: number;
  runs: number;
  aerial: boolean;
}

export type StadiumView = 'broadcast' | 'side' | 'top';

export interface Stadium3DProps {
  /** Slug of the ground, for example "wankhede-stadium". */
  venueSlug?: string;
  /** The delivery to play; null leaves the ground idle. */
  ball: TrackedBall | null;
  /** Playback rate; 1 is close to real time. */
  speed?: number;
  view?: StadiumView;
  /** When given, the shots of an innings are drawn as a wagon wheel on the field. */
  wagon?: WagonShot[];
  night?: boolean;
  /** Called once the delivery has finished playing. */
  onBallDone?: (id: string) => void;
  className?: string;
}
