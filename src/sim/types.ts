import type { BuffKind, EnemyKind, TowerKind } from '../config/balanceConfig.ts';
import type { ScoreBreakdown } from '../services/ScoreboardService.ts';

export type SurfaceState = 'snow' | 'packed' | 'puddle' | 'ice';
export type DragIntent = 'none' | 'bowl' | 'build' | 'repair' | 'upgrade' | 'harvest';

export interface SnowTileState {
  col: number;
  row: number;
  state: SurfaceState;
  snowAmount: number;
  baseHeat: number;
  dynamicHeat: number;
  freezeProgress: number;
  meltProgress: number;
}

export interface TowerView {
  id: number;
  col: number;
  row: number;
  kind: TowerKind;
  tier: 1 | 2 | 3;
  snowHp: number;
  maxSnowHp: number;
  paidSnow: number;
  kurtShieldSec: number;
  hasMinerHelmet: boolean;
  recoilOffset: number;
  jawSnapSec: number;
}

export interface EnemyView {
  id: number;
  kind: EnemyKind;
  row: number;
  colF: number;
  hp: number;
  maxHp: number;
  chillSec: number;
  candleOutSec: number;
  flashSec: number;
  wobblePhase: number;
  onIce: boolean;
}

export interface ShotView {
  id: number;
  row: number;
  colF: number;
  kind: 'nut' | 'frost';
}

export interface SnowballView {
  id: number;
  row: number;
  colF: number;
  size: 1 | 2 | 3;
  rotation: number;
  isKurtShot: boolean;
}

export interface DropView {
  id: number;
  colF: number;
  rowF: number;
  kind: BuffKind;
  ttl: number;
}

export interface DragPreviewState {
  active: boolean;
  colF: number;
  rowF: number;
  hoverCol: number | null;
  hoverRow: number | null;
  gatheredMass: number;
  isGenuineRoll: boolean;
  tier: 'S' | 'M' | 'L';
  intent: DragIntent;
  effectiveCost: number;
  discount: number;
  targetRow: number;
}

export interface LaneAlert {
  row: number;
  kind: EnemyKind;
}

export interface SimViewSnapshot {
  act: 1 | 2 | 3 | 4;
  isSurvival: boolean;
  wave: number;
  totalWaves: number;
  waveElapsedSec: number;
  snowBank: number;
  treeHp: number;
  maxTreeHp: number;
  score: number;
  speedMultiplier: 1 | 2;
  paused: boolean;
  finished: boolean;
  secretUnlocked: boolean;
  baursakSec: number;
  kurtSec: number;
  kurtActive: boolean;
  buffCharges: Record<BuffKind, number>;
  bowlCooldownSec: number;
  canCallNextWave: boolean;
  tutorialStep: number; // 0..3, 4 = done
  tileDirtyEpoch: number;
  tiles: SnowTileState[][];
  towers: TowerView[];
  enemies: EnemyView[];
  shots: ShotView[];
  snowballs: SnowballView[];
  drops: DropView[];
  drag: DragPreviewState;
  laneAlerts: LaneAlert[];
  cursor: { visible: boolean; col: number; row: number };
  telemetry: {
    simTick: number;
    snowballsRolled: number;
    snowballsThrown: number;
    rollBuiltTowers: number;
    meltedTowers: number;
    iceFrozenCount: number;
  };
}

export interface HudSnapshot {
  act: 1 | 2 | 3 | 4;
  isSurvival: boolean;
  actTitleKey: 'act1Name' | 'act2Name' | 'act3Name' | 'survivalName';
  wave: number;
  totalWaves: number;
  snowBank: number;
  treeHp: number;
  maxTreeHp: number;
  score: number;
  speed: 1 | 2;
  paused: boolean;
  canCallNextWave: boolean;
  baursakSec: number;
  kurtSec: number;
  kurtActive: boolean;
  buffCharges: Record<BuffKind, number>;
  bowlCooldownSec: number;
  selectedTower: TowerKind;
  bowlMode: boolean;
  selectedSlotTower: { col: number; row: number; kind: TowerKind; tier: 1 | 2 | 3; salvageGain: number } | null;
  dragDiscount: number;
  dragActive: boolean;
  dragTier: 'S' | 'M' | 'L';
  dragIntent: DragIntent;
  tutorialStep: number;
}

export type SimCommand =
  | { type: 'select_tower'; kind: TowerKind }
  | { type: 'set_bowl_mode'; enabled: boolean }
  | { type: 'trigger_buff'; kind: BuffKind }
  | { type: 'next_wave' }
  | { type: 'toggle_speed' }
  | { type: 'toggle_pause'; paused?: boolean }
  | { type: 'dismiss_tutorial' }
  | { type: 'activate_secret' }
  | { type: 'collect_drop'; id: number }
  | { type: 'salvage_tower'; col: number; row: number }
  | { type: 'pointer_down'; colF: number; rowF: number }
  | { type: 'pointer_move'; colF: number; rowF: number }
  | { type: 'pointer_up'; colF: number; rowF: number }
  | { type: 'cancel_drag' }
  | { type: 'cursor_move'; dCol: number; dRow: number }
  | { type: 'cursor_build' }
  | { type: 'cursor_bowl' };

export type SimEvent =
  | { type: 'sfx'; sound: 'click' | 'roll' | 'throw' | 'snow_hit' | 'nut_crack' | 'build' | 'freeze' | 'melt' | 'buff' | 'easter_egg' | 'win' | 'lose'; ratio?: number }
  | { type: 'impact'; tier: 'small' | 'medium' | 'large'; colF: number; rowF: number; particle: 'snow' | 'ice' | 'wood' | 'steam' | 'gold' | 'ember' }
  | { type: 'burst'; colF: number; rowF: number; particle: 'snow' | 'ice' | 'wood' | 'steam' | 'gold' | 'ember'; count: number; speed: number }
  | { type: 'pop_entity'; entityId: number }
  | { type: 'number_pop'; colF: number; rowF: number; text: string; color: string; large?: boolean }
  | { type: 'hint'; key: 'hintSlotBuild' | 'hintIceSlide' | 'hintMeltWarning' | 'hintSkaterAlert' | 'hintCandleAlert' | 'hintBossAlert' | 'hintLargeRoll' | 'easterEggFound'; color: string; durationMs?: number }
  | { type: 'need_snow_toast'; missing: number; colF: number; rowF: number }
  | { type: 'wave_banner'; wave: number; totalWaves: number; isBoss: boolean }
  | { type: 'open_souvenir_modal' }
  | { type: 'game_ended'; breakdown: ScoreBreakdown };
