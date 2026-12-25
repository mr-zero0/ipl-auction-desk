export interface HallBoard {
  set: string;
  name: string;
  amount: string;
  holder: string | null;
  status: 'UP NEXT' | 'LIVE' | 'SOLD' | 'UNSOLD';
  /** Player.key of the lot on the block; the hall looks up the photograph for the LED wall with it. */
  playerKey?: string;
  role?: string;
  country?: string;
  /** Career stat tiles shown directly on the 3D LED wall beneath the player name. */
  stats?: Array<{ label: string; value: string }>;
  bat?: number;
  bowl?: number;
  isCapped?: boolean;
  isOverseas?: boolean;
}

export interface HallProps {
  holderId: string | null;
  userId: string;
  /** Changes every time the hammer falls, to trigger the strike flash and confetti. */
  strikeSeq: number;
  urgent: boolean;
  board: HallBoard;
  /** True for first-person view from the user's lead seat at their franchise table. */
  fpp?: boolean;
  /** Seed used to randomize each franchise's table slot and first-person POV per auction. */
  layoutSeed?: number;
}

/** high and medium render the photographic hall; low is the procedural hall. */
export type Quality = 'high' | 'medium' | 'low';

/** A camera the director can cut to. "auto" hands the choice to the director. */
export type CamName = 'auto' | 'wide' | 'auctioneer' | 'table' | 'wall' | 'sweep' | 'user';

export const CAM_NAMES: CamName[] = ['auto', 'wide', 'auctioneer', 'table', 'wall', 'sweep', 'user'];
export const QUALITIES: Quality[] = ['high', 'medium', 'low'];
