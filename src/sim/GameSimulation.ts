import {
  BUFF_COSTS,
  ENEMY_SPECS,
  SNOW_BALANCE,
  TOWER_SPECS,
  type BuffKind,
  type EnemyKind,
  type TowerKind,
} from '../config/balanceConfig.ts';
import { BOARD_COLS, BOARD_ROWS, TREE_LINE_COL } from '../config/boardConfig.ts';
import type { LevelConfig, WaveConfig, WaveSpawnEntry } from '../config/levelConfigs.ts';
import { scoreboard, type ScoreBreakdown } from '../services/ScoreboardService.ts';
import { Rng } from './Rng.ts';
import { interpolateGridCells, SnowGridSim } from './SnowGridSim.ts';
import type {
  DragIntent,
  DropView,
  EnemyView,
  HudSnapshot,
  LaneAlert,
  SimCommand,
  SimEvent,
  SimViewSnapshot,
  SnowballView,
  ShotView,
  TowerView,
} from './types.ts';

interface InternalTower extends TowerView {
  cooldownLeftMs: number;
}

interface InternalEnemy extends EnemyView {
  bossScorchTimer: number;
  scoredBySnowball: boolean;
  isSummoned: boolean;
}

interface InternalShot extends ShotView {
  prevColF: number;
  vxTiles: number;
  damage: number;
}

interface InternalSnowball extends SnowballView {
  prevColF: number;
  vxTiles: number;
  damage: number;
  pierceLeft: number;
  distanceLeftTiles: number;
  hitIds: Set<number>;
  paintedCells: Set<string>;
}

export class GameSimulation {
  readonly level: LevelConfig;
  readonly grid: SnowGridSim;
  private readonly rng: Rng;

  private nextId = 1;
  private commandQueue: SimCommand[] = [];
  private events: SimEvent[] = [];

  private towers: InternalTower[] = [];
  private enemies: InternalEnemy[] = [];
  private shots: InternalShot[] = [];
  private snowballs: InternalSnowball[] = [];
  private drops: DropView[] = [];
  private dynamicWaves: WaveConfig[];

  private selectedTower: TowerKind = 'nutcracker';
  private bowlMode = false;
  private selectedSlotCol: number | null = null;
  private selectedSlotRow: number | null = null;
  private snowBank: number;
  private treeHp: number;
  private waveIndex = 0;
  private waveElapsedSec = 0;
  private spawnedInWave = new Set<number>();
  private blizzardTimer: number = SNOW_BALANCE.firstBlizzardSec;

  private miceScore = 0;
  private snowballScore = 0;
  private easterEggBonus = 0;
  private secretUnlocked = false;
  private baursakSec = 0;
  private kurtSec = 0;
  private bowlCooldownSec = 0;
  private buffCharges: Record<BuffKind, number> = {
    kurt: 0,
    baursak: 0,
    tea: 0,
    coal: 0,
  };
  private speedMultiplier: 1 | 2 = 1;
  private paused = false;
  private finished = false;
  private wonRun = false;
  private endDelayRemainingSec = 0;
  private endEmitted = false;
  private hitStopRemainingSec = 0;
  private hitStopCooldownSec = 0;
  private tutorialStep = 0;
  private firstSnowActionDone = false;
  private hintFlags = new Set<string>();

  private cursorCol = 5;
  private cursorRow = 2;
  private cursorVisible = false;

  // Drag state
  private dragActive = false;
  private dragStartColF = 0;
  private dragStartRowF = 0;
  private dragCurColF = 0;
  private dragCurRowF = 0;
  private dragLastCellCol = 0;
  private dragLastCellRow = 0;
  private dragMaxDistTiles = 0;
  private dragGatheredMass = 0;
  private dragRealSnowHarvested = 0;
  private dragVisitedCells = new Set<string>();
  private dragLastRollSfxAt = 0;
  private simClockSec = 0;

  // Telemetry
  private simTick = 0;
  private snowballsRolled = 0;
  private snowballsThrown = 0;
  private rollBuiltTowers = 0;
  private meltedTowers = 0;
  private iceFrozenCount = 0;

  constructor(level: LevelConfig, seed = 20261204 + level.act * 997) {
    this.level = level;
    this.rng = new Rng(seed);
    this.grid = new SnowGridSim(level);
    this.snowBank = level.initialSnowBank ?? SNOW_BALANCE.initialSnowBank;
    this.treeHp = level.treeHp;
    this.tutorialStep = level.act === 1 ? 0 : 4;
    this.dynamicWaves = level.waves.map((w) => ({ ...w, spawns: [...w.spawns] }));
    this.events.push({
      type: 'wave_banner',
      wave: 1,
      totalWaves: this.level.isSurvival ? 99 : this.dynamicWaves.length,
      isBoss: this.dynamicWaves[0]?.spawns.some((s) => s.kind === 'boss') ?? false,
    });
  }

  private getCurrentWave(): WaveConfig | undefined {
    return this.dynamicWaves[this.waveIndex];
  }

  private ensureNextSurvivalWave(): void {
    if (!this.level.isSurvival) return;
    if (this.waveIndex + 1 < this.dynamicWaves.length) return;
    const nextNum = this.dynamicWaves.length + 1;
    const isBossWave = nextNum % 4 === 0;
    const count = Math.min(14, 5 + Math.floor(nextNum * 1.1));
    const kinds: EnemyKind[] = ['grunt', 'skater', 'candle', 'armored'];
    const spawns: WaveSpawnEntry[] = [];
    let delay = 1.2;
    for (let i = 0; i < count; i++) {
      const kind = isBossWave && i === 2 ? 'boss' : kinds[this.rng.int(0, kinds.length - 1)];
      spawns.push({ kind, delaySec: Number(delay.toFixed(2)), row: this.rng.int(0, BOARD_ROWS - 1) });
      delay += Math.max(1.05, 2.2 - nextNum * 0.08);
    }
    this.dynamicWaves.push({
      hpMultiplier: Number((1.0 + nextNum * 0.14).toFixed(2)),
      rewardSnow: Math.min(90, 35 + nextNum * 5),
      spawns,
    });
  }

  enqueue(cmd: SimCommand): void {
    this.commandQueue.push(cmd);
  }

  step(rawDtSec: number): SimEvent[] {
    const dt = Math.min(0.1, Math.max(0, rawDtSec));
    this.processCommands();

    if (this.hitStopRemainingSec > 0) {
      this.hitStopRemainingSec = Math.max(0, this.hitStopRemainingSec - dt);
    }
    if (this.hitStopCooldownSec > 0) {
      this.hitStopCooldownSec = Math.max(0, this.hitStopCooldownSec - dt);
    }

    if (this.finished) {
      if (!this.endEmitted && this.endDelayRemainingSec > 0) {
        this.endDelayRemainingSec = Math.max(0, this.endDelayRemainingSec - dt);
        if (this.endDelayRemainingSec === 0) {
          this.endEmitted = true;
          this.events.push({ type: 'game_ended', breakdown: this.computeBreakdown() });
        }
      }
      const out = this.events;
      this.events = [];
      return out;
    }

    if (!this.paused) {
      const simDt = dt * this.speedMultiplier * (this.hitStopRemainingSec > 0 ? 0.08 : 1.0);
      this.simClockSec += simDt;
      this.simTick++;

      if (this.baursakSec > 0) {
        this.baursakSec = Math.max(0, this.baursakSec - simDt);
      }
      if (this.kurtSec > 0) {
        this.kurtSec = Math.max(0, this.kurtSec - simDt);
      }
      if (this.bowlCooldownSec > 0) {
        this.bowlCooldownSec = Math.max(0, this.bowlCooldownSec - simDt);
      }

      this.updateBlizzard(simDt);
      this.updateWaves(simDt);
      this.grid.update(simDt);
      this.applyHeatSources();
      this.updateTowers(simDt);
      this.updateSnowballs(simDt);
      this.updateShots(simDt);
      this.updateSnowballHits();
      this.updateEnemies(simDt);
      this.updateDrops(simDt);
      this.checkEndConditions();
    }

    const out = this.events;
    this.events = [];
    return out;
  }

