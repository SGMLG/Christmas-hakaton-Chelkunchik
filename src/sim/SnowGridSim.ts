import { SNOW_BALANCE } from '../config/balanceConfig.ts';
import { BOARD_COLS, BOARD_ROWS } from '../config/boardConfig.ts';
import type { LevelConfig } from '../config/levelConfigs.ts';
import type { Rng } from './Rng.ts';
import type { SnowTileState } from './types.ts';

export function interpolateGridCells(
  c0: number,
  r0: number,
  c1: number,
  r1: number
): Array<{ col: number; row: number }> {
  const cells: Array<{ col: number; row: number }> = [];
  let x0 = c0;
  let y0 = r0;
  const dx = Math.abs(c1 - c0);
  const dy = Math.abs(r1 - r0);
  const sx = c0 < c1 ? 1 : -1;
  const sy = r0 < r1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    cells.push({ col: x0, row: y0 });
    if (x0 === c1 && y0 === r1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  return cells;
}

export class SnowGridSim {
  readonly tiles: SnowTileState[][] = [];
  private readonly heatSuppress: number[][] = [];
  dirtyEpoch = 1;

  constructor(level: LevelConfig) {
    for (let r = 0; r < BOARD_ROWS; r++) {
      const rowTiles: SnowTileState[] = [];
      const rowSuppress: number[] = [];
      for (let c = 0; c < BOARD_COLS; c++) {
        const isSnowy = c >= 1 && c <= 8 && (c + r) % 2 === 0;
        const snowAmount = c === 0 ? 20 : isSnowy ? 80 : 42;
        let baseHeat = 0;
        for (const spot of level.heatSpots) {
          const dist = Math.hypot(c - spot.col, r - spot.row);
          if (dist <= 2.2) {
            baseHeat += spot.intensity * Math.max(0.15, 1 - dist / 2.4);
          }
        }
        rowTiles.push({
          col: c,
          row: r,
          state: snowAmount >= 28 ? 'snow' : 'packed',
          snowAmount,
          baseHeat,
          dynamicHeat: 0,
          freezeProgress: 0,
          meltProgress: 0,
        });
        rowSuppress.push(0);
      }
      this.tiles.push(rowTiles);
      this.heatSuppress.push(rowSuppress);
    }

    for (const p of level.initialPuddles) {
      this.addPuddle(p.col, p.row);
    }
    for (const ic of level.initialIce) {
      const t = this.getTile(ic.col, ic.row);
      if (t) {
        t.state = 'ice';
        t.snowAmount = 0;
      }
    }
    // Keep inner-board floor heating grates cleanly thawed so the inlaid grate reads immediately at frame 0.
    for (const spot of level.heatSpots) {
      if (spot.col > 0) {
        const t = this.getTile(spot.col, spot.row);
        if (t && t.state === 'snow') {
          t.state = 'packed';
          t.snowAmount = 0;
        }
      }
    }
    this.dirtyEpoch++;
  }

  getTile(col: number, row: number): SnowTileState | null {
    if (row < 0 || row >= BOARD_ROWS || col < 0 || col >= BOARD_COLS) return null;
    return this.tiles[row][col];
  }

  harvestSnow(col: number, row: number, amount: number): number {
    const tile = this.getTile(col, row);
    if (!tile || tile.state !== 'snow' || tile.snowAmount <= 0) return 0;
    const taken = Math.min(tile.snowAmount, amount);
    tile.snowAmount -= taken;
    if (tile.snowAmount < 12) {
      tile.state = 'packed';
    }
    this.dirtyEpoch++;
    return taken;
  }

  addSnowAmount(col: number, row: number, amount: number): void {
    const tile = this.getTile(col, row);
    if (!tile || tile.state === 'ice') return;
    tile.snowAmount = Math.min(100, tile.snowAmount + amount);
    tile.state = 'snow';
    tile.freezeProgress = 0;
    this.dirtyEpoch++;
  }

  addPuddle(col: number, row: number): void {
    const tile = this.getTile(col, row);
    if (!tile) return;
    if (tile.state === 'snow') {
      tile.snowAmount = Math.max(0, tile.snowAmount - 35);
    }
    if (tile.state !== 'ice') {
      tile.state = 'puddle';
      tile.freezeProgress = 0;
      this.dirtyEpoch++;
    }
  }

  freezeTile(col: number, row: number, amount = 1.0): boolean {
    const tile = this.getTile(col, row);
    if (!tile) return false;
    if (tile.state === 'puddle') {
      tile.freezeProgress += amount;
      if (tile.freezeProgress >= SNOW_BALANCE.puddleFreezeThreshold) {
        tile.state = 'ice';
        tile.freezeProgress = 0;
        tile.meltProgress = 0;
        this.dirtyEpoch++;
        return true;
      }
    } else if (tile.state === 'packed' && amount >= SNOW_BALANCE.puddleFreezeThreshold) {
      tile.state = 'ice';
      tile.meltProgress = 0;
      this.dirtyEpoch++;
      return true;
    }
    return false;
  }

  applyHeat(col: number, row: number, heat: number): void {
    const tile = this.getTile(col, row);
    if (!tile || this.heatSuppress[row][col] > 0) return;
    tile.dynamicHeat = Math.max(tile.dynamicHeat, heat);
  }

  suppressHeat(col: number, row: number, durationSec: number): void {
    const tile = this.getTile(col, row);
    if (!tile) return;
    if (tile.dynamicHeat > 0) {
      tile.dynamicHeat = 0;
      this.dirtyEpoch++;
    }
    this.heatSuppress[row][col] = Math.max(this.heatSuppress[row][col], durationSec);
  }

  spawnBlizzardSnow(rng: Rng, count = 6): void {
    for (let i = 0; i < count; i++) {
      const col = rng.int(1, BOARD_COLS - 1);
      const row = rng.int(0, BOARD_ROWS - 1);
      const tile = this.tiles[row][col];
      if (tile.state === 'puddle') {
        tile.state = 'ice';
      } else if (tile.state !== 'ice') {
        tile.snowAmount = Math.min(100, tile.snowAmount + 55);
        tile.state = 'snow';
      }
    }
    this.dirtyEpoch++;
  }

  getTotalBoardSnow(): number {
    let total = 0;
    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 1; c < BOARD_COLS; c++) {
        total += this.tiles[r][c].snowAmount;
      }
    }
    return total;
  }

  meltAllIceToPuddles(): Array<{ col: number; row: number }> {
    const melted: Array<{ col: number; row: number }> = [];
    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const tile = this.tiles[r][c];
        if (tile.state === 'ice') {
          tile.state = 'puddle';
          tile.meltProgress = 0;
          melted.push({ col: c, row: r });
        }
      }
    }
    if (melted.length > 0) {
      this.dirtyEpoch++;
    }
    return melted;
  }

  update(dtSec: number): void {
    let changed = false;
    for (let r = 0; r < BOARD_ROWS; r++) {
      for (let c = 0; c < BOARD_COLS; c++) {
        const tile = this.tiles[r][c];
        if (this.heatSuppress[r][c] > 0) {
          this.heatSuppress[r][c] = Math.max(0, this.heatSuppress[r][c] - dtSec);
        }
        const totalHeat = tile.baseHeat + tile.dynamicHeat;

        if (totalHeat > 0.05) {
          if (tile.state === 'snow' && tile.snowAmount > 0) {
            const prevBucket = Math.floor(tile.snowAmount / 10);
            tile.snowAmount = Math.max(
              0,
              tile.snowAmount - totalHeat * SNOW_BALANCE.snowMeltRatePerHeat * dtSec
            );
            if (tile.snowAmount <= 5) {
              tile.state = 'puddle';
              changed = true;
            } else if (Math.floor(tile.snowAmount / 10) !== prevBucket) {
              changed = true;
            }
          } else if (tile.state === 'ice') {
            tile.meltProgress += totalHeat * SNOW_BALANCE.iceMeltRatePerHeat * dtSec;
            if (tile.meltProgress >= SNOW_BALANCE.iceMeltThreshold) {
              tile.state = 'puddle';
              tile.meltProgress = 0;
              changed = true;
            }
          }
        }
        tile.dynamicHeat = Math.max(0, tile.dynamicHeat - dtSec * SNOW_BALANCE.dynamicHeatDecayPerSec);
      }
    }
    if (changed) this.dirtyEpoch++;
  }
}
