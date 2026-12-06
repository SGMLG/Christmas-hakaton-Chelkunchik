export interface BeatDescriptor {
  waveIndex: number;
  type: 'teach' | 'combat' | 'rest' | 'climax';
  intensity: number;
}

export interface WaveLike {
  spawns: Array<{ kind: string; delaySec: number; row?: number }>;
  hpMultiplier: number;
  rewardSnow: number;
}

export interface LevelLike {
  act: number;
  treeHp: number;
  waves: WaveLike[];
}

export function deriveBeatsForLevel(level: LevelLike): BeatDescriptor[] {
  return level.waves.map((wave, idx) => {
    const hasBoss = wave.spawns.some((s) => s.kind === 'boss');
    const isFirstActTeach = level.act === 1 && idx === 0;
    const count = wave.spawns.length;
    const intensity = hasBoss
      ? 1.0
      : Math.min(0.95, Number(((count * wave.hpMultiplier) / 10).toFixed(2)));
    const type: BeatDescriptor['type'] = isFirstActTeach
      ? 'teach'
      : hasBoss
        ? 'climax'
        : 'combat';
    return { waveIndex: idx, type, intensity };
  });
}

export function validateLevelPacing(levels: LevelLike[]): string[] {
  const problems: string[] = [];
  if (levels.length < 3) {
    problems.push(`Expected 3 acts, got ${levels.length}`);
    return problems;
  }

  // First beat of Act 1 must be a safe teaching beat
  const act1Beats = deriveBeatsForLevel(levels[0]);
  if (act1Beats.length === 0 || act1Beats[0].type !== 'teach') {
    problems.push('Act 1 does not open with a teach beat');
  }
  if (act1Beats[0] && act1Beats[0].intensity > 0.5) {
    problems.push(`Act 1 teach beat intensity too high (${act1Beats[0].intensity})`);
  }

  for (const level of levels) {
    if (level.treeHp <= 0) {
      problems.push(`Act ${level.act} has non-positive treeHp`);
    }
    level.waves.forEach((w, wIdx) => {
      if (w.spawns.length === 0) {
        problems.push(`Act ${level.act} wave ${wIdx + 1} has 0 spawns`);
      }
      for (let i = 1; i < w.spawns.length; i++) {
        if (w.spawns[i].delaySec < w.spawns[i - 1].delaySec) {
          problems.push(`Act ${level.act} wave ${wIdx + 1} spawn delays are not monotonic`);
        }
      }
    });
  }

  // Final act must culminate in Boss climax
  const finalBeats = deriveBeatsForLevel(levels[levels.length - 1]);
  if (!finalBeats.some((b) => b.type === 'climax')) {
    problems.push('Final act missing climax boss wave');
  }
  return problems;
}