  private processCommands(): void {
    while (this.commandQueue.length > 0) {
      const cmd = this.commandQueue.shift()!;
      if (this.finished && cmd.type !== 'toggle_pause') continue;

      switch (cmd.type) {
        case 'select_tower':
          this.selectedTower = cmd.kind;
          this.bowlMode = false;
          this.events.push({ type: 'sfx', sound: 'click' });
          break;
        case 'set_bowl_mode':
          this.bowlMode = cmd.enabled;
          this.events.push({ type: 'sfx', sound: 'click' });
          break;
        case 'trigger_buff':
          this.activateBuff(cmd.kind, false);
          break;
        case 'next_wave':
          this.advanceWaveEarly();
          break;
        case 'toggle_speed':
          this.speedMultiplier = this.speedMultiplier === 1 ? 2 : 1;
          this.events.push({ type: 'sfx', sound: 'click' });
          break;
        case 'toggle_pause':
          this.paused = cmd.paused !== undefined ? cmd.paused : !this.paused;
          break;
        case 'dismiss_tutorial':
          this.tutorialStep = 4;
          break;
        case 'activate_secret':
          this.activateKaragandaSecret();
          break;
        case 'collect_drop':
          this.collectDrop(cmd.id);
          break;
        case 'salvage_tower':
          this.salvageTower(cmd.col, cmd.row);
          break;
        case 'pointer_down':
          if (!this.paused) this.handlePointerDown(cmd.colF, cmd.rowF);
          break;
        case 'pointer_move':
          if (!this.paused) this.handlePointerMove(cmd.colF, cmd.rowF);
          break;
        case 'pointer_up':
          if (!this.paused) this.handlePointerUp(cmd.colF, cmd.rowF);
          break;
        case 'cancel_drag':
          this.resetDrag();
          break;
        case 'cursor_move':
          if (!this.paused) {
            this.cursorCol = Math.max(1, Math.min(BOARD_COLS - 1, this.cursorCol + cmd.dCol));
            this.cursorRow = Math.max(0, Math.min(BOARD_ROWS - 1, this.cursorRow + cmd.dRow));
            this.cursorVisible = true;
          }
          break;
        case 'cursor_build':
          if (!this.paused) {
            this.cursorVisible = true;
            this.handleBoardDrop(this.cursorCol, this.cursorRow, 0, 0, false, false);
          }
          break;
        case 'cursor_bowl':
          if (!this.paused && this.bowlCooldownSec <= 0) {
            this.cursorVisible = true;
            let harvested = this.grid.harvestSnow(this.cursorCol, this.cursorRow, 28);
            const neighborCol = this.cursorCol > 1 ? this.cursorCol - 1 : this.cursorCol + 1;
            if (harvested < 28 && neighborCol >= 1 && neighborCol < BOARD_COLS) {
              harvested += this.grid.harvestSnow(neighborCol, this.cursorRow, 16);
            }
            if (harvested >= 10 || this.snowBank >= 15) {
              const mass = harvested >= 10 ? Math.min(44, harvested + 16) : 20;
              if (harvested < 10) this.snowBank -= 15;
              this.launchSnowball(this.cursorCol + 0.5, this.cursorRow, mass, this.kurtSec > 0);
              this.advanceTutorial(3);
              this.firstSnowActionDone = true;
            }
          }
          break;
      }
    }
  }

  private handlePointerDown(colF: number, rowF: number): void {
    const col = this.clampCol(Math.floor(colF));
    const row = this.clampRow(Math.floor(rowF));
    if (colF < 0 || colF >= BOARD_COLS || rowF < 0 || rowF >= BOARD_ROWS) return;

    this.cursorVisible = false;
    this.dragActive = true;
    this.dragStartColF = colF;
    this.dragStartRowF = rowF;
    this.dragCurColF = colF;
    this.dragCurRowF = rowF;
    this.dragLastCellCol = col;
    this.dragLastCellRow = row;
    this.dragMaxDistTiles = 0;
    this.dragVisitedCells.clear();
    this.dragVisitedCells.add(`${col},${row}`);

    const harvested = this.grid.harvestSnow(col, row, 14);
    this.dragRealSnowHarvested = harvested;
    this.dragGatheredMass = harvested;
    if (harvested > 0) {
      this.events.push({ type: 'burst', colF, rowF, particle: 'snow', count: 3, speed: 0.7 });
      this.emitRollSfx(0.15);
    }

    const existing = this.findTowerAt(col, row);
    if (existing) {
      this.selectedSlotCol = col;
      this.selectedSlotRow = row;
    } else {
      this.selectedSlotCol = null;
      this.selectedSlotRow = null;
    }
  }

  private handlePointerMove(colF: number, rowF: number): void {
    if (!this.dragActive) return;
    const clampedColF = Math.max(0, Math.min(BOARD_COLS - 0.01, colF));
    const clampedRowF = Math.max(0, Math.min(BOARD_ROWS - 0.01, rowF));
    const col = Math.floor(clampedColF);
    const row = Math.floor(clampedRowF);

    const dist = Math.hypot(clampedColF - this.dragStartColF, clampedRowF - this.dragStartRowF);
    this.dragMaxDistTiles = Math.max(this.dragMaxDistTiles, dist);

    // Bresenham sweep across intermediate cells so rapid drags never skip snowdrifts
    const swept = interpolateGridCells(this.dragLastCellCol, this.dragLastCellRow, col, row);
    for (const cell of swept) {
      const key = `${cell.col},${cell.row}`;
      const isNew = !this.dragVisitedCells.has(key);
      if (isNew) {
        this.dragVisitedCells.add(key);
        const harvested = this.grid.harvestSnow(cell.col, cell.row, 22);
        if (harvested > 0) {
          this.dragRealSnowHarvested += harvested;
          this.dragGatheredMass = Math.min(60, this.dragGatheredMass + harvested * 0.8);
          this.events.push({
            type: 'burst',
            colF: cell.col + 0.5,
            rowF: cell.row + 0.5,
            particle: 'snow',
            count: 2,
            speed: 0.6,
          });
          this.emitRollSfx(this.dragGatheredMass / 60);
        }
      }
    }

    if (this.isGenuineRoll() && this.dragGatheredMass >= 14) {
      this.snowballsRolled++;
      this.firstSnowActionDone = true;
      this.advanceTutorial(1);
    }
    if (this.isGenuineRoll() && this.dragGatheredMass >= SNOW_BALANCE.rollTier2MassThreshold && !this.hintFlags.has('large_roll')) {
      this.hintFlags.add('large_roll');
      this.events.push({ type: 'hint', key: 'hintLargeRoll', color: '#f0c14b' });
    }

    this.dragLastCellCol = col;
    this.dragLastCellRow = row;
    this.dragCurColF = clampedColF;
    this.dragCurRowF = clampedRowF;
  }

  private handlePointerUp(colF: number, rowF: number): void {
    if (!this.dragActive) return;
    const startCol = this.dragStartColF;
    const startRow = this.dragStartRowF;
    const mass = this.dragGatheredMass;
    const realHarvested = this.dragRealSnowHarvested;
    const genuineRoll = this.isGenuineRoll();

    const insideBoard = colF >= 0 && colF < BOARD_COLS && rowF >= 0 && rowF < BOARD_ROWS;
    const targetCol = this.clampCol(Math.floor(colF));
    const targetRow = this.clampRow(Math.floor(rowF));

    const intentInfo = this.computeDragIntent(insideBoard);
    const isBowl = intentInfo.intent === 'bowl';

    this.resetDrag();

    if (insideBoard) {
      const launchColF = Math.max(0.25, Math.min(startCol, colF));
      this.handleBoardDrop(
        targetCol,
        targetRow,
        mass,
        realHarvested,
        genuineRoll,
        isBowl,
        launchColF
      );
    } else if (genuineRoll && mass >= 12) {
      const launchRow = this.clampRow(Math.floor(startRow));
      if (this.bowlCooldownSec <= 0) {
        this.launchSnowball(
          Math.max(0.4, Math.min(startCol + 0.3, BOARD_COLS - 0.5)),
          launchRow,
          mass,
          this.kurtSec > 0
        );
        this.firstSnowActionDone = true;
        this.advanceTutorial(3);
      } else if (realHarvested > 0) {
        this.bankUnspentRoll(realHarvested, startCol, launchRow + 0.5);
      }
    }
  }

  private resetDrag(): void {
    this.dragActive = false;
    this.dragGatheredMass = 0;
    this.dragRealSnowHarvested = 0;
    this.dragMaxDistTiles = 0;
    this.dragVisitedCells.clear();
  }

  private isGenuineRoll(): boolean {
    return (
      this.dragMaxDistTiles >= SNOW_BALANCE.minRollDragTiles &&
      this.dragVisitedCells.size >= SNOW_BALANCE.minRollVisitedTiles
    );
  }

  private hasEnemyNearDrop(colF: number, row: number): boolean {
    return this.enemies.some(
      (e) => e.row === row && Math.abs(e.colF - colF) <= 0.9
    );
  }

