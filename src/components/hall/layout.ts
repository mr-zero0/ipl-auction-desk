import { FRANCHISES, type FranchiseProfile } from '@/data/franchises';
import { makeRng, shuffle } from '@/lib/rng';

/**
 * Floor plan of the photographic hall, in metres. Y is up, the stage is at -Z and the room at +Z.
 * Everything that has to agree between the set, the people, the lights and the cameras lives here.
 */

export const STAGE = { width: 16, depth: 5.4, height: 0.5, frontZ: -2.4, backZ: -7.8 };
export const STAGE_CENTRE_Z = (STAGE.frontZ + STAGE.backZ) / 2;

/** The LED wall: a 16:5 video wall standing at the back of the stage. */
export const WALL = { width: 12.8, height: 4, z: -7.2, bottom: STAGE.height + 0.45 };
export const WALL_CENTRE_Y = WALL.bottom + WALL.height / 2;

/** The auctioneer's lectern, at stage left so that it never covers the lot on the wall. */
export const LECTERN = { x: -6.2, z: -3.5 };
/** Where the auctioneer stands (on the stage deck), facing the room, turned a little towards its middle. */
export const AUCTIONEER = { x: LECTERN.x, z: LECTERN.z - 0.52, yaw: 0.15 };
/** The sound block on the lectern that the gavel lands on (world position of the middle of its top face). */
export const GAVEL_BLOCK = { x: LECTERN.x - 0.2, y: STAGE.height + 1.133, z: LECTERN.z + 0.06 };
/** Height of the chair seats. */
export const SEAT_HEIGHT = 0.49;

export const TRUSS = { y: 6.3, z: -1.9, width: 17.6, towerX: 8.6 };

/** Carpet radius: beyond it the photographed floor of the backdrop takes over. */
export const FLOOR_RADIUS = 26;

export const TABLE = { width: 2.24, depth: 2.24, radius: 1.12, height: 0.74 };
/** Radial distance from the round table centre to the hip line of a seated delegate. */
export const SEAT_BACK = TABLE.radius + 0.34;

const ARC_CENTRE_Z = STAGE_CENTRE_Z;
const ROWS = [
  { radius: 10.2, pitch: 0.43 },
  { radius: 14.5, pitch: 0.32 },
];

export interface SeatSpot {
  /** Position in the table's own frame: x along the table, z behind it (away from the stage). */
  lx: number;
  lz: number;
  /** Angular offset (radians) around the rear semicircle of the round table (0 = straight behind, facing stage). */
  arcAngle: number;
  /** World position and heading (in world table orientation, turned slightly inward while facing the main screen). */
  x: number;
  z: number;
  heading: number;
  /** The delegate who holds the paddle. */
  lead: boolean;
}

export interface TableSpot {
  team: FranchiseProfile;
  index: number;
  row: number;
  /** Rotation about Y: the table's front faces the stage. */
  angle: number;
  x: number;
  z: number;
  seats: SeatSpot[];
}

/** Table frame -> world. The table's -Z looks at the stage. */
export function tableToWorld(table: { x: number; z: number; angle: number }, lx: number, lz: number): [number, number] {
  const c = Math.cos(table.angle);
  const s = Math.sin(table.angle);
  return [table.x + lx * c + lz * s, table.z - lx * s + lz * c];
}

function buildTables(franchises: readonly FranchiseProfile[] = FRANCHISES): TableSpot[] {
  const perRow = Math.ceil(franchises.length / ROWS.length);
  return franchises.map((team, index) => {
    const row = Math.min(ROWS.length - 1, Math.floor(index / perRow));
    const inRow = index - row * perRow;
    const count = Math.min(perRow, franchises.length - row * perRow);
    const { radius, pitch } = ROWS[row];
    const angle = (inRow - (count - 1) / 2) * pitch;
    const x = Math.sin(angle) * radius;
    const z = ARC_CENTRE_Z + Math.cos(angle) * radius;
    // Round IPL banquet tables: 3 or 4 delegates curved around the rear arc, all facing the main stage & LED wall.
    const people = index % 2 === 0 ? 4 : 3;
    const arcAngles = people === 4 ? [-1.05, -0.35, 0.35, 1.05] : [-0.82, 0, 0.82];
    const seats: SeatSpot[] = arcAngles.map((arcAngle, i) => {
      const lx = Math.sin(arcAngle) * SEAT_BACK;
      const lz = Math.cos(arcAngle) * SEAT_BACK;
      const [sx, sz] = tableToWorld({ x, z, angle }, lx, lz);
      // Slight inward curve toward the table while keeping every delegate looking toward the main screen.
      const heading = angle + arcAngle * 0.26;
      return { lx, lz, arcAngle, x: sx, z: sz, heading, lead: i === (people === 4 ? 1 : 1) };
    });
    return { team, index, row, angle, x, z, seats };
  });
}

/** Deterministic per-auction seating chart: shuffles all 10 franchises across the 10 floor table slots. */
export function tablesForSeed(seed?: number): TableSpot[] {
  if (seed === undefined) return TABLES;
  const rng = makeRng(seed ^ 0x5f3759df);
  return buildTables(shuffle(FRANCHISES, rng));
}

export function indexTablesByTeam(tables: TableSpot[]): Record<string, TableSpot> {
  return Object.fromEntries(tables.map((t) => [t.team.id, t]));
}

export const TABLES: TableSpot[] = buildTables();
export const TABLE_BY_TEAM: Record<string, TableSpot> = indexTablesByTeam(TABLES);

/** Deterministic pseudo-random number in [0, 1) from an integer seed (the hall must look the same on every visit). */
export function hash01(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Franchise colours are screen colours; cloth under stage light is duller. Returns a linear-ish dimmed hex. */
export function clothColor(hex: string, keep = 0.82): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const mix = (v: number) => Math.round(v * keep + 18 * (1 - keep));
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
