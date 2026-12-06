import type { EnemyKind } from './balanceConfig.ts';

export type MapAtmosphere = 'hearth' | 'blizzard' | 'siege' | 'survival';

export interface WaveSpawnEntry {
  kind: EnemyKind;
  delaySec: number;
  row?: number;
}

export interface WaveConfig {
  spawns: WaveSpawnEntry[];
  hpMultiplier: number;
  rewardSnow: number;
}

export interface LevelConfig {
  act: 1 | 2 | 3 | 4;
  titleKey: 'act1Name' | 'act2Name' | 'act3Name' | 'survivalName';
  atmosphere: MapAtmosphere;
  isSurvival?: boolean;
  treeHp: number;
  initialSnowBank?: number;
  meltMultiplier?: number;
  rankThresholds: { s: number; a: number };
  heatSpots: Array<{ col: number; row: number; intensity: number }>;
  initialIce: Array<{ col: number; row: number }>;
  initialPuddles: Array<{ col: number; row: number }>;
  waves: WaveConfig[];
}

export const LEVELS: LevelConfig[] = [
  {
    act: 1,
    titleKey: 'act1Name',
    atmosphere: 'hearth',
    treeHp: 100,
    initialSnowBank: 55,
    meltMultiplier: 1.0,
    rankThresholds: { s: 1450, a: 1000 },
    heatSpots: [
      { col: 0, row: 3, intensity: 1.25 },
      { col: 0, row: 4, intensity: 1.5 },
    ],
    initialIce: [
      { col: 3, row: 1 },
      { col: 4, row: 1 },
    ],
    initialPuddles: [
      { col: 2, row: 1 },
      { col: 2, row: 3 },
      { col: 4, row: 2 },
    ],
    waves: [
      {
        hpMultiplier: 0.9,
        rewardSnow: 25,
        spawns: [
          { kind: 'grunt', delaySec: 2.5, row: 1 },
          { kind: 'grunt', delaySec: 6.5, row: 2 },
          { kind: 'grunt', delaySec: 10.5, row: 3 },
          { kind: 'candle', delaySec: 14.5, row: 2 },
        ],
      },
      {
        hpMultiplier: 1.0,
        rewardSnow: 30,
        spawns: [
          { kind: 'grunt', delaySec: 1.5, row: 0 },
          { kind: 'candle', delaySec: 4.5, row: 2 },
          { kind: 'grunt', delaySec: 7.5, row: 3 },
          { kind: 'armored', delaySec: 10.5, row: 2 },
          { kind: 'grunt', delaySec: 13.5, row: 1 },
        ],
      },
      {
        hpMultiplier: 1.08,
        rewardSnow: 40,
        spawns: [
          { kind: 'skater', delaySec: 1.5, row: 1 },
          { kind: 'candle', delaySec: 4.0, row: 2 },
          { kind: 'armored', delaySec: 7.0, row: 2 },
          { kind: 'skater', delaySec: 9.5, row: 1 },
          { kind: 'grunt', delaySec: 12.0, row: 4 },
          { kind: 'candle', delaySec: 14.5, row: 3 },
        ],
      },
    ],
  },
  {
    act: 2,
    titleKey: 'act2Name',
    atmosphere: 'blizzard',
    treeHp: 100,
    initialSnowBank: 70,
    meltMultiplier: 1.15,
    rankThresholds: { s: 2100, a: 1500 },
    heatSpots: [
      { col: 0, row: 4, intensity: 1.15 },
      { col: 3, row: 2, intensity: 0.85 },
    ],
    initialIce: [
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 4, row: 1 },
      { col: 2, row: 3 },
      { col: 3, row: 3 },
      { col: 4, row: 3 },
    ],
    initialPuddles: [
      { col: 5, row: 1 },
      { col: 5, row: 3 },
    ],
    waves: [
      {
        hpMultiplier: 1.05,
        rewardSnow: 35,
        spawns: [
          { kind: 'grunt', delaySec: 1.5, row: 0 },
          { kind: 'skater', delaySec: 4.0, row: 1 },
          { kind: 'grunt', delaySec: 7.0, row: 2 },
          { kind: 'skater', delaySec: 10.5, row: 3 },
        ],
      },
      {
        hpMultiplier: 1.12,
        rewardSnow: 40,
        spawns: [
          { kind: 'candle', delaySec: 1.5, row: 2 },
          { kind: 'skater', delaySec: 3.5, row: 1 },
          { kind: 'grunt', delaySec: 6.0, row: 4 },
          { kind: 'armored', delaySec: 8.5, row: 2 },
          { kind: 'skater', delaySec: 11.5, row: 1 },
          { kind: 'grunt', delaySec: 14.0, row: 0 },
        ],
      },
      {
        hpMultiplier: 1.2,
        rewardSnow: 45,
        spawns: [
          { kind: 'armored', delaySec: 1.5, row: 1 },
          { kind: 'candle', delaySec: 3.5, row: 3 },
          { kind: 'skater', delaySec: 5.5, row: 1 },
          { kind: 'skater', delaySec: 8.0, row: 3 },
          { kind: 'grunt', delaySec: 10.0, row: 2 },
          { kind: 'candle', delaySec: 12.5, row: 0 },
          { kind: 'armored', delaySec: 15.0, row: 4 },
        ],
      },
      {
        hpMultiplier: 1.25,
        rewardSnow: 50,
        spawns: [
          { kind: 'skater', delaySec: 1.0, row: 1 },
          { kind: 'skater', delaySec: 2.8, row: 3 },
          { kind: 'candle', delaySec: 4.5, row: 2 },
          { kind: 'armored', delaySec: 7.0, row: 1 },
          { kind: 'armored', delaySec: 9.5, row: 3 },
          { kind: 'candle', delaySec: 12.0, row: 4 },
          { kind: 'grunt', delaySec: 14.0, row: 0 },
        ],
      },
    ],
  },
  {
    act: 3,
    titleKey: 'act3Name',
    atmosphere: 'siege',
    treeHp: 120,
    initialSnowBank: 85,
    meltMultiplier: 1.15,
    rankThresholds: { s: 2900, a: 2100 },
    heatSpots: [
      { col: 0, row: 0, intensity: 1.0 },
      { col: 0, row: 4, intensity: 1.2 },
    ],
    initialIce: [
      { col: 2, row: 2 },
      { col: 3, row: 2 },
      { col: 4, row: 2 },
      { col: 5, row: 2 },
    ],
    initialPuddles: [
      { col: 3, row: 1 },
      { col: 3, row: 3 },
    ],
    waves: [
      {
        hpMultiplier: 1.15,
        rewardSnow: 40,
        spawns: [
          { kind: 'grunt', delaySec: 1.5, row: 0 },
          { kind: 'skater', delaySec: 3.5, row: 2 },
          { kind: 'candle', delaySec: 6.0, row: 3 },
          { kind: 'armored', delaySec: 9.0, row: 1 },
        ],
      },
      {
        hpMultiplier: 1.25,
        rewardSnow: 45,
        spawns: [
          { kind: 'skater', delaySec: 1.2, row: 2 },
          { kind: 'candle', delaySec: 3.0, row: 1 },
          { kind: 'armored', delaySec: 5.5, row: 2 },
          { kind: 'skater', delaySec: 8.0, row: 0 },
          { kind: 'candle', delaySec: 10.5, row: 4 },
          { kind: 'grunt', delaySec: 12.5, row: 3 },
        ],
      },
      {
        hpMultiplier: 1.3,
        rewardSnow: 50,
        spawns: [
          { kind: 'armored', delaySec: 1.2, row: 1 },
          { kind: 'armored', delaySec: 3.5, row: 3 },
          { kind: 'candle', delaySec: 5.5, row: 2 },
          { kind: 'skater', delaySec: 7.5, row: 2 },
          { kind: 'candle', delaySec: 10.0, row: 0 },
          { kind: 'skater', delaySec: 12.0, row: 4 },
          { kind: 'grunt', delaySec: 14.0, row: 1 },
        ],
      },
      {
        hpMultiplier: 1.35,
        rewardSnow: 55,
        spawns: [
          { kind: 'candle', delaySec: 1.0, row: 0 },
          { kind: 'candle', delaySec: 2.5, row: 4 },
          { kind: 'skater', delaySec: 4.5, row: 2 },
          { kind: 'armored', delaySec: 6.5, row: 1 },
          { kind: 'armored', delaySec: 8.5, row: 3 },
          { kind: 'skater', delaySec: 10.5, row: 0 },
          { kind: 'grunt', delaySec: 12.5, row: 2 },
        ],
      },
      {
        hpMultiplier: 1.0,
        rewardSnow: 100,
        spawns: [
          { kind: 'grunt', delaySec: 1.0, row: 1 },
          { kind: 'skater', delaySec: 2.5, row: 2 },
          { kind: 'boss', delaySec: 4.5, row: 2 },
          { kind: 'candle', delaySec: 8.0, row: 1 },
          { kind: 'candle', delaySec: 10.5, row: 3 },
          { kind: 'armored', delaySec: 13.5, row: 0 },
          { kind: 'armored', delaySec: 16.0, row: 4 },
        ],
      },
    ],
  },
];