  private calcDiscount(baseCost: number, mass: number, genuineRoll: boolean): number {
    if (!genuineRoll || mass < 14) return 0;
    return Math.min(
      Math.round(mass * SNOW_BALANCE.rollDiscountPerMass),
      Math.floor(baseCost * SNOW_BALANCE.rollMaxDiscountRatio)
    );
  }

  private computeDragIntent(insideBoard = true): {
    intent: DragIntent;
    discount: number;
    effectiveCost: number;
    targetRow: number;
  } {
    const spec = TOWER_SPECS[this.selectedTower];
    if (!this.dragActive) {
      return { intent: 'none', discount: 0, effectiveCost: spec.cost, targetRow: 0 };
    }
    const genuineRoll = this.isGenuineRoll();
    const discount = this.calcDiscount(spec.cost, this.dragGatheredMass, genuineRoll);
    const effectiveCost = Math.max(0, spec.cost - discount);

    const col = this.clampCol(Math.floor(this.dragCurColF));
    const row = this.clampRow(Math.floor(this.dragCurRowF));

    // 1. Explicit bowl mode, burrow col 0, or off-board throw
    if (
      this.dragGatheredMass >= 10 &&
      (this.bowlMode || col === 0 || (!insideBoard && genuineRoll && this.dragGatheredMass >= 12))
    ) {
      return {
        intent: this.bowlCooldownSec <= 0 ? 'bowl' : 'harvest',
        discount,
        effectiveCost,
        targetRow: row,
      };
    }

    // 2. Dropping strictly onto an existing tower ALWAYS prioritizes repair / upgrade
    const existing = this.findTowerAt(col, row);
    if (existing) {
      const intent: DragIntent = existing.snowHp < existing.maxSnowHp * 0.85 ? 'repair' : 'upgrade';
      return { intent, discount, effectiveCost, targetRow: row };
    }

    // 3. Auto-bowl near enemies ONLY on empty tiles
    if (
      this.bowlCooldownSec <= 0 &&
      genuineRoll &&
      this.dragGatheredMass >= 10 &&
      this.hasEnemyNearDrop(this.dragCurColF, row)
    ) {
      return { intent: 'bowl', discount, effectiveCost, targetRow: row };
    }

    // 4. Otherwise build or harvest
    if (col >= 1 && !this.bowlMode && this.snowBank >= effectiveCost) {
      return { intent: 'build', discount, effectiveCost, targetRow: row };
    }
    return { intent: 'harvest', discount, effectiveCost, targetRow: row };
  }

