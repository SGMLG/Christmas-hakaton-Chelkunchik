import type { Locale } from '../i18n/types';

const SCORES_KEY = 'nutcracker_krg_scores_v1';

export interface ScoreBreakdown {
  miceScore: number;
  snowballScore: number;
  treeBonus: number;
  easterEggBonus: number;
  total: number;
  rank: 'S' | 'A' | 'B' | 'C';
  act: number;
  won: boolean;
}

export interface LeaderboardEntry {
  name: string;
  score: number;
  act: number;
  rank: 'S' | 'A' | 'B' | 'C';
  locale: Locale;
  date: string;
}

const DEFAULT_ENTRIES: LeaderboardEntry[] = [
  { name: 'Аяз-Ата (KRG)', score: 2450, act: 3, rank: 'S', locale: 'kk', date: '2026-12-04' },
  { name: 'Кенші Майқұдық', score: 1750, act: 2, rank: 'A', locale: 'kk', date: '2026-12-04' },
  { name: 'Мари (Гофман)', score: 1100, act: 1, rank: 'B', locale: 'ru', date: '2026-12-04' },
];

class ScoreboardServiceImpl {
  computeRank(
    total: number,
    won: boolean,
    thresholds: { s: number; a: number } = { s: 2200, a: 1400 }
  ): 'S' | 'A' | 'B' | 'C' {
    if (!won) return 'C';
    if (total >= thresholds.s) return 'S';
    if (total >= thresholds.a) return 'A';
    return 'B';
  }

  getEntries(): LeaderboardEntry[] {
    try {
      const raw = localStorage.getItem(SCORES_KEY);
      if (!raw) return [...DEFAULT_ENTRIES];
      const parsed = JSON.parse(raw) as LeaderboardEntry[];
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return [...DEFAULT_ENTRIES];
      }
      return parsed.sort((a, b) => b.score - a.score).slice(0, 10);
    } catch {
      return [...DEFAULT_ENTRIES];
    }
  }

  addEntry(entry: LeaderboardEntry): LeaderboardEntry[] {
    const cleanName = entry.name.trim().slice(0, 20) || 'Player';
    const next = [...this.getEntries(), { ...entry, name: cleanName }]
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    try {
      localStorage.setItem(SCORES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors.
    }
    return next;
  }
}

export const scoreboard = new ScoreboardServiceImpl();
