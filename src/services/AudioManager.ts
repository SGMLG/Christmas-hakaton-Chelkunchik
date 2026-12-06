const MUTE_KEY = 'nutcracker_krg_muted_v1';
const BGM_MUTE_KEY = 'nutcracker_krg_bgm_muted_v1';
const SFX_MUTE_KEY = 'nutcracker_krg_sfx_muted_v1';
const BGM_URL = './audio/bgm.mp3';
const BGM_VOLUME = 0.35;

class AudioManagerImpl {
  private ctx: AudioContext | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmMuted: boolean;
  private sfxMuted: boolean;
  private lastRollSoundMs = 0;
  private unlocked = false;
  private visibilityHooked = false;
  private bgmActive = false;

  constructor() {
    const legacyMuted = this.loadFlag(MUTE_KEY, false);
    this.bgmMuted = this.loadFlag(BGM_MUTE_KEY, legacyMuted);
    this.sfxMuted = this.loadFlag(SFX_MUTE_KEY, legacyMuted);
    this.setupAutoUnlock();
  }

  private loadFlag(key: string, fallback: boolean): boolean {
    try {
      const val = localStorage.getItem(key);
      if (val === '1') return true;
      if (val === '0') return false;
      return fallback;
    } catch {
      return fallback;
    }
  }

  private saveFlags(): void {
    try {
      localStorage.setItem(BGM_MUTE_KEY, this.bgmMuted ? '1' : '0');
      localStorage.setItem(SFX_MUTE_KEY, this.sfxMuted ? '1' : '0');
      localStorage.setItem(MUTE_KEY, this.isMuted ? '1' : '0');
    } catch {
      // Ignore.
    }
  }

  private setupAutoUnlock(): void {
    if (typeof window === 'undefined') return;
    const unlock = (ev: Event) => {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;

      // Defer BGM start on mute-toggle clicks until the button's click handler flips bgmMuted.
      if (
        (ev.type === 'pointerdown' || ev.type === 'pointerup') &&
        typeof Element !== 'undefined' &&
        ev.target instanceof Element &&
        ev.target.closest('[data-testid="menu-sound-btn"], [data-testid="hud-sound-btn"], [data-testid="toggle-music"]')
      ) {
        return;
      }

      if (this.bgmActive && !this.bgmMuted) {
        this.playBgm();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('pointerup', unlock, { passive: true });
    window.addEventListener('click', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    if (!this.visibilityHooked && typeof document !== 'undefined') {
      this.visibilityHooked = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (this.ctx && this.ctx.state === 'running') {
            void this.ctx.suspend().catch(() => {});
          }
          this.pauseBgm();
        } else {
          if (this.ctx && !this.sfxMuted && this.ctx.state === 'suspended') {
            void this.ctx.resume().catch(() => {});
          }
          if (this.bgmActive && !this.bgmMuted && this.unlocked) {
            this.playBgm();
          }
        }
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  private ensureBgmAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.bgmAudio) {
      const el = new Audio(BGM_URL);
      el.loop = true;
      el.preload = 'auto';
      el.volume = BGM_VOLUME;
      this.bgmAudio = el;
    }
    return this.bgmAudio;
  }

  get isMuted(): boolean {
    return this.bgmMuted && this.sfxMuted;
  }

  get isBgmMuted(): boolean {
    return this.bgmMuted;
  }

  get isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  private playBgm(): void {
    if (!this.bgmActive || this.bgmMuted || (typeof document !== 'undefined' && document.hidden)) {
      return;
    }
    const el = this.ensureBgmAudio();
    if (!el || !el.paused) return;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Autoplay blocked until the next user gesture.
      });
    }
  }

  private pauseBgm(): void {
    if (this.bgmAudio && !this.bgmAudio.paused) {
      this.bgmAudio.pause();
    }
  }

  private syncBgmLoop(): void {
    if (this.bgmMuted) {
      this.pauseBgm();
    } else if (this.bgmActive) {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.playBgm();
    }
  }

  toggleMute(): boolean {
    const next = !this.isMuted;
    this.unlocked = true;
    this.bgmMuted = next;
    this.sfxMuted = next;
    this.saveFlags();
    this.syncBgmLoop();
    return next;
  }

  toggleBgmMute(): boolean {
    this.unlocked = true;
    this.bgmMuted = !this.bgmMuted;
    this.saveFlags();
    this.syncBgmLoop();
    return this.bgmMuted;
  }

  toggleSfxMute(): boolean {
    this.unlocked = true;
    this.sfxMuted = !this.sfxMuted;
    this.saveFlags();
    return this.sfxMuted;
  }

  startBgm(): void {
    this.bgmActive = true;
    this.ensureBgmAudio();
    if (this.bgmMuted) return;
    if (this.unlocked) {
      this.playBgm();
    }
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType,
    volume: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || this.sfxMuted) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private noiseBurst(dur: number, filterFreq: number, volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx || this.sfxMuted) return;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playClick(): void {
    this.tone(720, 480, 0.06, 'triangle', 0.08);
  }

  playRollTick(sizeRatio: number): void {
    const now = performance.now();
    if (now - this.lastRollSoundMs < 95) return;
    this.lastRollSoundMs = now;
    const freq = 950 - Math.min(1, sizeRatio) * 420;
    this.noiseBurst(0.055, freq, 0.06);
  }

  playThrow(): void {
    this.tone(280, 520, 0.14, 'sine', 0.08);
  }

  playSnowHit(): void {
    this.noiseBurst(0.09, 450, 0.11);
    this.tone(160, 75, 0.1, 'triangle', 0.09);
  }

  playNutCrack(): void {
    this.tone(360, 120, 0.07, 'square', 0.055);
  }

  playBuild(): void {
    this.tone(320, 640, 0.14, 'triangle', 0.09);
    window.setTimeout(() => this.tone(640, 880, 0.12, 'sine', 0.07), 70);
  }

  playFreeze(): void {
    this.tone(1100, 1680, 0.18, 'sine', 0.065);
  }

  playMelt(): void {
    this.noiseBurst(0.14, 1800, 0.04);
  }

  playBuff(): void {
    this.tone(440, 880, 0.16, 'triangle', 0.085);
  }

  playEasterEgg(): void {
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((f, idx) => {
      window.setTimeout(() => this.tone(f, f * 1.02, 0.22, 'triangle', 0.09), idx * 75);
    });
  }

  playWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      window.setTimeout(() => this.tone(f, f, 0.3, 'triangle', 0.1), idx * 110);
    });
  }

  playLose(): void {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((f, idx) => {
      window.setTimeout(() => this.tone(f, f * 0.96, 0.28, 'sawtooth', 0.055), idx * 140);
    });
  }
}

export const audio = new AudioManagerImpl();