  private bankUnspentRoll(realHarvested: number, colF: number, rowF: number): number {
    const banked = Math.round(realHarvested * SNOW_BALANCE.unspentRollBankRatio);
    if (banked <= 0) return 0;
    this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + banked);
    this.events.push({ type: 'burst', colF, rowF, particle: 'snow', count: 5, speed: 0.9 });
    this.events.push({ type: 'number_pop', colF, rowF: rowF - 0.15, text: `+${banked} ❄`, color: '#9ee8ff' });
    return banked;
  }

  private handleBoardDrop(
    col: number,
    row: number,
    rolledMass: number,
    realHarvested: number,
    genuineRoll: boolean,
    isFlickBowl: boolean,
    launchColF?: number
  ): void {
    const colF = col + 0.5;
    const rowF = row + 0.5;

    if (isFlickBowl && rolledMass >= 10) {
      if (this.bowlCooldownSec <= 0) {
        this.launchSnowball(launchColF ?? col + 0.25, row, rolledMass, this.kurtSec > 0);
        this.firstSnowActionDone = true;
        this.advanceTutorial(3);
      } else if (realHarvested > 0) {
        this.bankUnspentRoll(realHarvested, colF, rowF);
      }
      return;
    }

    const existing = this.findTowerAt(col, row);
    if (existing) {
      this.selectedSlotCol = col;
      this.selectedSlotRow = row;
      if (genuineRoll && rolledMass >= 16) {
        if (existing.snowHp < existing.maxSnowHp * 0.85) {
          existing.snowHp = Math.min(existing.maxSnowHp, existing.snowHp + rolledMass * 2.2);
          this.events.push({ type: 'sfx', sound: 'build' });
          this.events.push({ type: 'pop_entity', entityId: existing.id });
          this.events.push({ type: 'burst', colF, rowF, particle: 'snow', count: 7, speed: 1.3 });
          this.events.push({ type: 'number_pop', colF, rowF: rowF - 0.2, text: '+❄', color: '#9ee8ff' });
          this.firstSnowActionDone = true;
        } else if (existing.tier < 3) {
          const upgradeDiscount = Math.min(
            SNOW_BALANCE.rollUpgradeMaxDiscount,
            Math.round(rolledMass * 0.5)
          );
          const upgradeCost = Math.max(0, SNOW_BALANCE.upgradeSnowCost - upgradeDiscount);
          if (this.snowBank >= upgradeCost) {
            this.snowBank -= upgradeCost;
            existing.paidSnow += upgradeCost;
            this.upgradeTower(existing);
            this.events.push({ type: 'sfx', sound: 'build' });
            this.events.push({ type: 'pop_entity', entityId: existing.id });
            this.events.push({ type: 'burst', colF, rowF, particle: 'gold', count: 10, speed: 1.5 });
            this.events.push({
              type: 'number_pop',
              colF,
              rowF: rowF - 0.2,
              text: `★${existing.tier}`,
              color: '#f0c14b',
              large: true,
            });
            this.firstSnowActionDone = true;
          } else {
            if (realHarvested > 0) this.bankUnspentRoll(realHarvested, colF, rowF);
            this.events.push({
              type: 'need_snow_toast',
              missing: upgradeCost - Math.floor(this.snowBank),
              colF,
              rowF,
            });
          }
        } else {
          existing.snowHp = Math.min(existing.maxSnowHp, existing.snowHp + existing.maxSnowHp * 0.5);
          this.events.push({ type: 'sfx', sound: 'build' });
          this.events.push({ type: 'pop_entity', entityId: existing.id });
          this.events.push({ type: 'burst', colF, rowF, particle: 'snow', count: 7, speed: 1.3 });
          this.events.push({ type: 'number_pop', colF, rowF: rowF - 0.2, text: '+❄', color: '#9ee8ff' });
        }
      } else if (existing.snowHp < existing.maxSnowHp * 0.85 && this.snowBank >= SNOW_BALANCE.repairSnowCost) {
        this.snowBank -= SNOW_BALANCE.repairSnowCost;
        existing.snowHp = Math.min(existing.maxSnowHp, existing.snowHp + SNOW_BALANCE.repairHpAmount);
        this.events.push({ type: 'sfx', sound: 'build' });
        this.events.push({ type: 'pop_entity', entityId: existing.id });
        this.events.push({ type: 'burst', colF, rowF, particle: 'snow', count: 6, speed: 1.1 });
        this.events.push({
          type: 'number_pop',
          colF,
          rowF: rowF - 0.2,
          text: `+${SNOW_BALANCE.repairHpAmount} HP`,
          color: '#52d681',
        });
      } else if (existing.tier < 3 && this.snowBank >= SNOW_BALANCE.upgradeSnowCost) {
        this.snowBank -= SNOW_BALANCE.upgradeSnowCost;
        existing.paidSnow += SNOW_BALANCE.upgradeSnowCost;
        this.upgradeTower(existing);
        this.events.push({ type: 'sfx', sound: 'build' });
        this.events.push({ type: 'pop_entity', entityId: existing.id });
        this.events.push({ type: 'burst', colF, rowF, particle: 'gold', count: 10, speed: 1.5 });
        this.events.push({
          type: 'number_pop',
          colF,
          rowF: rowF - 0.2,
          text: `★${existing.tier}`,
          color: '#f0c14b',
          large: true,
        });
      }
      return;
    }

    this.selectedSlotCol = null;
    this.selectedSlotRow = null;

    if (col === 0) {
      if (genuineRoll && rolledMass >= 10) {
        if (this.bowlCooldownSec <= 0) {
          this.launchSnowball(0.45, row, rolledMass, this.kurtSec > 0);
          this.firstSnowActionDone = true;
          this.advanceTutorial(3);
        } else if (realHarvested > 0) {
          this.bankUnspentRoll(realHarvested, colF, rowF);
        }
      }
      return;
    }

    if (this.bowlMode) {
      if (genuineRoll && realHarvested > 0) {
        this.bankUnspentRoll(realHarvested, colF, rowF);
      }
      return;
    }

    const spec = TOWER_SPECS[this.selectedTower];
    const discount = this.calcDiscount(spec.cost, rolledMass, genuineRoll);
    const effectiveCost = Math.max(0, spec.cost - discount);

    if (this.snowBank >= effectiveCost) {
      this.snowBank -= effectiveCost;
      const tier: 1 | 2 | 3 = genuineRoll && rolledMass >= SNOW_BALANCE.rollTier2MassThreshold ? 2 : 1;
      const maxHp = Math.round(spec.maxHp * (1 + (tier - 1) * 0.35));
      const tower: InternalTower = {
        id: this.nextId++,
        col,
        row,
        kind: this.selectedTower,
        tier,
        snowHp: maxHp,
        maxSnowHp: maxHp,
        paidSnow: effectiveCost,
        kurtShieldSec: this.kurtSec,
        hasMinerHelmet: this.secretUnlocked,
        recoilOffset: 0,
        jawSnapSec: 0,
        cooldownLeftMs: 0,
      };
      this.towers.push(tower);
      this.selectedSlotCol = col;
      this.selectedSlotRow = row;
      if (genuineRoll) this.rollBuiltTowers++;
      this.firstSnowActionDone = true;
      this.advanceTutorial(2);

      this.events.push({ type: 'sfx', sound: 'build' });
      this.events.push({ type: 'pop_entity', entityId: tower.id });
      this.events.push({ type: 'impact', tier: 'small', colF, rowF, particle: 'snow' });

      if (!this.hintFlags.has('built')) {
        this.hintFlags.add('built');
        this.events.push({ type: 'hint', key: 'hintSlotBuild', color: '#f0c14b' });
      }
      return;
    }

    // Refund only a fraction of actual harvested snow (not synthetic mass)
    if (genuineRoll && realHarvested > 0) {
      this.bankUnspentRoll(realHarvested, colF, rowF);
      this.events.push({ type: 'need_snow_toast', missing: effectiveCost - Math.floor(this.snowBank), colF, rowF });
      return;
    }

    // Stationary tap harvests snow from drift directly into bank
    const gained = this.grid.harvestSnow(col, row, SNOW_BALANCE.tapSnowGain);
    if (gained > 0) {
      this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + gained);
      this.events.push({ type: 'burst', colF, rowF, particle: 'snow', count: 5, speed: 0.9 });
      this.events.push({
        type: 'number_pop',
        colF,
        rowF: rowF - 0.15,
        text: `+${Math.round(gained)} ❄`,
        color: '#9ee8ff',
      });
    } else {
      this.events.push({ type: 'need_snow_toast', missing: effectiveCost - Math.floor(this.snowBank), colF, rowF });
    }
  }

  private salvageTower(col: number, row: number): void {
    const idx = this.towers.findIndex((t) => t.col === col && t.row === row);
    if (idx === -1) return;
    const t = this.towers[idx];
    const refund = Math.floor(t.paidSnow * SNOW_BALANCE.salvageRefundRatio);
    this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + refund);
    this.grid.addPuddle(t.col, t.row);
    this.towers.splice(idx, 1);
    if (this.selectedSlotCol === col && this.selectedSlotRow === row) {
      this.selectedSlotCol = null;
      this.selectedSlotRow = null;
    }
    this.events.push({ type: 'sfx', sound: 'melt' });
    this.events.push({ type: 'burst', colF: col + 0.5, rowF: row + 0.5, particle: 'snow', count: 8, speed: 1.1 });
    this.events.push({
      type: 'number_pop',
      colF: col + 0.5,
      rowF: row + 0.3,
      text: `+${refund} ❄`,
      color: '#9ee8ff',
    });
  }

  private upgradeTower(t: InternalTower): void {
    if (t.tier >= 3) {
      t.snowHp = Math.min(t.maxSnowHp, t.snowHp + t.maxSnowHp * 0.5);
      return;
    }
    t.tier = (t.tier + 1) as 1 | 2 | 3;
    const spec = TOWER_SPECS[t.kind];
    t.maxSnowHp = Math.round(spec.maxHp * (1 + (t.tier - 1) * 0.35));
    t.snowHp = t.maxSnowHp;
  }

  private launchSnowball(colF: number, row: number, mass: number, isKurtShot = false): void {
    const size: 1 | 2 | 3 = mass >= 42 ? 3 : mass >= 24 ? 2 : 1;
    const id = this.nextId++;
    this.snowballsThrown++;
    this.bowlCooldownSec = SNOW_BALANCE.bowlCooldownSec;
    this.snowballs.push({
      id,
      row,
      colF,
      prevColF: colF,
      size,
      rotation: 0,
      isKurtShot,
      vxTiles: SNOW_BALANCE.rollBaseSpeedTiles + size * 0.32,
      damage: 16 + size * 24, // 40 / 64 / 88
      pierceLeft: size === 3 ? 6 : size === 2 ? 3 : 1,
      distanceLeftTiles: 3.1 + size * 1.4,
      hitIds: new Set<number>(),
      paintedCells: new Set<string>(),
    });
    this.events.push({ type: 'sfx', sound: 'throw' });
    this.events.push({ type: 'pop_entity', entityId: id });
    this.events.push({
      type: 'burst',
      colF,
      rowF: row + 0.5,
      particle: isKurtShot ? 'gold' : 'snow',
      count: 5,
      speed: 0.9,
    });
  }

  private grantBuffCharge(kind: BuffKind): void {
    if (this.buffCharges[kind] < SNOW_BALANCE.maxBuffCharges) {
      this.buffCharges[kind]++;
      this.events.push({ type: 'number_pop', colF: 4.5, rowF: 1.5, text: '+1 ★', color: '#f0c14b' });
    } else {
      this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + SNOW_BALANCE.dropOverflowSnow);
      this.events.push({
        type: 'number_pop',
        colF: 4.5,
        rowF: 1.5,
        text: `+${SNOW_BALANCE.dropOverflowSnow} ❄`,
        color: '#9ee8ff',
      });
    }
  }

  private activateBuff(kind: BuffKind, free: boolean): void {
    let cost = 0;
    if (!free) {
      if (this.buffCharges[kind] > 0) {
        this.buffCharges[kind]--;
      } else {
        cost = BUFF_COSTS[kind];
        if (this.snowBank < cost) return;
      }
    }
    this.snowBank -= cost;
    this.events.push({ type: 'sfx', sound: 'buff' });

    if (kind === 'kurt') {
      this.kurtSec = SNOW_BALANCE.kurtDurationSec;
      for (const t of this.towers) {
        t.kurtShieldSec = this.kurtSec;
        this.events.push({ type: 'pop_entity', entityId: t.id });
      }
      this.events.push({ type: 'number_pop', colF: 4.5, rowF: 1.5, text: 'КУРТ! 10s', color: '#ffffff', large: true });
    } else if (kind === 'baursak') {
      this.baursakSec = SNOW_BALANCE.baursakDurationSec;
      this.events.push({ type: 'number_pop', colF: 4.5, rowF: 1.5, text: '+54%!', color: '#f0c14b', large: true });
    } else if (kind === 'tea') {
      for (const t of this.towers) {
        const heal = SNOW_BALANCE.teaBaseHeal + Math.round(t.maxSnowHp * SNOW_BALANCE.teaPercentHeal);
        t.snowHp = Math.min(t.maxSnowHp, t.snowHp + heal);
        this.grid.suppressHeat(t.col, t.row, SNOW_BALANCE.teaHeatSuppressSec);
        this.events.push({ type: 'pop_entity', entityId: t.id });
        this.events.push({ type: 'burst', colF: t.col + 0.5, rowF: t.row + 0.5, particle: 'steam', count: 5, speed: 0.8 });
      }
      this.events.push({ type: 'number_pop', colF: 4.5, rowF: 1.5, text: 'СҮТ ШАЙ!', color: '#52d681', large: true });
    } else if (kind === 'coal') {
      const meltedIce = this.grid.meltAllIceToPuddles();
      for (const iceTile of meltedIce) {
        this.events.push({
          type: 'burst',
          colF: iceTile.col + 0.5,
          rowF: iceTile.row + 0.5,
          particle: 'steam',
          count: 9,
          speed: 1.45,
        });
      }

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        let steamBonus = 0;
        for (const iceTile of meltedIce) {
          const dist = Math.hypot(e.colF - (iceTile.col + 0.5), e.row - iceTile.row);
          if (dist <= SNOW_BALANCE.coalIceBurstRadius) {
            steamBonus += SNOW_BALANCE.coalIceBurstDamage;
            if (e.kind === 'candle') {
              e.candleOutSec = 3.2;
            }
          }
        }
        if (e.kind === 'candle' && e.candleOutSec <= 0) {
          const curTile = this.grid.getTile(this.clampCol(Math.floor(e.colF)), e.row);
          if (curTile?.state === 'puddle') {
            e.candleOutSec = 3.2;
          }
        }
        const totalDamage =
          SNOW_BALANCE.coalBaseDamage +
          Math.round(e.maxHp * SNOW_BALANCE.coalMaxHpPercent) +
          steamBonus;
        // Ensure Boss receives at least coalBossMinKnockbackTiles (0.15) despite 0.25x resist
        const knockback =
          e.kind === 'boss'
            ? SNOW_BALANCE.coalBossMinKnockbackTiles / 0.25
            : SNOW_BALANCE.coalKnockbackTiles;

        this.events.push({ type: 'burst', colF: e.colF, rowF: e.row + 0.5, particle: 'ember', count: 6, speed: 1.3 });
        if (this.damageEnemy(e, totalDamage, knockback)) {
          this.handleEnemyKilled(i, false);
        }
      }
      this.triggerHitStop(0.085);
      this.events.push({ type: 'impact', tier: 'large', colF: 4.5, rowF: 2.5, particle: 'ember' });
    }
  }

  private activateKaragandaSecret(): void {
    if (this.secretUnlocked) {
      this.events.push({ type: 'open_souvenir_modal' });
      return;
    }
    this.secretUnlocked = true;
    this.easterEggBonus += SNOW_BALANCE.easterEggBonusScore;
    this.grantBuffCharge('coal');
    for (const t of this.towers) {
      t.hasMinerHelmet = true;
      this.events.push({ type: 'pop_entity', entityId: t.id });
      this.events.push({ type: 'burst', colF: t.col + 0.5, rowF: t.row + 0.3, particle: 'gold', count: 8, speed: 1.2 });
    }
    this.events.push({ type: 'sfx', sound: 'easter_egg' });
    this.events.push({ type: 'impact', tier: 'medium', colF: 7.5, rowF: 0, particle: 'gold' });
    this.events.push({ type: 'hint', key: 'easterEggFound', color: '#f0c14b', durationMs: 5000 });
  }

  private advanceWaveEarly(): void {
    const wave = this.getCurrentWave();
    if (!wave) return;
    this.ensureNextSurvivalWave();
    if (this.spawnedInWave.size >= wave.spawns.length && this.waveIndex < this.dynamicWaves.length - 1) {
      const earlyRiskBonus = Math.min(20, this.enemies.length * 5);
      const totalGain = wave.rewardSnow + earlyRiskBonus;
      this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + totalGain);
      this.waveIndex++;
      this.waveElapsedSec = 0;
      this.spawnedInWave.clear();
      const nextWave = this.dynamicWaves[this.waveIndex];
      const isBoss = nextWave.spawns.some((s) => s.kind === 'boss');
      this.events.push({
        type: 'number_pop',
        colF: 4.5,
        rowF: 0.45,
        text: `+${totalGain} ❄`,
        color: '#f0c14b',
        large: true,
      });
      this.events.push({
        type: 'wave_banner',
        wave: this.waveIndex + 1,
        totalWaves: this.level.isSurvival ? 99 : this.dynamicWaves.length,
        isBoss,
      });
    }
  }

  private updateBlizzard(dtSec: number): void {
    this.blizzardTimer -= dtSec;
    if (this.blizzardTimer <= 0) {
      this.blizzardTimer = SNOW_BALANCE.blizzardIntervalSec;
      this.grid.spawnBlizzardSnow(this.rng, 6);
      this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + SNOW_BALANCE.blizzardSnowGain);
      this.events.push({
        type: 'number_pop',
        colF: 4.5,
        rowF: 0.4,
        text: `+${SNOW_BALANCE.blizzardSnowGain} ❄`,
        color: '#9ee8ff',
        large: true,
      });
    } else if (
      this.snowBank < SNOW_BALANCE.emergencySnowThreshold &&
      this.grid.getTotalBoardSnow() < SNOW_BALANCE.emergencySnowThreshold
    ) {
      // Anti-soft-lock emergency flurry cushion
      this.grid.spawnBlizzardSnow(this.rng, 4);
      this.snowBank += SNOW_BALANCE.emergencySnowGain;
      this.events.push({
        type: 'number_pop',
        colF: 4.5,
        rowF: 0.4,
        text: `+${SNOW_BALANCE.emergencySnowGain} ❄`,
        color: '#9ee8ff',
      });
    }
  }

  private updateWaves(dtSec: number): void {
    const wave = this.getCurrentWave();
    if (!wave) return;

    // Gentle Act I Wave 1 cold-start hold after lead scout until first snow action or 7.5s safety cap
    const holdWave1Escalation =
      this.level.act === 1 &&
      this.waveIndex === 0 &&
      !this.firstSnowActionDone &&
      this.spawnedInWave.has(0) &&
      this.waveElapsedSec >= 5.2 &&
      this.waveElapsedSec < 7.5;

    if (!holdWave1Escalation) {
      this.waveElapsedSec += dtSec;
    }

    wave.spawns.forEach((sp, idx) => {
      if (!this.spawnedInWave.has(idx) && this.waveElapsedSec >= sp.delaySec) {
        this.spawnedInWave.add(idx);
        const row = sp.row ?? this.rng.int(0, BOARD_ROWS - 1);
        const enemy = this.createEnemy(sp.kind, row, wave.hpMultiplier);
        this.enemies.push(enemy);
        this.events.push({ type: 'pop_entity', entityId: enemy.id });

        if (sp.kind === 'skater' && !this.hintFlags.has('skater')) {
          this.hintFlags.add('skater');
          this.events.push({ type: 'hint', key: 'hintSkaterAlert', color: '#7ad7f0' });
        } else if (sp.kind === 'candle' && !this.hintFlags.has('candle')) {
          this.hintFlags.add('candle');
          this.events.push({ type: 'hint', key: 'hintCandleAlert', color: '#ff8b3d' });
        } else if (sp.kind === 'boss' && !this.hintFlags.has('boss')) {
          this.hintFlags.add('boss');
          this.events.push({ type: 'impact', tier: 'medium', colF: 0.3, rowF: row + 0.5, particle: 'gold' });
          this.events.push({ type: 'hint', key: 'hintBossAlert', color: '#e64a4a', durationMs: 5500 });
        }
      }
    });

    if (
      this.spawnedInWave.size >= wave.spawns.length &&
      this.enemies.length === 0
    ) {
      this.ensureNextSurvivalWave();
      if (this.waveIndex < this.dynamicWaves.length - 1) {
        this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + wave.rewardSnow);
        this.waveIndex++;
        this.waveElapsedSec = 0;
        this.spawnedInWave.clear();
        const isBoss = this.dynamicWaves[this.waveIndex].spawns.some((s) => s.kind === 'boss');
        this.events.push({
          type: 'wave_banner',
          wave: this.waveIndex + 1,
          totalWaves: this.level.isSurvival ? 99 : this.dynamicWaves.length,
          isBoss,
        });
      }
    }
  }

  private createEnemy(kind: EnemyKind, row: number, hpMultiplier: number, isSummoned = false): InternalEnemy {
    const spec = ENEMY_SPECS[kind];
    const maxHp = Math.round(spec.maxHp * hpMultiplier);
    return {
      id: this.nextId++,
      kind,
      row,
      colF: 0.12,
      hp: maxHp,
      maxHp,
      chillSec: 0,
      candleOutSec: 0,
      flashSec: 0,
      wobblePhase: this.rng.next() * Math.PI * 2,
      onIce: false,
      bossScorchTimer: 3.5,
      scoredBySnowball: false,
      isSummoned,
    };
  }

  private applyHeatSources(): void {
    for (const t of this.towers) {
      if (t.kind === 'coal_stove') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            this.grid.applyHeat(t.col + dc, t.row + dr, dc === 0 && dr === 0 ? 1.5 : 0.7);
          }
        }
      }
    }
    for (const e of this.enemies) {
      if (e.kind === 'candle' && e.candleOutSec <= 0) {
        const col = this.clampCol(Math.floor(e.colF));
        const tile = this.grid.getTile(col, e.row);
        if (tile?.state !== 'puddle') {
          this.grid.applyHeat(col, e.row, 1.5);
          this.grid.applyHeat(col + 1, e.row, 1.2);
        }
      }
    }
  }

  private updateTowers(dtSec: number): void {
    const meltMult = this.level.meltMultiplier ?? 1.0;

    for (let i = this.towers.length - 1; i >= 0; i--) {
      const t = this.towers[i];
      if (t.recoilOffset > 0) t.recoilOffset = Math.max(0, t.recoilOffset - dtSec * 0.45);
      if (t.jawSnapSec > 0) t.jawSnapSec = Math.max(0, t.jawSnapSec - dtSec);
      t.kurtShieldSec = this.kurtSec;

      const tile = this.grid.getTile(t.col, t.row);
      const tileHeat = (tile?.baseHeat ?? 0) + (tile?.dynamicHeat ?? 0);
      if (tileHeat >= 0.65 && !this.hintFlags.has('melt')) {
        this.hintFlags.add('melt');
        this.events.push({ type: 'hint', key: 'hintMeltWarning', color: '#ff8b3d' });
      }

      const spec = TOWER_SPECS[t.kind];
      if (this.kurtSec <= 0 && spec.meltPerSec > 0) {
        const heatFactor = 1 + tileHeat * 2.4;
        t.snowHp = Math.max(0, t.snowHp - spec.meltPerSec * meltMult * heatFactor * dtSec);
        if (t.snowHp <= 0) {
          this.meltedTowers++;
          this.grid.addPuddle(t.col, t.row);
          this.events.push({ type: 'sfx', sound: 'melt' });
          this.events.push({ type: 'burst', colF: t.col + 0.5, rowF: t.row + 0.5, particle: 'steam', count: 8, speed: 1.1 });
          this.towers.splice(i, 1);
          continue;
        }
      }

      if (t.kind === 'barricade') continue;

      t.cooldownLeftMs -= dtSec * 1000;
      if (t.cooldownLeftMs > 0) continue;

      const helmetDmgMult =
        t.hasMinerHelmet && t.kind === 'nutcracker' ? SNOW_BALANCE.easterEggNutcrackerDamageMult : 1.0;
      const tierDamage = Math.round(spec.damage * (1 + (t.tier - 1) * 0.4) * helmetDmgMult);
      const cooldown =
        spec.cooldownMs *
        (1 - (t.tier - 1) * 0.12) *
        (this.baursakSec > 0 ? SNOW_BALANCE.baursakCooldownMult : 1.0);
      const towerCenterX = t.col + 0.5;

      if (t.kind === 'coal_stove') {
        const hitAny = this.enemies.filter(
          (e) => Math.hypot(e.colF - towerCenterX, e.row - t.row) <= spec.rangeTiles
        );
        if (hitAny.length > 0) {
          t.cooldownLeftMs = cooldown;
          t.recoilOffset = 0.07;
          this.events.push({ type: 'pop_entity', entityId: t.id });
          this.events.push({
            type: 'burst',
            colF: towerCenterX,
            rowF: t.row + 0.35,
            particle: 'steam',
            count: 10,
            speed: 1.3,
          });
          for (const e of hitAny) {
            const idx = this.enemies.indexOf(e);
            if (idx !== -1 && this.damageEnemy(e, tierDamage, 0.12)) {
              this.handleEnemyKilled(idx, false);
            }
          }
        }
        continue;
      }

      const target = this.enemies
        .filter(
          (e) =>
            e.row === t.row &&
            e.colF <= towerCenterX + 0.22 &&
            e.colF >= Math.max(-0.1, towerCenterX - spec.rangeTiles)
        )
        .sort((a, b) => b.colF - a.colF)[0];

      if (target) {
        t.cooldownLeftMs = cooldown;
        t.recoilOffset = 0.07;
        t.jawSnapSec = 0.16;
        this.events.push({ type: 'pop_entity', entityId: t.id });
        const isFrost = t.kind === 'snow_cannon';
        const speedMult = this.baursakSec > 0 ? SNOW_BALANCE.baursakShotSpeedMult : 1.0;
        this.shots.push({
          id: this.nextId++,
          row: t.row,
          colF: towerCenterX - 0.18,
          prevColF: towerCenterX - 0.18,
          kind: isFrost ? 'frost' : 'nut',
          vxTiles: (isFrost ? 3.2 : 4.3) * speedMult,
          damage: tierDamage,
        });
        if (!isFrost) this.events.push({ type: 'sfx', sound: 'nut_crack' });
      }
    }
  }

  private updateSnowballs(dtSec: number): void {
    for (let i = this.snowballs.length - 1; i >= 0; i--) {
      const ball = this.snowballs[i];
      ball.prevColF = ball.colF;
      const col = this.clampCol(Math.floor(ball.colF));
      const tile = this.grid.getTile(col, ball.row);
      const onIce = tile?.state === 'ice';
      const speedMult = onIce ? SNOW_BALANCE.rollIceSpeedMultiplier : 1.0;

      const step = ball.vxTiles * speedMult * dtSec;
      ball.colF += step;
      ball.distanceLeftTiles -= onIce ? step * 0.4 : step;
      ball.rotation += step * 2.4;

      if (ball.isKurtShot) {
        const startCol = this.clampCol(Math.floor(ball.prevColF));
        const endCol = this.clampCol(Math.floor(ball.colF));
        for (let c = Math.min(startCol, endCol); c <= Math.max(startCol, endCol); c++) {
          const key = `${c},${ball.row}`;
          if (c >= 1 && !ball.paintedCells.has(key)) {
            ball.paintedCells.add(key);
            this.grid.addSnowAmount(c, ball.row, SNOW_BALANCE.kurtSnowTrailAmount);
          }
        }
      }

      if (ball.distanceLeftTiles <= 0 || ball.pierceLeft <= 0 || ball.colF > TREE_LINE_COL + 0.15) {
        this.events.push({
          type: 'burst',
          colF: ball.colF,
          rowF: ball.row + 0.5,
          particle: ball.isKurtShot ? 'gold' : 'snow',
          count: 5,
          speed: 0.9,
        });
        this.snowballs.splice(i, 1);
      }
    }
  }

  private updateShots(dtSec: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.prevColF = s.colF;
      s.colF -= s.vxTiles * dtSec;

      const minX = Math.min(s.prevColF, s.colF) - 0.24;
      const maxX = Math.max(s.prevColF, s.colF) + 0.24;
      let hit = false;
      let hitIdx = -1;
      let bestColF = -Infinity;

      for (let ei = 0; ei < this.enemies.length; ei++) {
        const e = this.enemies[ei];
        if (e.row === s.row && e.colF >= minX && e.colF <= maxX && e.colF > bestColF) {
          bestColF = e.colF;
          hitIdx = ei;
        }
      }

      if (hitIdx !== -1) {
        const e = this.enemies[hitIdx];
        hit = true;
        const impactColF = Math.max(s.colF, Math.min(s.prevColF, e.colF));
        this.events.push({
          type: 'burst',
          colF: impactColF,
          rowF: s.row + 0.5,
          particle: s.kind === 'frost' ? 'ice' : 'wood',
          count: 4,
          speed: 1.0,
        });
        if (s.kind === 'frost') {
          e.chillSec = 2.8;
          const c = this.clampCol(Math.floor(e.colF));
          if (this.grid.freezeTile(c, e.row, 1.0) || this.grid.freezeTile(c + 1, e.row, 1.0)) {
            this.iceFrozenCount++;
            this.events.push({ type: 'sfx', sound: 'freeze' });
            this.events.push({
              type: 'burst',
              colF: e.colF,
              rowF: e.row + 0.5,
              particle: 'ice',
              count: 8,
              speed: 1.2,
            });
            if (!this.hintFlags.has('ice')) {
              this.hintFlags.add('ice');
              this.events.push({ type: 'hint', key: 'hintIceSlide', color: '#7ad7f0' });
            }
          }
        }
        if (this.damageEnemy(e, s.damage, s.kind === 'nut' ? 0.055 : 0.02)) {
          this.handleEnemyKilled(hitIdx, false);
        }
      }

      if (hit || s.colF < -0.2 || s.colF > TREE_LINE_COL + 0.2) {
        this.shots.splice(i, 1);
      }
    }
  }

  private updateSnowballHits(): void {
    for (const ball of this.snowballs) {
      if (ball.pierceLeft <= 0) continue;
      const minX = Math.min(ball.prevColF, ball.colF) - 0.32;
      const maxX = Math.max(ball.prevColF, ball.colF) + 0.32;

      const candidates = this.enemies
        .filter((e) => e.row === ball.row && !ball.hitIds.has(e.id) && e.colF >= minX && e.colF <= maxX)
        .sort((a, b) => a.colF - b.colF);

      for (const e of candidates) {
        if (ball.pierceLeft <= 0) break;
        const ei = this.enemies.indexOf(e);
        if (ei === -1) continue;

        const col = this.clampCol(Math.floor(e.colF));
        const onIce = this.grid.getTile(col, ball.row)?.state === 'ice';
        const dmg = Math.round(ball.damage * (onIce ? SNOW_BALANCE.rollIceDamageMultiplier : 1));
        const knockback = (0.38 + ball.size * 0.16) * (ball.isKurtShot ? SNOW_BALANCE.kurtKnockbackMult : 1.0);

        ball.hitIds.add(e.id);
        ball.pierceLeft--;
        if (!e.scoredBySnowball) {
          e.scoredBySnowball = true;
          this.snowballScore += 20;
        }
        this.advanceTutorial(4);
        this.triggerHitStop(ball.size >= 3 ? 0.08 : 0.045);
        this.events.push({ type: 'sfx', sound: 'snow_hit' });
        this.events.push({
          type: 'impact',
          tier: ball.size >= 3 ? 'large' : 'medium',
          colF: e.colF,
          rowF: e.row + 0.5,
          particle: ball.isKurtShot ? 'gold' : onIce ? 'ice' : 'snow',
        });
        if (this.damageEnemy(e, dmg, knockback)) {
          this.handleEnemyKilled(ei, true);
        }
      }
    }
  }

  private updateEnemies(dtSec: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.flashSec > 0) e.flashSec = Math.max(0, e.flashSec - dtSec);
      if (e.chillSec > 0) e.chillSec = Math.max(0, e.chillSec - dtSec);
      if (e.candleOutSec > 0) e.candleOutSec = Math.max(0, e.candleOutSec - dtSec);

      const col = this.clampCol(Math.floor(e.colF));
      const tile = this.grid.getTile(col, e.row);
      const surface = tile?.state ?? null;
      e.onIce = surface === 'ice';

      if (e.kind === 'candle' && e.candleOutSec <= 0 && surface === 'puddle') {
        e.candleOutSec = 3.2;
        this.events.push({ type: 'sfx', sound: 'melt' });
        this.events.push({ type: 'burst', colF: e.colF, rowF: e.row + 0.5, particle: 'steam', count: 6, speed: 0.9 });
      }

      if (e.kind === 'boss') {
        const summonRate = (e.chillSec > 0 ? 0.58 : 1.0) * (e.onIce ? 0.85 : 1.0);
        e.bossScorchTimer -= dtSec * summonRate;
        if (e.bossScorchTimer <= 0) {
          e.bossScorchTimer = 3.8;
          this.grid.addPuddle(col + 1, e.row);
          this.events.push({ type: 'burst', colF: e.colF + 0.2, rowF: e.row + 0.5, particle: 'ember', count: 8, speed: 1.0 });
          const activeSummons = this.enemies.filter((x) => x.isSummoned).length;
          if (activeSummons < SNOW_BALANCE.maxBossSummons) {
            const offset = e.row === 0 ? 1 : e.row === BOARD_ROWS - 1 ? -1 : this.rng.next() < 0.5 ? -1 : 1;
            const spawnRow = this.clampRow(e.row + offset);
            this.enemies.push(this.createEnemy('grunt', spawnRow, 0.9, true));
          }
        }
      }

      const blocking = this.towers.find(
        (t) => t.row === e.row && e.colF + 0.2 >= t.col + 0.28 && e.colF <= t.col + 0.72
      );

      if (blocking) {
        const kurtDmgMult = this.kurtSec > 0 ? 1 - SNOW_BALANCE.kurtDamageReduction : 1.0;
        const dps = ENEMY_SPECS[e.kind].towerDps * kurtDmgMult;
        blocking.snowHp = Math.max(0, blocking.snowHp - dps * dtSec);
        if (blocking.snowHp <= 0) {
          this.grid.addPuddle(blocking.col, blocking.row);
          this.events.push({
            type: 'impact',
            tier: 'small',
            colF: blocking.col + 0.5,
            rowF: blocking.row + 0.5,
            particle: 'snow',
          });
          const tIdx = this.towers.indexOf(blocking);
          if (tIdx !== -1) this.towers.splice(tIdx, 1);
        }
      } else if (e.kind === 'boss' && e.colF >= TREE_LINE_COL - 0.08) {
        e.colF = TREE_LINE_COL - 0.08;
        const prevTree = this.treeHp;
        this.treeHp = Math.max(0, this.treeHp - ENEMY_SPECS.boss.towerDps * dtSec);
        if (Math.floor(prevTree / 12) !== Math.floor(this.treeHp / 12)) {
          this.triggerHitStop(0.05);
          this.events.push({ type: 'impact', tier: 'medium', colF: TREE_LINE_COL + 0.15, rowF: e.row + 0.5, particle: 'ember' });
        }
      } else {
        const baseSpeed = ENEMY_SPECS[e.kind].speedTiles;
        let mult = 1.0;
        if (surface === 'ice') {
          mult *= e.kind === 'skater' ? 2.25 : e.kind === 'boss' ? 0.85 : 0.52;
        } else if (surface === 'snow') {
          mult *= 0.92;
        }
        if (e.chillSec > 0) mult *= 0.58;
        e.colF += baseSpeed * mult * dtSec;
      }

      e.wobblePhase += dtSec * (e.onIce && e.kind !== 'skater' ? 14 : 7);

      if (e.kind !== 'boss' && e.colF >= TREE_LINE_COL - 0.08) {
        this.treeHp = Math.max(0, this.treeHp - ENEMY_SPECS[e.kind].treeDamage);
        this.triggerHitStop(0.08);
        this.events.push({ type: 'impact', tier: 'large', colF: TREE_LINE_COL + 0.2, rowF: e.row + 0.5, particle: 'ember' });
        this.enemies.splice(i, 1);
      }
    }
  }

  private damageEnemy(e: InternalEnemy, amount: number, knockbackTiles: number): boolean {
    e.hp = Math.max(0, e.hp - amount);
    e.flashSec = 0.095;
    if (knockbackTiles > 0) {
      const resist = e.kind === 'boss' ? 0.25 : e.kind === 'armored' ? 0.5 : 1.0;
      e.colF = Math.max(0.08, e.colF - knockbackTiles * resist);
    }
    return e.hp <= 0;
  }

  private handleEnemyKilled(index: number, bySnowball: boolean): void {
    const e = this.enemies[index];
    const spec = ENEMY_SPECS[e.kind];
    this.miceScore += spec.score;
    if (bySnowball) {
      this.snowballScore += 35;
    }
    const earlyInterceptBonus = e.colF < SNOW_BALANCE.earlyInterceptCol ? SNOW_BALANCE.earlyInterceptSnowBonus : 0;
    this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + spec.snowReward + earlyInterceptBonus);
    if (earlyInterceptBonus > 0) {
      this.events.push({
        type: 'number_pop',
        colF: e.colF,
        rowF: e.row + 0.55,
        text: `+${earlyInterceptBonus} ❄`,
        color: '#7ad7f0',
      });
    }

    if (e.kind === 'boss') {
      this.triggerHitStop(0.11);
      this.events.push({ type: 'impact', tier: 'large', colF: e.colF, rowF: e.row + 0.5, particle: 'gold' });
    } else {
      this.events.push({
        type: 'burst',
        colF: e.colF,
        rowF: e.row + 0.5,
        particle: bySnowball ? 'snow' : 'gold',
        count: 7,
        speed: 1.2,
      });
    }

    this.events.push({
      type: 'number_pop',
      colF: e.colF,
      rowF: e.row + 0.25,
      text: `+${spec.score}${bySnowball ? ' ★' : ''}`,
      color: bySnowball ? '#9ee8ff' : '#f0c14b',
      large: e.kind === 'boss' || bySnowball,
    });

    const dropChance =
      e.kind === 'candle' || e.kind === 'armored'
        ? SNOW_BALANCE.dropEliteChance
        : SNOW_BALANCE.dropNormalChance;
    if (this.rng.next() < dropChance) {
      this.spawnKaragandaDrop(e.colF, e.row + 0.5);
    }

    this.enemies.splice(index, 1);
  }

  private spawnKaragandaDrop(colF: number, rowF: number): void {
    if (this.drops.length >= 3) return;
    const kinds: BuffKind[] = ['kurt', 'baursak', 'tea', 'coal'];
    const kind = kinds[this.rng.int(0, kinds.length - 1)];
    const id = this.nextId++;
    this.drops.push({
      id,
      colF: Math.max(0.6, Math.min(BOARD_COLS - 0.5, colF)),
      rowF: Math.max(0.4, Math.min(BOARD_ROWS - 0.4, rowF)),
      kind,
      ttl: 9.0,
    });
    this.events.push({ type: 'pop_entity', entityId: id });
  }

  private collectDrop(id: number): void {
    const idx = this.drops.findIndex((d) => d.id === id);
    if (idx === -1) return;
    const d = this.drops[idx];
    this.easterEggBonus += SNOW_BALANCE.dropCollectScore;
    this.snowBank = Math.min(SNOW_BALANCE.maxSnowBank, this.snowBank + SNOW_BALANCE.dropCollectSnow);
    this.events.push({ type: 'sfx', sound: 'buff' });
    this.events.push({ type: 'burst', colF: d.colF, rowF: d.rowF, particle: 'gold', count: 10, speed: 1.3 });
    this.drops.splice(idx, 1);
    this.grantBuffCharge(d.kind);
  }

  private updateDrops(dtSec: number): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      this.drops[i].ttl -= dtSec;
      if (this.drops[i].ttl <= 0) {
        this.drops.splice(i, 1);
      }
    }
  }

  private triggerHitStop(durationSec: number): void {
    if (this.hitStopCooldownSec > 0) return;
    this.hitStopRemainingSec = Math.max(this.hitStopRemainingSec, durationSec);
    this.hitStopCooldownSec = SNOW_BALANCE.hitStopCooldownSec;
  }

  private checkEndConditions(): void {
    if (this.finished) return;
    if (this.treeHp <= 0) {
      this.finished = true;
      this.wonRun = false;
      this.endDelayRemainingSec = 0.55;
      this.events.push({ type: 'sfx', sound: 'lose' });
      return;
    }

    if (this.level.isSurvival) return;
    const lastWave = this.dynamicWaves[this.dynamicWaves.length - 1];
    const allWavesDone =
      this.waveIndex === this.dynamicWaves.length - 1 &&
      this.spawnedInWave.size >= lastWave.spawns.length &&
      this.enemies.length === 0;
    if (allWavesDone) {
      this.finished = true;
      this.wonRun = true;
      this.endDelayRemainingSec = 0.55;
      this.events.push({ type: 'sfx', sound: 'win' });
      this.events.push({ type: 'burst', colF: TREE_LINE_COL + 0.5, rowF: 2.5, particle: 'gold', count: 24, speed: 2.0 });
    }
  }

  private computeBreakdown(): ScoreBreakdown {
    const treeBonus = this.wonRun ? Math.round(this.treeHp * 6 + this.towers.length * 40) : 0;
    const total = this.miceScore + this.snowballScore + treeBonus + this.easterEggBonus;
    const rankEligible = this.wonRun || (Boolean(this.level.isSurvival) && this.waveIndex >= 2);
    const rank = scoreboard.computeRank(total, rankEligible, this.level.rankThresholds);
    return {
      miceScore: this.miceScore,
      snowballScore: this.snowballScore,
      treeBonus,
      easterEggBonus: this.easterEggBonus,
      total,
      rank,
      act: this.level.act,
      won: this.wonRun,
    };
  }

  private advanceTutorial(step: number): void {
    if (step > this.tutorialStep && this.tutorialStep < 4) {
      this.tutorialStep = step;
    }
  }

  private emitRollSfx(ratio: number): void {
    if (this.simClockSec - this.dragLastRollSfxAt >= 0.095) {
      this.dragLastRollSfxAt = this.simClockSec;
      this.events.push({ type: 'sfx', sound: 'roll', ratio });
    }
  }

  private findTowerAt(col: number, row: number): InternalTower | undefined {
    return this.towers.find((t) => t.col === col && t.row === row);
  }

  private clampCol(c: number): number {
    return Math.max(0, Math.min(BOARD_COLS - 1, c));
  }

  private clampRow(r: number): number {
    return Math.max(0, Math.min(BOARD_ROWS - 1, r));
  }

  private canCallNextWaveFor(wave: WaveConfig | undefined): boolean {
    if (!wave) return false;
    return (
      this.spawnedInWave.size >= wave.spawns.length &&
      (Boolean(this.level.isSurvival) || this.waveIndex < this.dynamicWaves.length - 1)
    );
  }

  getViewSnapshot(): SimViewSnapshot {
    const wave = this.getCurrentWave();
    const canCallNextWave = this.canCallNextWaveFor(wave);

    const laneAlerts: LaneAlert[] = [];
    if (wave) {
      const seenRows = new Set<number>();
      wave.spawns.forEach((sp, idx) => {
        const row = sp.row ?? 2;
        const delta = sp.delaySec - this.waveElapsedSec;
        if (!this.spawnedInWave.has(idx) && delta > 0 && delta <= 1.8 && !seenRows.has(row)) {
          seenRows.add(row);
          laneAlerts.push({ row, kind: sp.kind });
        }
      });
    }

    const dragInfo = this.computeDragIntent(true);
    const dragTier: 'S' | 'M' | 'L' =
      this.dragGatheredMass >= 42 ? 'L' : this.dragGatheredMass >= 24 ? 'M' : 'S';

    return {
      act: this.level.act,
      isSurvival: Boolean(this.level.isSurvival),
      wave: this.waveIndex + 1,
      totalWaves: this.level.isSurvival ? 99 : this.dynamicWaves.length,
      waveElapsedSec: this.waveElapsedSec,
      snowBank: this.snowBank,
      treeHp: this.treeHp,
      maxTreeHp: this.level.treeHp,
      score: this.miceScore + this.snowballScore + this.easterEggBonus,
      speedMultiplier: this.speedMultiplier,
      paused: this.paused,
      finished: this.finished,
      secretUnlocked: this.secretUnlocked,
      baursakSec: this.baursakSec,
      kurtSec: this.kurtSec,
      kurtActive: this.kurtSec > 0,
      buffCharges: { ...this.buffCharges },
      bowlCooldownSec: this.bowlCooldownSec,
      canCallNextWave,
      tutorialStep: this.tutorialStep,
      tileDirtyEpoch: this.grid.dirtyEpoch,
      tiles: this.grid.tiles,
      towers: this.towers,
      enemies: this.enemies,
      shots: this.shots,
      snowballs: this.snowballs,
      drops: this.drops,
      drag: {
        active: this.dragActive,
        colF: this.dragCurColF,
        rowF: this.dragCurRowF,
        hoverCol: this.dragActive ? this.dragLastCellCol : null,
        hoverRow: this.dragActive ? this.dragLastCellRow : null,
        gatheredMass: this.dragGatheredMass,
        isGenuineRoll: this.isGenuineRoll(),
        tier: dragTier,
        intent: dragInfo.intent,
        effectiveCost: dragInfo.effectiveCost,
        discount: dragInfo.discount,
        targetRow: dragInfo.targetRow,
      },
      laneAlerts,
      cursor: {
        visible: this.cursorVisible,
        col: this.cursorCol,
        row: this.cursorRow,
      },
      telemetry: {
        simTick: this.simTick,
        snowballsRolled: this.snowballsRolled,
        snowballsThrown: this.snowballsThrown,
        rollBuiltTowers: this.rollBuiltTowers,
        meltedTowers: this.meltedTowers,
        iceFrozenCount: this.iceFrozenCount,
      },
    };
  }

  getHudSnapshot(): HudSnapshot {
    const canCallNextWave = this.canCallNextWaveFor(this.getCurrentWave());
    const dragInfo = this.computeDragIntent(true);
    const dragTier: 'S' | 'M' | 'L' =
      this.dragGatheredMass >= 42 ? 'L' : this.dragGatheredMass >= 24 ? 'M' : 'S';

    const selectedTowerObj =
      this.selectedSlotCol !== null && this.selectedSlotRow !== null
        ? this.findTowerAt(this.selectedSlotCol, this.selectedSlotRow)
        : undefined;

    return {
      act: this.level.act,
      isSurvival: Boolean(this.level.isSurvival),
      actTitleKey: this.level.titleKey,
      wave: this.waveIndex + 1,
      totalWaves: this.level.isSurvival ? 99 : this.dynamicWaves.length,
      snowBank: this.snowBank,
      treeHp: this.treeHp,
      maxTreeHp: this.level.treeHp,
      score: this.miceScore + this.snowballScore + this.easterEggBonus,
      speed: this.speedMultiplier,
      paused: this.paused,
      canCallNextWave,
      baursakSec: this.baursakSec,
      kurtSec: this.kurtSec,
      kurtActive: this.kurtSec > 0,
      buffCharges: { ...this.buffCharges },
      bowlCooldownSec: this.bowlCooldownSec,
      selectedTower: this.selectedTower,
      bowlMode: this.bowlMode,
      selectedSlotTower: selectedTowerObj
        ? {
            col: selectedTowerObj.col,
            row: selectedTowerObj.row,
            kind: selectedTowerObj.kind,
            tier: selectedTowerObj.tier,
            salvageGain: Math.floor(selectedTowerObj.paidSnow * SNOW_BALANCE.salvageRefundRatio),
          }
        : null,
      dragDiscount: dragInfo.discount,
      dragActive: this.dragActive && this.dragGatheredMass > 0,
      dragTier,
      dragIntent: dragInfo.intent,
      tutorialStep: this.tutorialStep,
    };
  }
}
