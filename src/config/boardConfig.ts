export const BOARD_COLS = 9;
export const BOARD_ROWS = 5;
export const TILE_SIZE = 1.0;

// Canonical world-space bounds (Y = 0 ground plane, centered at origin)
export const BOARD_HALF_W = (BOARD_COLS * TILE_SIZE) / 2; // 4.5
export const BOARD_HALF_D = (BOARD_ROWS * TILE_SIZE) / 2; // 2.5
export const TREE_LINE_COL = BOARD_COLS; // 9.0

export function colToWorldX(colF: number): number {
  return colF - BOARD_HALF_W;
}

export function rowToWorldZ(rowF: number): number {
  return rowF - BOARD_HALF_D;
}

export function worldXToCol(x: number): number {
  return x + BOARD_HALF_W;
}

export function worldZToRow(z: number): number {
  return z + BOARD_HALF_D;
}

export const FONT_FAMILY = 'RubikGame, system-ui, -apple-system, sans-serif';

export const PALETTE = {
  bgDeep: 0x071a17,
  bgEmerald: 0x0e2f28,
  bgNightSky: 0x091626,
  gold: 0xf0c14b,
  goldDim: 0xa67c2e,
  crimson: 0xc93838,
  crimsonBright: 0xe64a4a,
  cream: 0xf8f3e6,
  snowBright: 0xf3f9ff,
  snowSoft: 0xd3e6f7,
  iceCyan: 0x7ad7f0,
  iceDeep: 0x4ca9cc,
  puddleBlue: 0x356b8c,
  woodDark: 0x3b261d,
  woodWarm: 0x5c3a28,
  fireplaceGlow: 0xff8b3d,
  coalDark: 0x262930,
  mintOk: 0x52d681,
} as const;
