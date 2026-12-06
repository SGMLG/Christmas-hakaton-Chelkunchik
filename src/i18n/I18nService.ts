import { en } from './en';
import { kk } from './kk';
import { ru } from './ru';
import type { Locale, TranslationDict } from './types';

const STORAGE_KEY = 'nutcracker_krg_locale_v1';

const DICTS: Record<Locale, TranslationDict> = { kk, ru, en };

type Listener = (locale: Locale) => void;

class I18nServiceImpl {
  private current: Locale;
  private listeners = new Set<Listener>();

  constructor() {
    this.current = this.detectInitialLocale();
  }

  private detectInitialLocale(): Locale {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Locale | null;
      if (saved && saved in DICTS) {
        return saved;
      }
    } catch {
      // Ignore storage access failures in restricted browsing contexts.
    }
    const nav = (typeof navigator !== 'undefined' ? navigator.language : 'ru').toLowerCase();
    if (nav.startsWith('kk') || nav.startsWith('kz')) return 'kk';
    if (nav.startsWith('en')) return 'en';
    return 'ru';
  }

  get locale(): Locale {
    return this.current;
  }

  setLocale(next: Locale): void {
    if (this.current === next) return;
    this.current = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
    for (const cb of this.listeners) {
      cb(next);
    }
  }

  t<K extends keyof TranslationDict>(key: K): string {
    return DICTS[this.current][key];
  }

  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const i18n = new I18nServiceImpl();
