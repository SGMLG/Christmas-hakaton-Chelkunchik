export type TowerKind = 'nutcracker' | 'snow_cannon' | 'barricade' | 'coal_stove';
export type EnemyKind = 'grunt' | 'skater' | 'candle' | 'armored' | 'boss';
export type BuffKind = 'kurt' | 'baursak' | 'tea' | 'coal';

export interface TowerSpec {
  kind: TowerKind;
  cost: number;
  maxHp: number;
  meltPerSec: number;
  rangeTiles: number;
  cooldownMs: number;
  damage: number;
  color: number;
}

export const TOWER_SPECS: Record<TowerKind, TowerSpec> = {
  nutcracker: {
    kind: 'nutcracker',
    cost: 35,
    maxHp: 130,
    meltPerSec: 1.8,
    rangeTiles: 3.6,
    cooldownMs: 1100,
    damage: 34,
    color: 0xc93838,
  },
  snow_cannon: {
    kind: 'snow_cannon',
    cost: 45,
    maxHp: 110,
    meltPerSec: 1.9,
    rangeTiles: 5.5,
    cooldownMs: 1350,
    damage: 20,
    color: 0x4da6ff,
  },
  barricade: {
    kind: 'barricade',
    cost: 25,
    maxHp: 280,
    meltPerSec: 1.4,
    rangeTiles: 0,
    cooldownMs: 0,
    damage: 0,
    color: 0xd9eeff,
  },
  coal_stove: {
    kind: 'coal_stove',
    cost: 55,
    maxHp: 160,
    meltPerSec: 0,
    rangeTiles: 1.75,
    cooldownMs: 1350,
    damage: 28,
    color: 0xff8b3d,
  },
};

export interface EnemySpec {
  kind: EnemyKind;
  maxHp: number;
  speedTiles: number; // tiles per second
  towerDps: number;
  treeDamage: number;
  score: number;
  snowReward: number;
}

export const ENEMY_SPECS: Record<EnemyKind, EnemySpec> = {
  grunt: {
    kind: 'grunt',
    maxHp: 68,
    speedTiles: 0.42,
    towerDps: 18,
    treeDamage: 14,
    score: 40,
    snowReward: 8,
  },
  skater: {
    kind: 'skater',
    maxHp: 85,
    speedTiles: 0.44,
    towerDps: 20,
    treeDamage: 16,
    score: 65,
    snowReward: 10,
  },
  candle: {
    kind: 'candle',
    maxHp: 96,
    speedTiles: 0.36,
    towerDps: 36,
    treeDamage: 18,
    score: 80,
    snowReward: 12,
  },
  armored: {
    kind: 'armored',
    maxHp: 215,
    speedTiles: 0.28,
    towerDps: 26,
    treeDamage: 22,
    score: 110,
    snowReward: 15,
  },
  boss: {
    kind: 'boss',
    maxHp: 860,
    speedTiles: 0.21,
    towerDps: 48,
    treeDamage: 999,
    score: 500,
    snowReward: 40,
  },
};

export const BUFF_COSTS: Record<BuffKind, number> = {
  kurt: 30,
  baursak: 35,
  tea: 30,
  coal: 45,
};

export const SNOW_BALANCE = {
  initialSnowBank: 75,
  maxSnowBank: 250,
  firstBlizzardSec: 11,
  blizzardIntervalSec: 14,
  blizzardSnowGain: 24,
  emergencySnowThreshold: 25,
  emergencySnowGain: 22,
  tapSnowGain: 14,
  repairSnowCost: 15,
  repairHpAmount: 55,
  upgradeSnowCost: 30,
  salvageRefundRatio: 0.5,
  unspentRollBankRatio: 0.5,
  rollDiscountPerMass: 0.55,
  rollMaxDiscountRatio: 0.5,
  rollTier2MassThreshold: 48,
  rollUpgradeMaxDiscount: 20,
  minRollDragTiles: 0.65,
  minRollVisitedTiles: 2,
  flickDeltaColThreshold: 0.52,
  bowlCooldownSec: 1.6,
  rollBaseSpeedTiles: 3.1,
  rollIceSpeedMultiplier: 2.0,
  rollIceDamageMultiplier: 1.45,
  puddleFreezeThreshold: 1.0,
  iceMeltThreshold: 1.0,
  snowMeltRatePerHeat: 4.5,
  iceMeltRatePerHeat: 0.45,
  dynamicHeatDecayPerSec: 1.8,
  kurtDurationSec: 10,
  kurtDamageReduction: 0.4,
  kurtSnowTrailAmount: 35,
  kurtKnockbackMult: 1.25,
  baursakDurationSec: 10,
  baursakCooldownMult: 0.65,
  baursakShotSpeedMult: 1.25,
  teaBaseHeal: 25,
  teaPercentHeal: 0.3,
  teaHeatSuppressSec: 2.5,
  coalBaseDamage: 35,
  coalMaxHpPercent: 0.12,
  coalIceBurstDamage: 45,
  coalIceBurstRadius: 0.8,
  coalKnockbackTiles: 0.35,
  coalBossMinKnockbackTiles: 0.15,
  hitStopCooldownSec: 0.28,
  maxBuffCharges: 2,
  dropOverflowSnow: 15,
  dropCollectSnow: 10,
  dropCollectScore: 50,
  dropNormalChance: 0.12,
  dropEliteChance: 0.45,
  easterEggBonusScore: 150,
  easterEggNutcrackerDamageMult: 1.1,
  maxBossSummons: 4,
  earlyInterceptCol: 4.0,
  earlyInterceptSnowBonus: 5,
} as const;
