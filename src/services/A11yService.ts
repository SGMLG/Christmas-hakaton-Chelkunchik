const A11Y_KEY = 'nutcracker_krg_a11y_v1';

export interface AccessibilitySettings {
  shakeStrength: number; // 0 | 0.5 | 1.0
  reduceFlashes: boolean;
  reduceMotion: boolean;
}

class A11yServiceImpl {
  private settings: AccessibilitySettings;
  private listeners = new Set<(s: AccessibilitySettings) => void>();

  constructor() {
    this.settings = this.load();
  }

  private load(): AccessibilitySettings {
    try {
      const raw = localStorage.getItem(A11Y_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AccessibilitySettings>;
        return {
          shakeStrength:
            typeof parsed.shakeStrength === 'number'
              ? Math.min(1, Math.max(0, parsed.shakeStrength))
              : 0.8,
          reduceFlashes: Boolean(parsed.reduceFlashes),
          reduceMotion: Boolean(parsed.reduceMotion),
        };
      }
    } catch {
      // Ignore storage access failures.
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return {
      shakeStrength: prefersReduced ? 0.25 : 0.8,
      reduceFlashes: Boolean(prefersReduced),
      reduceMotion: Boolean(prefersReduced),
    };
  }

  get(): AccessibilitySettings {
    return { ...this.settings };
  }

  update(partial: Partial<AccessibilitySettings>): AccessibilitySettings {
    this.settings = { ...this.settings, ...partial };
    try {
      localStorage.setItem(A11Y_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore.
    }
    const snap = this.get();
    for (const cb of this.listeners) {
      cb(snap);
    }
    return snap;
  }

  onChange(cb: (s: AccessibilitySettings) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const a11ySettings = new A11yServiceImpl();