export const SURVIVAL_LEVEL: LevelConfig = {
  act: 4,
  titleKey: 'survivalName',
  atmosphere: 'survival',
  isSurvival: true,
  treeHp: 120,
  initialSnowBank: 80,
  meltMultiplier: 1.1,
  rankThresholds: { s: 3200, a: 2000 },
  heatSpots: [
    { col: 0, row: 4, intensity: 1.15 },
    { col: 4, row: 2, intensity: 0.78 },
  ],
  initialIce: [
    { col: 6, row: 0 },
    { col: 7, row: 0 },
    { col: 6, row: 4 },
    { col: 7, row: 4 },
  ],
  initialPuddles: [
    { col: 2, row: 1 },
    { col: 2, row: 3 },
  ],
  waves: [
    {
      hpMultiplier: 1.0,
      rewardSnow: 35,
      spawns: [
        { kind: 'grunt', delaySec: 1.5, row: 1 },
        { kind: 'skater', delaySec: 4.0, row: 0 },
        { kind: 'candle', delaySec: 6.5, row: 2 },
        { kind: 'grunt', delaySec: 9.0, row: 3 },
        { kind: 'armored', delaySec: 12.0, row: 4 },
      ],
    },
    {
      hpMultiplier: 1.15,
      rewardSnow: 45,
      spawns: [
        { kind: 'skater', delaySec: 1.2, row: 0 },
        { kind: 'skater', delaySec: 3.0, row: 4 },
        { kind: 'candle', delaySec: 5.0, row: 2 },
        { kind: 'armored', delaySec: 7.5, row: 1 },
        { kind: 'candle', delaySec: 10.0, row: 3 },
        { kind: 'grunt', delaySec: 12.0, row: 2 },
      ],
    },
    {
      hpMultiplier: 1.28,
      rewardSnow: 55,
      spawns: [
        { kind: 'armored', delaySec: 1.2, row: 1 },
        { kind: 'armored', delaySec: 3.2, row: 3 },
        { kind: 'skater', delaySec: 5.0, row: 0 },
        { kind: 'candle', delaySec: 7.0, row: 2 },
        { kind: 'skater', delaySec: 9.0, row: 4 },
        { kind: 'candle', delaySec: 11.5, row: 1 },
        { kind: 'grunt', delaySec: 13.5, row: 3 },
      ],
    },
  ],
};

export function getLevelByAct(act: 1 | 2 | 3 | 4): LevelConfig {
  if (act === 4) return SURVIVAL_LEVEL;
  return LEVELS.find((l) => l.act === act) ?? LEVELS[0];
}
