import './uiShell.css';
import { BUFF_COSTS, SNOW_BALANCE, TOWER_SPECS, type BuffKind, type TowerKind } from '../config/balanceConfig.ts';
import { LEVELS } from '../config/levelConfigs.ts';
import { i18n } from '../i18n/I18nService.ts';
import type { Locale } from '../i18n/types.ts';
import type { AssetVault } from '../render/AssetVault.ts';
import { SouvenirViewer3D } from '../render/SouvenirViewer3D.ts';
import { a11ySettings } from '../services/A11yService.ts';
import { audio } from '../services/AudioManager.ts';
import { scoreboard, type ScoreBreakdown } from '../services/ScoreboardService.ts';
import type { HudSnapshot, SimCommand } from '../sim/types.ts';
import { ICONS } from './icons.ts';

export interface DomShellCallbacks {
  getVault: () => AssetVault;
  onStartAct: (act: 1 | 2 | 3 | 4) => void;
  onRestartAct: () => void;
  onGoMenu: () => void;
  onCommand: (cmd: SimCommand) => void;
  onModalStateChange: (open: boolean) => void;
}

function wireLightDismissFallback(dialog: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e)) dialog.close();
  });
}

export class DomShell {
  private readonly root: HTMLElement;
  private readonly callbacks: DomShellCallbacks;

  private screen: 'menu' | 'playing' | 'result' | 'error' = 'menu';
  private selectedAct: 1 | 2 | 3 | 4 = 1;
  private settingsOpen = false;
  private souvenirOpen = false;
  private souvenirHistoryView = false;
  private souvenirViewer: SouvenirViewer3D | null = null;
  private activeDialog: HTMLDialogElement | null = null;
  private menuVideoEl: HTMLVideoElement | null = null;
  private menuMediaCleanup: (() => void) | null = null;
  private lastHud: HudSnapshot | null = null;
  private lastResult: ScoreBreakdown | null = null;
  private resultScoreSaved = false;

  // Live HUD element refs for zero-reflow updates
  private topBarEl: HTMLElement | null = null;
  private bottomDockEl: HTMLElement | null = null;
  private hudMiddleEl: HTMLElement | null = null;
  private waveBannerEl: HTMLElement | null = null;
  private hintBannerEl: HTMLElement | null = null;
  private dragCalloutEl: HTMLElement | null = null;
  private tutPointerEl: HTMLElement | null = null;
  private waveTimer: number | null = null;
  private hintTimer: number | null = null;
  private popPool: Array<{ el: HTMLElement; active: boolean; timer: number }> = [];

  constructor(root: HTMLElement, callbacks: DomShellCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.initPopPool();
  }

  private initPopPool(): void {
    for (let i = 0; i < 10; i++) {
      const el = document.createElement('div');
      el.className = 'number-pop';
      el.style.display = 'none';
      this.popPool.push({ el, active: false, timer: 0 });
    }
  }

  private disposeMenuMedia(): void {
    this.menuMediaCleanup?.();
    this.menuMediaCleanup = null;
    if (this.menuVideoEl) {
      this.menuVideoEl.pause();
      this.menuVideoEl.removeAttribute('src');
      this.menuVideoEl.load();
      this.menuVideoEl = null;
    }
  }

  dispose(): void {
    this.disposeActiveDialog();
    this.disposeMenuMedia();
  }

  private disposeActiveDialog(): void {
    if (this.souvenirViewer) {
      this.souvenirViewer.dispose();
      this.souvenirViewer = null;
    }
    if (this.activeDialog?.open) {
      this.activeDialog.close();
    }
    this.activeDialog = null;
  }

  getHudInsets(): { topPx: number; bottomPx: number } {
    if (this.screen !== 'playing') return { topPx: 0, bottomPx: 0 };
    return {
      topPx: this.topBarEl?.offsetHeight ?? 54,
      bottomPx: this.bottomDockEl?.offsetHeight ?? 86,
    };
  }

  isNativeDialogOpen(): boolean {
    return Boolean(this.activeDialog?.open);
  }

  isModalOpen(): boolean {
    return (
      this.screen === 'menu' ||
      this.screen === 'result' ||
      this.screen === 'error' ||
      this.settingsOpen ||
      this.souvenirOpen ||
      Boolean(this.activeDialog?.open) ||
      Boolean(this.lastHud?.paused)
    );
  }

  private clearDialogState(dialog: HTMLDialogElement, slot: Element, fromGameplay: boolean): void {
    if (this.souvenirViewer) {
      this.souvenirViewer.dispose();
      this.souvenirViewer = null;
    }
    if (this.activeDialog === dialog) {
      this.activeDialog = null;
    }
    slot.innerHTML = '';
    if (fromGameplay) {
      this.settingsOpen = false;
      this.souvenirOpen = false;
      this.souvenirHistoryView = false;
      if (this.lastHud) this.lastHud.paused = false;
      this.callbacks.onCommand({ type: 'toggle_pause', paused: false });
      this.callbacks.onModalStateChange(false);
    }
  }

  tryCloseSettings(): boolean {
    if (!this.settingsOpen && !this.souvenirOpen) return false;
    this.settingsOpen = false;
    this.souvenirOpen = false;
    this.souvenirHistoryView = false;
    this.disposeActiveDialog();
    if (this.lastHud) this.lastHud.paused = false;
    this.callbacks.onCommand({ type: 'toggle_pause', paused: false });
    this.callbacks.onModalStateChange(false);
    const slot = this.root.querySelector('#modal-slot');
    if (slot) slot.innerHTML = '';
    return true;
  }

  showWebglError(detail: string): void {
    this.disposeActiveDialog();
    this.disposeMenuMedia();
    this.screen = 'error';
    this.callbacks.onModalStateChange(true);
    this.root.innerHTML = `
      <div class="modal-overlay ui-interactive" data-testid="webgl-error">
        <div class="modal-card">
          <h2 class="modal-title">${i18n.t('webglErrorTitle')}</h2>
          <p style="text-align:center;line-height:1.5">${i18n.t('webglErrorDesc')}</p>
          <p style="text-align:center;font-size:12px;opacity:0.7">${detail}</p>
        </div>
      </div>
    `;
  }

  showMenu(): void {
    this.disposeActiveDialog();
    this.screen = 'menu';
    this.settingsOpen = false;
    this.souvenirOpen = false;
    this.lastHud = null;
    this.callbacks.onModalStateChange(true);
    this.renderMenu();
  }

  private formatMenuTitle(rawTitle: string): string {
    const colonIdx = rawTitle.indexOf(':');
    if (colonIdx !== -1 && colonIdx < rawTitle.length - 1) {
      const lead = this.escapeHtml(rawTitle.slice(0, colonIdx + 1).trim());
      const rest = this.escapeHtml(rawTitle.slice(colonIdx + 1).trim());
      return `${lead}<br>${rest}`;
    }
    return this.escapeHtml(rawTitle);
  }

  private ensureMenuBackdrop(): HTMLElement {
    const existingUiLayer = this.root.querySelector('#menu-ui-layer') as HTMLElement | null;
    if (existingUiLayer && this.menuVideoEl && this.root.contains(this.menuVideoEl)) {
      return existingUiLayer;
    }

    this.disposeMenuMedia();
    this.root.innerHTML = `
      <div class="menu-backdrop" data-testid="menu-screen">
        <video
          class="menu-bg-video"
          id="menu-bg-video"
          src="./video/menu-bg.mp4"
          poster="./video/menu-bg-poster.jpg"
          autoplay
          muted
          loop
          playsinline
          preload="auto"
          aria-hidden="true"
          tabindex="-1"
        ></video>
        <div class="menu-scrim" aria-hidden="true"></div>
        <div class="menu-ui-layer ui-interactive" id="menu-ui-layer"></div>
      </div>
      <div id="menu-modal-slot"></div>
    `;

    const video = this.root.querySelector('#menu-bg-video') as HTMLVideoElement | null;
    if (video) {
      this.menuVideoEl = video;
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;

      const syncPlayback = () => {
        if (!this.menuVideoEl || this.screen !== 'menu') return;
        const shouldPlay = !a11ySettings.get().reduceMotion && !document.hidden;
        if (shouldPlay) {
          const playPromise = this.menuVideoEl.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        } else {
          this.menuVideoEl.pause();
        }
      };

      syncPlayback();
      const unsubA11y = a11ySettings.onChange(() => syncPlayback());
      const onVisibility = () => syncPlayback();
      document.addEventListener('visibilitychange', onVisibility);
      this.menuMediaCleanup = () => {
        unsubA11y();
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }

    return this.root.querySelector('#menu-ui-layer') as HTMLElement;
  }

  private renderMenu(): void {
    this.disposeActiveDialog();
    const uiLayer = this.ensureMenuBackdrop();

    const locBtns = (['kk', 'ru', 'en'] as Locale[])
      .map((loc) => {
        const label = loc === 'kk' ? 'ҚАЗ' : loc === 'ru' ? 'РУС' : 'ENG';
        const isActive = i18n.locale === loc;
        return `<button type="button" class="lang-btn ${isActive ? 'btn-active' : ''}" data-testid="locale-${loc}" data-locale="${loc}" aria-pressed="${isActive}">${label}</button>`;
      })
      .join('');

    const soundLabel = audio.isMuted ? i18n.t('soundOff') : i18n.t('soundOn');

    uiLayer.innerHTML = `
      <header class="menu-header">
        <div class="menu-brand">
          <h1 class="menu-title">${this.formatMenuTitle(i18n.t('gameTitle'))}</h1>
          <p class="menu-subtitle">${this.escapeHtml(i18n.t('gameSubtitle'))}</p>
        </div>

        <div class="menu-topbar">
          <div class="lang-pill" role="group" aria-label="Language">
            ${locBtns}
          </div>
          <button
            type="button"
            class="sound-circle-btn"
            data-testid="menu-sound-btn"
            id="menu-sound-btn"
            aria-label="${this.escapeHtml(soundLabel)}"
          >
            ${audio.isMuted ? ICONS.soundOff : ICONS.soundOn}
          </button>
        </div>
      </header>

      <nav class="menu-rail" aria-label="${this.escapeHtml(i18n.t('campaignButton'))}">
        <button type="button" class="btn btn-campaign play-cta" data-testid="play-btn" id="play-btn">
          ${ICONS.shieldPlay}
          <span>${this.escapeHtml(i18n.t('campaignButton'))}</span>
        </button>

        <button type="button" class="menu-ghost-btn" id="menu-howto-btn">
          ${ICONS.book}
          <span>${this.escapeHtml(i18n.t('howToPlayButton'))}</span>
        </button>
        <button type="button" class="menu-ghost-btn" data-testid="leaderboard-btn" id="leaderboard-btn">
          ${ICONS.trophy}
          <span>${this.escapeHtml(i18n.t('leaderboardButton'))}</span>
        </button>
        <button type="button" class="menu-ghost-btn" id="menu-settings-btn">
          ${ICONS.gearFilled}
          <span>${this.escapeHtml(i18n.t('settingsTitle'))}</span>
        </button>
      </nav>

      <footer class="menu-footer">${this.escapeHtml(i18n.t('creditsNote'))}</footer>
    `;

    uiLayer.querySelectorAll<HTMLButtonElement>('[data-locale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playClick();
        i18n.setLocale(btn.dataset.locale as Locale);
        this.renderMenu();
      });
    });

    uiLayer.querySelector('#menu-sound-btn')?.addEventListener('click', () => {
      audio.toggleMute();
      audio.playClick();
      this.renderMenu();
    });

    uiLayer.querySelector('#play-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.openCampaignModal('#menu-modal-slot');
    });

    uiLayer.querySelector('#menu-howto-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.openHowToModal('#menu-modal-slot');
    });

    uiLayer.querySelector('#leaderboard-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.openLeaderboardModal('#menu-modal-slot');
    });

    uiLayer.querySelector('#menu-settings-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.openSettingsDialog('#menu-modal-slot', false);
    });
  }

  private openCampaignModal(slotSelector: string): void {
    const slot = this.root.querySelector(slotSelector);
    if (!slot) return;
    this.disposeActiveDialog();

    const actEntries: Array<{
      act: 1 | 2 | 3 | 4;
      key: 'act1Name' | 'act2Name' | 'act3Name' | 'survivalName';
      waves: string;
    }> = [
      { act: 1, key: 'act1Name', waves: `${LEVELS[0].waves.length}` },
      { act: 2, key: 'act2Name', waves: `${LEVELS[1].waves.length}` },
      { act: 3, key: 'act3Name', waves: `${LEVELS[2].waves.length}` },
      { act: 4, key: 'survivalName', waves: '∞' },
    ];
    const actRows = actEntries
      .map(({ act, key, waves }, idx) => {
        const isPrimary = this.selectedAct === act || (idx === 0 && !this.selectedAct);
        const cls = isPrimary ? 'btn btn-primary campaign-act-btn' : 'btn campaign-act-btn';
        const autoFocusAttr = idx === 0 ? 'autofocus' : '';
        return `
          <button type="button" class="${cls}" data-testid="act-${act}" data-act="${act}" ${autoFocusAttr}>
            <span class="campaign-act-title">${this.escapeHtml(i18n.t(key))}</span>
            <span class="campaign-act-meta">${this.escapeHtml(i18n.t('hudWave'))}: ${waves}</span>
          </button>
        `;
      })
      .join('');

    slot.innerHTML = `
      <dialog class="game-dialog campaign-dialog ui-interactive" data-testid="campaign-modal" closedby="any" aria-labelledby="campaign-title">
        <h1 class="modal-title" id="campaign-title">${this.escapeHtml(i18n.t('campaignButton'))}</h1>
        <p class="campaign-lead">${this.escapeHtml(i18n.t('selectActLabel'))}</p>
        <div class="campaign-act-list">${actRows}</div>
        <div class="menu-actions" style="margin-top:6px">
          <button type="button" class="btn" id="close-campaign-btn">${this.escapeHtml(i18n.t('closeButton'))}</button>
        </div>
      </dialog>
    `;

    const dialog = slot.querySelector('dialog') as HTMLDialogElement;
    wireLightDismissFallback(dialog);
    this.activeDialog = dialog;
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      dialog.returnValue = '';
      if (this.activeDialog === dialog) this.activeDialog = null;
      slot.innerHTML = '';
    };
    dialog.addEventListener('close', finalize);

    slot.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = Number(btn.dataset.act) as 1 | 2 | 3 | 4;
        this.selectedAct = act;
        audio.playClick();
        audio.startBgm();
        if (dialog.open) dialog.close();
        finalize();
        this.callbacks.onStartAct(act);
      });
    });

    slot.querySelector('#close-campaign-btn')?.addEventListener('click', () => {
      audio.playClick();
      if (dialog.open) dialog.close();
      finalize();
    });

    dialog.showModal();
  }

  private openHowToModal(slotSelector: string): void {
    const slot = this.root.querySelector(slotSelector);
    if (!slot) return;
    this.disposeActiveDialog();

    const lines = i18n.t('howToPlayDetails').split('\n').map((l) => `<p style="margin:6px 0;line-height:1.45">${this.escapeHtml(l)}</p>`).join('');
    slot.innerHTML = `
      <dialog class="game-dialog ui-interactive" id="howto-modal" closedby="any" aria-labelledby="howto-title">
        <h1 class="modal-title" id="howto-title">${i18n.t('howToPlayTitle')}</h1>
        <div class="sub-panel">${lines}</div>
        <div class="menu-actions" style="margin-top:8px">
          <button type="button" class="btn btn-primary" id="close-howto-btn" autofocus>${i18n.t('closeButton')}</button>
          <button type="button" class="btn" id="menu-souvenir-btn" style="border-color:var(--gold)">
            ${ICONS.mountain} ${this.escapeHtml(i18n.t('souvenirButton'))}
          </button>
        </div>
      </dialog>
    `;
    const dialog = slot.querySelector('#howto-modal') as HTMLDialogElement;
    wireLightDismissFallback(dialog);
    this.activeDialog = dialog;
    let switchingModal = false;
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      dialog.returnValue = '';
      if (this.activeDialog === dialog) this.activeDialog = null;
      if (!switchingModal) {
        slot.innerHTML = '';
      }
    };
    dialog.addEventListener('close', finalize);
    slot.querySelector('#close-howto-btn')?.addEventListener('click', () => {
      audio.playClick();
      if (dialog.open) dialog.close();
      finalize();
    });
    slot.querySelector('#menu-souvenir-btn')?.addEventListener('click', () => {
      audio.playClick();
      switchingModal = true;
      if (dialog.open) dialog.close();
      finalize();
      this.openSouvenirModal(false, slotSelector);
    });
    dialog.showModal();
  }

  private openLeaderboardModal(slotSelector: string): void {
    const slot = this.root.querySelector(slotSelector);
    if (!slot) return;
    this.disposeActiveDialog();

    const lbRows = scoreboard
      .getEntries()
      .slice(0, 8)
      .map(
        (e, idx) =>
          `<div class="lb-row"><span>${idx + 1}. ${this.escapeHtml(e.name)} [${e.act === 4 ? 'SURV' : `A${e.act}`} · ${e.rank}]</span><strong style="color:#9ee8ff">${e.score}</strong></div>`
      )
      .join('');

    slot.innerHTML = `
      <dialog class="game-dialog ui-interactive" data-testid="leaderboard-modal" closedby="any" aria-labelledby="lb-title">
        <h1 class="modal-title" id="lb-title">${i18n.t('leaderboardTitle')}</h1>
        <div class="sub-panel">${lbRows || i18n.t('leaderboardEmpty')}</div>
        <div style="text-align:center;margin-top:8px">
          <button type="button" class="btn btn-primary" data-testid="close-lb-btn" id="close-lb-btn" autofocus>${i18n.t('closeButton')}</button>
        </div>
      </dialog>
    `;
    const dialog = slot.querySelector('dialog') as HTMLDialogElement;
    wireLightDismissFallback(dialog);
    this.activeDialog = dialog;
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      dialog.returnValue = '';
      if (this.activeDialog === dialog) this.activeDialog = null;
      slot.innerHTML = '';
    };
    dialog.addEventListener('close', finalize);
    slot.querySelector('#close-lb-btn')?.addEventListener('click', () => {
      audio.playClick();
      if (dialog.open) dialog.close();
      finalize();
    });
    dialog.showModal();
  }

  openSouvenirModal(fromGameplay: boolean, slotSelector = '#modal-slot'): void {
    const slot = this.root.querySelector(slotSelector);
    if (!slot) return;
    this.disposeActiveDialog();

    if (fromGameplay) {
      this.souvenirOpen = true;
      if (this.lastHud) this.lastHud.paused = true;
      this.callbacks.onCommand({ type: 'toggle_pause', paused: true });
      this.callbacks.onModalStateChange(true);
    }

    this.souvenirHistoryView = false;
    this.renderSouvenirDialog(slot, fromGameplay);
  }

  private renderSouvenirDialog(slot: Element, fromGameplay: boolean): void {
    this.disposeActiveDialog();
    const isHist = this.souvenirHistoryView;

    slot.innerHTML = `
      <dialog class="game-dialog souvenir-dialog ${isHist ? 'is-history' : ''} ui-interactive" data-testid="souvenir-modal" closedby="any" aria-labelledby="souvenir-title">
        <h1 class="modal-title" id="souvenir-title">${i18n.t('souvenirTitle')}</h1>
        ${
          isHist
            ? `<div class="souvenir-history-body">${this.escapeHtml(i18n.t('souvenirHistoryText'))}</div>`
            : `<div class="souvenir-stage">
                 <canvas id="souvenir-canvas"></canvas>
                 <div class="souvenir-drag-pill">${i18n.t('souvenirDragHint')}</div>
               </div>
               <p style="margin:2px 0;text-align:center;font-size:13.5px;line-height:1.45;color:#e6f3ee">${i18n.t('souvenirLead')}</p>`
        }
        <div class="menu-actions" style="margin-top:4px">
          <button type="button" class="btn btn-primary" data-testid="close-souvenir-btn" id="close-souvenir-btn" autofocus>${i18n.t('closeButton')}</button>
          <button type="button" class="btn" id="souvenir-toggle-history-btn">
            ${isHist ? i18n.t('souvenirBackBtn') : i18n.t('souvenirMoreBtn')}
          </button>
        </div>
      </dialog>
    `;

    const dialog = slot.querySelector('dialog') as HTMLDialogElement;
    wireLightDismissFallback(dialog);
    this.activeDialog = dialog;

    if (!isHist) {
      const canvas = slot.querySelector('#souvenir-canvas') as HTMLCanvasElement | null;
      if (canvas) {
        this.souvenirViewer = new SouvenirViewer3D(canvas, this.callbacks.getVault());
      }
    }

    let switchingMode = false;
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      dialog.returnValue = '';
      if (switchingMode) {
        if (this.souvenirViewer) {
          this.souvenirViewer.dispose();
          this.souvenirViewer = null;
        }
        if (this.activeDialog === dialog) this.activeDialog = null;
        return;
      }
      this.clearDialogState(dialog, slot, fromGameplay);
    };

    dialog.addEventListener('close', finalize);

    slot.querySelector('#close-souvenir-btn')?.addEventListener('click', () => {
      audio.playClick();
      if (dialog.open) dialog.close();
      finalize();
    });

    slot.querySelector('#souvenir-toggle-history-btn')?.addEventListener('click', () => {
      audio.playClick();
      switchingMode = true;
      if (dialog.open) dialog.close();
      finalize();
      this.souvenirHistoryView = !this.souvenirHistoryView;
      this.renderSouvenirDialog(slot, fromGameplay);
    });

    dialog.showModal();
  }

  showPlaying(initialHud: HudSnapshot): void {
    this.disposeActiveDialog();
    this.disposeMenuMedia();
    this.screen = 'playing';
    this.settingsOpen = false;
    this.souvenirOpen = false;
    this.lastHud = null;
    this.callbacks.onModalStateChange(false);
    this.renderPlayingShell();
    this.syncHud(initialHud);
  }

  private renderPlayingShell(): void {
    const towerMeta: Array<{ kind: TowerKind; nameKey: 'towerNutcracker' | 'towerCannon' | 'towerBarricade' | 'towerStove'; descKey: 'towerNutcrackerDesc' | 'towerCannonDesc' | 'towerBarricadeDesc' | 'towerStoveDesc'; key: string }> = [
      { kind: 'nutcracker', nameKey: 'towerNutcracker', descKey: 'towerNutcrackerDesc', key: '1' },
      { kind: 'snow_cannon', nameKey: 'towerCannon', descKey: 'towerCannonDesc', key: '2' },
      { kind: 'barricade', nameKey: 'towerBarricade', descKey: 'towerBarricadeDesc', key: '3' },
      { kind: 'coal_stove', nameKey: 'towerStove', descKey: 'towerStoveDesc', key: '4' },
    ];

    const buffMeta: Array<{ kind: BuffKind; nameKey: 'buffKurt' | 'buffBaursak' | 'buffTea' | 'buffCoal'; descKey: 'buffKurtDesc' | 'buffBaursakDesc' | 'buffTeaDesc' | 'buffCoalDesc'; key: string }> = [
      { kind: 'kurt', nameKey: 'buffKurt', descKey: 'buffKurtDesc', key: 'Q' },
      { kind: 'baursak', nameKey: 'buffBaursak', descKey: 'buffBaursakDesc', key: 'W' },
      { kind: 'tea', nameKey: 'buffTea', descKey: 'buffTeaDesc', key: 'E' },
      { kind: 'coal', nameKey: 'buffCoal', descKey: 'buffCoalDesc', key: 'R' },
    ];

    this.root.innerHTML = `
      <header class="hud-top ui-interactive" id="hud-top">
        <div class="hud-stats">
          <span class="stat-chip stat-act" id="hud-act"></span>
          <span class="stat-chip" id="hud-wave"></span>
          <span class="stat-chip stat-snow" id="hud-snow">${ICONS.snow} <span id="hud-snow-val"></span></span>
          <span class="stat-chip stat-tree" id="hud-tree">${ICONS.tree} <span id="hud-tree-val"></span></span>
          <span class="stat-chip stat-score" id="hud-score">${ICONS.star} <span id="hud-score-val"></span></span>
        </div>
        <div class="hud-controls">
          <button type="button" class="btn btn-gold" id="hud-souvenir" style="display:none" title="Terricon Valley 3D">${ICONS.mountain} 3D</button>
          <button type="button" class="btn btn-gold" data-testid="next-wave-btn" id="hud-next-wave" style="display:none">${i18n.t('hudNextWave')}</button>
          <button type="button" class="btn" data-testid="speed-btn" id="hud-speed">1x</button>
          <button type="button" class="btn" data-testid="hud-locale-btn" id="hud-locale">${ICONS.globe} ${i18n.locale.toUpperCase()}</button>
          <button type="button" class="btn" data-testid="hud-sound-btn" id="hud-sound">${audio.isMuted ? ICONS.soundOff : ICONS.soundOn}</button>
          <button type="button" class="btn" data-testid="settings-btn" id="hud-settings" aria-label="${i18n.t('settingsTitle')}">${ICONS.gear}</button>
          <button type="button" class="btn" data-testid="pause-btn" id="hud-pause" aria-label="${i18n.t('hudPause')}">${ICONS.pause}</button>
          <button type="button" class="btn" data-testid="hud-menu-btn" id="hud-menu">${ICONS.home}</button>
        </div>
      </header>

      <div class="hud-middle" id="hud-middle">
        <div class="tutorial-banner" id="tutorial-banner" style="display:none">
          <span id="tutorial-text"></span>
          <button type="button" class="btn btn-gold ui-interactive" style="min-block-size:36px;padding:4px 12px" data-testid="tutorial-dismiss" id="tutorial-dismiss">${i18n.t('tutGotIt')}</button>
        </div>
        <div class="wave-banner" id="wave-banner" style="display:none"></div>
        <div class="hint-banner" id="hint-banner" style="display:none"></div>
      </div>

      <footer class="hud-bottom ui-interactive" id="hud-bottom">
        <div class="dock-group">
          <button type="button" class="dock-card" data-testid="bowl-mode-btn" id="bowl-mode-btn">
            <div class="dock-card-head">${ICONS.bowl} <span><span class="kbd-badge">[Space] </span>${i18n.t('bowlModeName')}</span></div>
            <div class="dock-card-meta"><span class="desc-text" id="bowl-mode-meta">${i18n.t('bowlModeDesc')}</span></div>
          </button>
          ${towerMeta
            .map(
              (t) => `
            <button type="button" class="dock-card" data-testid="tower-${t.kind}" data-tower="${t.kind}">
              <div class="dock-card-head">${ICONS[t.kind]} <span><span class="kbd-badge">[${t.key}] </span>${i18n.t(t.nameKey)}</span></div>
              <div class="dock-card-meta">
                <span class="cost-badge" id="cost-${t.kind}">${TOWER_SPECS[t.kind].cost}</span>
                <span class="desc-text">${i18n.t(t.descKey)}</span>
              </div>
            </button>
          `
            )
            .join('')}
        </div>
        <div class="dock-group" style="flex:0.85 1 auto">
          ${buffMeta
            .map(
              (b) => `
            <button type="button" class="dock-card buff-card" data-testid="buff-${b.kind}" data-buff="${b.kind}">
              <div class="dock-card-head" style="justify-content:center;color:var(--gold)"><span class="kbd-badge">[${b.key}] </span>${i18n.t(b.nameKey)} <span class="buff-charge-badge" id="buff-charge-${b.kind}" style="display:none"></span></div>
              <div class="dock-card-meta" style="justify-content:center"><span id="buff-meta-${b.kind}">${BUFF_COSTS[b.kind]} · ${i18n.t(b.descKey)}</span></div>
            </button>
          `
            )
            .join('')}
          <button type="button" class="dock-card" data-testid="salvage-btn" id="salvage-btn" style="display:none;border-color:var(--crimson)">
            <div class="dock-card-head" style="color:#ff9e9e">${i18n.t('salvageButton')}</div>
            <div class="dock-card-meta"><span id="salvage-gain"></span></div>
          </button>
        </div>
      </footer>

      <div id="modal-slot"></div>
      <div class="drag-callout" id="drag-callout" style="display:none"></div>
      <div class="tut-pointer" id="tut-pointer" style="display:none"></div>
    `;

    this.topBarEl = this.root.querySelector('#hud-top');
    this.bottomDockEl = this.root.querySelector('#hud-bottom');
    this.hudMiddleEl = this.root.querySelector('#hud-middle');
    this.waveBannerEl = this.root.querySelector('#wave-banner');
    this.hintBannerEl = this.root.querySelector('#hint-banner');
    this.dragCalloutEl = this.root.querySelector('#drag-callout');
    this.tutPointerEl = this.root.querySelector('#tut-pointer');

    for (const p of this.popPool) {
      this.hudMiddleEl?.appendChild(p.el);
    }

    const bindBlurClick = (selector: string, handler: (el: HTMLElement) => void) => {
      this.root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        el.addEventListener('click', () => {
          el.blur();
          handler(el);
        });
      });
    };

    bindBlurClick('#hud-souvenir', () => {
      audio.playClick();
      this.openSouvenirModal(true);
    });
    bindBlurClick('#hud-next-wave', () => this.callbacks.onCommand({ type: 'next_wave' }));
    bindBlurClick('#hud-speed', () => this.callbacks.onCommand({ type: 'toggle_speed' }));
    bindBlurClick('#hud-sound', () => {
      audio.toggleMute();
      audio.playClick();
      const btn = this.root.querySelector('#hud-sound');
      if (btn) btn.innerHTML = audio.isMuted ? ICONS.soundOff : ICONS.soundOn;
    });
    bindBlurClick('#hud-locale', () => {
      audio.playClick();
      const order: Locale[] = ['kk', 'ru', 'en'];
      i18n.setLocale(order[(order.indexOf(i18n.locale) + 1) % order.length]);
      if (this.lastHud) {
        const snap = this.lastHud;
        this.renderPlayingShell();
        this.lastHud = null;
        this.syncHud(snap);
      }
    });
    bindBlurClick('#hud-settings', () => {
      audio.playClick();
      this.openSettings();
    });
    bindBlurClick('#hud-pause', () => {
      audio.playClick();
      this.callbacks.onCommand({ type: 'toggle_pause' });
    });
    bindBlurClick('#hud-menu', () => {
      audio.playClick();
      this.callbacks.onGoMenu();
    });
    bindBlurClick('#tutorial-dismiss', () => {
      audio.playClick();
      this.callbacks.onCommand({ type: 'dismiss_tutorial' });
    });
    bindBlurClick('#bowl-mode-btn', () => {
      const next = !(this.lastHud?.bowlMode ?? false);
      this.callbacks.onCommand({ type: 'set_bowl_mode', enabled: next });
    });
    bindBlurClick('[data-tower]', (el) => {
      this.callbacks.onCommand({ type: 'select_tower', kind: el.dataset.tower as TowerKind });
    });
    bindBlurClick('[data-buff]', (el) => {
      this.callbacks.onCommand({ type: 'trigger_buff', kind: el.dataset.buff as BuffKind });
    });
    bindBlurClick('#salvage-btn', () => {
      const sel = this.lastHud?.selectedSlotTower;
      if (sel) this.callbacks.onCommand({ type: 'salvage_tower', col: sel.col, row: sel.row });
    });
  }

  syncHud(next: HudSnapshot, secretUnlocked = false): void {
    if (this.screen !== 'playing') return;
    const prev = this.lastHud;
    const snowFloor = Math.floor(next.snowBank);
    const treeRound = Math.max(0, Math.round(next.treeHp));

    const souvBtn = this.root.querySelector('#hud-souvenir') as HTMLElement | null;
    if (souvBtn) souvBtn.style.display = secretUnlocked ? 'inline-flex' : 'none';

    if (!prev || prev.actTitleKey !== next.actTitleKey) {
      const el = this.root.querySelector('#hud-act');
      if (el) el.textContent = i18n.t(next.actTitleKey);
    }
    if (!prev || prev.wave !== next.wave || prev.totalWaves !== next.totalWaves || prev.isSurvival !== next.isSurvival) {
      const el = this.root.querySelector('#hud-wave');
      if (el) el.textContent = `${i18n.t('hudWave')}: ${next.wave}/${next.isSurvival ? '∞' : next.totalWaves}`;
    }

    const chargesChanged =
      !prev ||
      (['kurt', 'baursak', 'tea', 'coal'] as BuffKind[]).some(
        (k) => (prev.buffCharges[k] ?? 0) !== (next.buffCharges[k] ?? 0)
      );

    if (!prev || Math.floor(prev.snowBank) !== snowFloor || prev.dragDiscount !== next.dragDiscount || chargesChanged) {
      const el = this.root.querySelector('#hud-snow-val');
      const snowChip = this.root.querySelector('#hud-snow');
      const isMax = snowFloor >= SNOW_BALANCE.maxSnowBank;
      if (el) el.textContent = isMax ? `${snowFloor} MAX` : `${snowFloor}`;
      snowChip?.classList.toggle('stat-snow-max', isMax);

      (['nutcracker', 'snow_cannon', 'barricade', 'coal_stove'] as TowerKind[]).forEach((kind) => {
        const base = TOWER_SPECS[kind].cost;
        const towerDisc = Math.min(next.dragDiscount, Math.floor(base * SNOW_BALANCE.rollMaxDiscountRatio));
        const eff = Math.max(0, base - towerDisc);
        const costEl = this.root.querySelector(`#cost-${kind}`);
        const card = this.root.querySelector(`[data-tower="${kind}"]`);
        if (costEl) {
          if (towerDisc > 0 && eff < base) {
            costEl.innerHTML = `<span class="cost-discount">${eff}</span> <s style="opacity:0.5">${base}</s>`;
          } else {
            costEl.textContent = `${base}`;
          }
        }
        card?.classList.toggle('dimmed', snowFloor < eff);
      });

      const buffDescKeys: Record<BuffKind, 'buffKurtDesc' | 'buffBaursakDesc' | 'buffTeaDesc' | 'buffCoalDesc'> = {
        kurt: 'buffKurtDesc',
        baursak: 'buffBaursakDesc',
        tea: 'buffTeaDesc',
        coal: 'buffCoalDesc',
      };
      (['kurt', 'baursak', 'tea', 'coal'] as BuffKind[]).forEach((kind) => {
        const charges = next.buffCharges[kind] ?? 0;
        const card = this.root.querySelector(`[data-buff="${kind}"]`);
        const chargeBadge = this.root.querySelector(`#buff-charge-${kind}`) as HTMLElement | null;
        const metaEl = this.root.querySelector(`#buff-meta-${kind}`);
        card?.classList.toggle('dimmed', charges === 0 && snowFloor < BUFF_COSTS[kind]);
        card?.classList.toggle('has-charge', charges > 0);
        if (chargeBadge) {
          chargeBadge.style.display = charges > 0 ? 'inline-flex' : 'none';
          chargeBadge.textContent = `★${charges}`;
        }
        if (metaEl) {
          metaEl.textContent =
            charges > 0
              ? `0❄ · ${i18n.t(buffDescKeys[kind])}`
              : `${BUFF_COSTS[kind]} · ${i18n.t(buffDescKeys[kind])}`;
        }
      });
    }

    const prevBowlTick = prev ? Math.ceil(prev.bowlCooldownSec * 10) : -1;
    const nextBowlTick = Math.ceil(next.bowlCooldownSec * 10);
    if (!prev || prevBowlTick !== nextBowlTick) {
      const bowlBtn = this.root.querySelector('#bowl-mode-btn');
      const bowlMeta = this.root.querySelector('#bowl-mode-meta');
      const onCd = next.bowlCooldownSec > 0.05;
      bowlBtn?.classList.toggle('dimmed', onCd);
      if (bowlMeta) {
        bowlMeta.textContent = onCd ? `${next.bowlCooldownSec.toFixed(1)}s` : i18n.t('bowlModeDesc');
      }
    }

    if (!prev || Math.round(prev.treeHp) !== treeRound || prev.maxTreeHp !== next.maxTreeHp) {
      const el = this.root.querySelector('#hud-tree-val');
      if (el) el.textContent = `${treeRound}/${next.maxTreeHp}`;
    }
    if (!prev || prev.score !== next.score) {
      const el = this.root.querySelector('#hud-score-val');
      if (el) el.textContent = `${next.score}`;
    }
    if (!prev || prev.speed !== next.speed) {
      const el = this.root.querySelector('#hud-speed');
      if (el) el.textContent = `${next.speed}x`;
    }
    if (!prev || prev.canCallNextWave !== next.canCallNextWave) {
      const el = this.root.querySelector('#hud-next-wave') as HTMLElement | null;
      if (el) el.style.display = next.canCallNextWave ? 'inline-flex' : 'none';
    }

    if (!prev || prev.selectedTower !== next.selectedTower || prev.bowlMode !== next.bowlMode) {
      this.root.querySelector('#bowl-mode-btn')?.classList.toggle('selected', next.bowlMode);
      this.root.querySelectorAll<HTMLElement>('[data-tower]').forEach((el) => {
        el.classList.toggle('selected', !next.bowlMode && el.dataset.tower === next.selectedTower);
      });
    }

    if (!prev || prev.kurtActive !== next.kurtActive || (prev.baursakSec > 0) !== (next.baursakSec > 0)) {
      this.root.querySelector('[data-buff="kurt"]')?.classList.toggle('active-buff', next.kurtActive);
      this.root.querySelector('[data-buff="baursak"]')?.classList.toggle('active-buff', next.baursakSec > 0);
    }

    if (!prev || prev.selectedSlotTower?.col !== next.selectedSlotTower?.col || prev.selectedSlotTower?.row !== next.selectedSlotTower?.row) {
      const sBtn = this.root.querySelector('#salvage-btn') as HTMLElement | null;
      const sGain = this.root.querySelector('#salvage-gain');
      if (sBtn) sBtn.style.display = next.selectedSlotTower ? 'flex' : 'none';
      if (sGain && next.selectedSlotTower) {
        sGain.textContent = `+${next.selectedSlotTower.salvageGain} ❄`;
      }
    }

    if (!prev || prev.tutorialStep !== next.tutorialStep) {
      const tutEl = this.root.querySelector('#tutorial-banner') as HTMLElement | null;
      const txtEl = this.root.querySelector('#tutorial-text');
      if (tutEl && txtEl) {
        if (next.tutorialStep >= 4) {
          tutEl.style.display = 'none';
          if (this.tutPointerEl) this.tutPointerEl.style.display = 'none';
        } else {
          tutEl.style.display = 'flex';
          const keys = ['tutStep1', 'tutStep2', 'tutStep3', 'tutStep4'] as const;
          txtEl.textContent = i18n.t(keys[next.tutorialStep]);
        }
      }
    }

    if (!prev || prev.paused !== next.paused) {
      const pauseBtn = this.root.querySelector('#hud-pause');
      if (pauseBtn) pauseBtn.innerHTML = next.paused ? ICONS.play : ICONS.pause;
      if (!this.settingsOpen && !this.souvenirOpen) {
        this.renderModalOverlay(next.paused);
      }
      this.callbacks.onModalStateChange(next.paused || this.settingsOpen || this.souvenirOpen);
    }

    this.lastHud = { ...next, buffCharges: { ...next.buffCharges } };
  }

  updateProjectedGuides(
    hud: HudSnapshot,
    dragScreenPos: { x: number; y: number } | null,
    tutScreenPos: { x: number; y: number } | null
  ): void {
    if (this.dragCalloutEl) {
      if (hud.dragActive && dragScreenPos) {
        const intentMap = {
          bowl: i18n.t('dragIntentBowl'),
          build: i18n.t('dragIntentBuild'),
          repair: i18n.t('dragIntentRepair'),
          upgrade: i18n.t('dragIntentUpgrade'),
          harvest: `+${hud.dragDiscount || 10} ❄`,
          none: '',
        } as const;
        this.dragCalloutEl.style.display = 'block';
        this.dragCalloutEl.style.left = `${dragScreenPos.x}px`;
        this.dragCalloutEl.style.top = `${dragScreenPos.y}px`;
        const discText = hud.dragDiscount > 0 ? ` (-${hud.dragDiscount}❄)` : '';
        this.dragCalloutEl.textContent = `[${hud.dragTier}] ${intentMap[hud.dragIntent]}${discText}`;
      } else {
        this.dragCalloutEl.style.display = 'none';
      }
    }

    if (this.tutPointerEl) {
      if (hud.tutorialStep < 3 && tutScreenPos) {
        this.tutPointerEl.style.display = 'block';
        this.tutPointerEl.style.left = `${tutScreenPos.x}px`;
        this.tutPointerEl.style.top = `${tutScreenPos.y}px`;
      } else {
        this.tutPointerEl.style.display = 'none';
      }
    }
  }

  spawnProjectedPop(screenX: number, screenY: number, text: string, color: string): void {
    const slot = this.popPool.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.el.textContent = text;
    slot.el.style.color = color;
    slot.el.style.left = `${screenX}px`;
    slot.el.style.top = `${screenY}px`;
    slot.el.style.opacity = '1';
    slot.el.style.transform = 'translate(-50%, -50%) scale(1)';
    slot.el.style.display = 'block';

    window.requestAnimationFrame(() => {
      slot.el.style.opacity = '0';
      slot.el.style.transform = 'translate(-50%, -92%) scale(1.05)';
    });

    if (slot.timer) window.clearTimeout(slot.timer);
    slot.timer = window.setTimeout(() => {
      slot.active = false;
      slot.el.style.display = 'none';
    }, 820);
  }

  showWaveBanner(text: string, isBoss: boolean): void {
    if (!this.waveBannerEl) return;
    this.waveBannerEl.textContent = text;
    this.waveBannerEl.style.color = isBoss ? '#ff7b7b' : 'var(--gold)';
    this.waveBannerEl.style.display = 'block';
    if (this.waveTimer) window.clearTimeout(this.waveTimer);
    this.waveTimer = window.setTimeout(() => {
      if (this.waveBannerEl) this.waveBannerEl.style.display = 'none';
    }, 2000);
  }

  showHint(text: string, color = '#f0c14b', durationMs = 3600): void {
    if (!this.hintBannerEl) return;
    this.hintBannerEl.textContent = text;
    this.hintBannerEl.style.color = color;
    this.hintBannerEl.style.display = 'block';
    if (this.hintTimer) window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => {
      if (this.hintBannerEl) this.hintBannerEl.style.display = 'none';
    }, durationMs);
  }

  private openSettings(): void {
    this.settingsOpen = true;
    if (this.lastHud) this.lastHud.paused = true;
    this.callbacks.onCommand({ type: 'toggle_pause', paused: true });
    this.callbacks.onModalStateChange(true);
    this.openSettingsDialog('#modal-slot', true);
  }

  private openSettingsDialog(slotSelector: string, fromGameplay: boolean): void {
    const slot = this.root.querySelector(slotSelector);
    if (!slot) return;
    this.disposeActiveDialog();

    const a11y = a11ySettings.get();
    slot.innerHTML = `
      <dialog class="game-dialog ui-interactive" data-testid="settings-modal" closedby="any" aria-labelledby="settings-title">
        <h1 class="modal-title" id="settings-title">${i18n.t('settingsTitle')}</h1>
        <div class="setting-row">
          <span>${i18n.t('musicSetting')}</span>
          <button type="button" class="btn" data-testid="toggle-music" id="toggle-music">${audio.isBgmMuted ? i18n.t('offLabel') : i18n.t('onLabel')}</button>
        </div>
        <div class="setting-row">
          <span>${i18n.t('sfxSetting')}</span>
          <button type="button" class="btn" data-testid="toggle-sfx" id="toggle-sfx">${audio.isSfxMuted ? i18n.t('offLabel') : i18n.t('onLabel')}</button>
        </div>
        <div class="setting-row">
          <span>${i18n.t('shakeSetting')}</span>
          <button type="button" class="btn" data-testid="toggle-shake" id="toggle-shake">${Math.round(a11y.shakeStrength * 100)}%</button>
        </div>
        <div class="setting-row">
          <span>${i18n.t('reduceFlashesSetting')}</span>
          <button type="button" class="btn" data-testid="toggle-flashes" id="toggle-flashes">${a11y.reduceFlashes ? i18n.t('onLabel') : i18n.t('offLabel')}</button>
        </div>
        <div class="setting-row">
          <span>${i18n.t('reduceMotionSetting')}</span>
          <button type="button" class="btn" data-testid="toggle-motion" id="toggle-motion">${a11y.reduceMotion ? i18n.t('onLabel') : i18n.t('offLabel')}</button>
        </div>
        <div style="text-align:center;margin-top:8px">
          <button type="button" class="btn btn-primary" data-testid="close-settings-btn" id="close-settings-btn" autofocus>${i18n.t('closeButton')}</button>
        </div>
      </dialog>
    `;

    const dialog = slot.querySelector('dialog') as HTMLDialogElement;
    wireLightDismissFallback(dialog);
    this.activeDialog = dialog;

    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      dialog.returnValue = '';
      this.clearDialogState(dialog, slot, fromGameplay);
    };

    dialog.addEventListener('close', finalize);

    const syncSoundButtons = () => {
      const icon = audio.isMuted ? ICONS.soundOff : ICONS.soundOn;
      const hudSound = this.root.querySelector('#hud-sound');
      if (hudSound) hudSound.innerHTML = icon;
      const menuSound = this.root.querySelector('#menu-sound-btn');
      if (menuSound) {
        menuSound.innerHTML = icon;
        menuSound.setAttribute('aria-label', audio.isMuted ? i18n.t('soundOff') : i18n.t('soundOn'));
      }
    };

    slot.querySelector('#toggle-music')?.addEventListener('click', (ev) => {
      audio.toggleBgmMute();
      audio.playClick();
      (ev.currentTarget as HTMLButtonElement).textContent = audio.isBgmMuted ? i18n.t('offLabel') : i18n.t('onLabel');
      syncSoundButtons();
    });
    slot.querySelector('#toggle-sfx')?.addEventListener('click', (ev) => {
      audio.toggleSfxMute();
      audio.playClick();
      (ev.currentTarget as HTMLButtonElement).textContent = audio.isSfxMuted ? i18n.t('offLabel') : i18n.t('onLabel');
      syncSoundButtons();
    });
    slot.querySelector('#toggle-shake')?.addEventListener('click', (ev) => {
      audio.playClick();
      const cur = a11ySettings.get().shakeStrength;
      const next = cur >= 0.9 ? 0.5 : cur >= 0.4 ? 0 : 1.0;
      a11ySettings.update({ shakeStrength: next });
      (ev.currentTarget as HTMLButtonElement).textContent = `${Math.round(next * 100)}%`;
    });
    slot.querySelector('#toggle-flashes')?.addEventListener('click', (ev) => {
      audio.playClick();
      const next = !a11ySettings.get().reduceFlashes;
      a11ySettings.update({ reduceFlashes: next });
      (ev.currentTarget as HTMLButtonElement).textContent = next ? i18n.t('onLabel') : i18n.t('offLabel');
    });
    slot.querySelector('#toggle-motion')?.addEventListener('click', (ev) => {
      audio.playClick();
      const next = !a11ySettings.get().reduceMotion;
      a11ySettings.update({ reduceMotion: next });
      (ev.currentTarget as HTMLButtonElement).textContent = next ? i18n.t('onLabel') : i18n.t('offLabel');
    });
    slot.querySelector('#close-settings-btn')?.addEventListener('click', () => {
      audio.playClick();
      if (dialog.open) dialog.close();
      finalize();
    });

    dialog.showModal();
  }

  private renderModalOverlay(paused: boolean): void {
    const slot = this.root.querySelector('#modal-slot');
    if (!slot) return;
    if (!paused && !this.settingsOpen && !this.souvenirOpen) {
      this.disposeActiveDialog();
      slot.innerHTML = '';
      return;
    }
    if (this.settingsOpen || this.souvenirOpen) return;

    slot.innerHTML = `
      <div class="modal-overlay ui-interactive" data-testid="pause-modal">
        <div class="modal-card" style="max-width:360px;text-align:center">
          <h2 class="modal-title">${i18n.t('hudPause')}</h2>
          <div style="display:flex;flex-direction:column;gap:10px">
            <button type="button" class="btn btn-gold" data-testid="resume-btn" id="resume-btn">${i18n.t('hudResume')}</button>
            <button type="button" class="btn" id="pause-settings-btn">${i18n.t('settingsTitle')}</button>
            <button type="button" class="btn" id="pause-restart-btn">${i18n.t('restartButton')}</button>
            <button type="button" class="btn btn-primary" id="pause-menu-btn">${i18n.t('menuButton')}</button>
          </div>
        </div>
      </div>
    `;
    slot.querySelector('#resume-btn')?.addEventListener('click', () => {
      audio.playClick();
      if (this.lastHud) this.lastHud.paused = false;
      this.callbacks.onCommand({ type: 'toggle_pause', paused: false });
      this.callbacks.onModalStateChange(false);
    });
    slot.querySelector('#pause-settings-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.openSettings();
    });
    slot.querySelector('#pause-restart-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.callbacks.onRestartAct();
    });
    slot.querySelector('#pause-menu-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.callbacks.onGoMenu();
    });
  }

  showResult(breakdown: ScoreBreakdown): void {
    this.disposeActiveDialog();
    this.disposeMenuMedia();
    this.screen = 'result';
    this.lastResult = breakdown;
    this.resultScoreSaved = false;
    this.callbacks.onModalStateChange(true);
    this.renderResult();
  }

  private renderResult(): void {
    const b = this.lastResult;
    if (!b) return;

    const lbRows = scoreboard
      .getEntries()
      .slice(0, 7)
      .map(
        (e, idx) =>
          `<div class="lb-row"><span>${idx + 1}. ${this.escapeHtml(e.name)} [${e.act === 4 ? 'SURV' : `A${e.act}`} · ${e.rank}]</span><strong style="color:#9ee8ff">${e.score}</strong></div>`
      )
      .join('');

    this.root.innerHTML = `
      <div class="modal-overlay ui-interactive" data-testid="result-screen">
        <div class="modal-card" style="max-width:860px">
          <h1 class="modal-title" style="font-size:32px;color:${b.won ? 'var(--gold)' : '#ff7b7b'}">
            ${b.won ? i18n.t('winTitle') : i18n.t('loseTitle')}
          </h1>
          <p style="text-align:center;margin:0 0 14px">${b.won ? i18n.t('winSubtitle') : i18n.t('loseSubtitle')}</p>

          <div class="result-grid">
            <div class="sub-panel">
              <strong style="color:var(--gold);display:block;margin-bottom:8px">${i18n.t('scoreBreakdownTitle')}</strong>
              <div class="score-row"><span>${i18n.t('scoreMice')}</span><span>${b.miceScore}</span></div>
              <div class="score-row"><span>${i18n.t('scoreSnowballs')}</span><span>${b.snowballScore}</span></div>
              <div class="score-row"><span>${i18n.t('scoreTreeBonus')}</span><span>${b.treeBonus}</span></div>
              <div class="score-row"><span>${i18n.t('scoreEasterEggs')}</span><span>${b.easterEggBonus}</span></div>
              <div class="score-total">
                <span>${i18n.t('scoreTotal')}: ${b.total}</span>
                <span style="color:var(--mint)">${i18n.t('rankLabel')}: ${b.rank}</span>
              </div>
              <div class="name-form">
                <label for="player-name-input" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">${i18n.t('enterNameLabel')}</label>
                <input type="text" id="player-name-input" data-testid="name-input" maxlength="20" value="Карагандинец" autocomplete="nickname" />
                <button type="button" class="btn btn-gold" data-testid="save-score-btn" id="save-score-btn" ${this.resultScoreSaved ? 'disabled' : ''}>
                  ${i18n.t('saveScoreButton')}
                </button>
              </div>
              <div id="saved-toast" style="color:var(--mint);font-size:12px;margin-top:6px;min-height:16px">
                ${this.resultScoreSaved ? i18n.t('scoreSavedToast') : ''}
              </div>
            </div>

            <div class="sub-panel">
              <strong style="color:var(--gold);display:block;margin-bottom:8px">${i18n.t('leaderboardTitle')}</strong>
              ${lbRows || i18n.t('leaderboardEmpty')}
            </div>
          </div>

          <div class="menu-actions" style="margin-top:14px;margin-bottom:0">
            ${
              b.won && b.act < 3
                ? `<button type="button" class="btn btn-gold" data-testid="next-act-btn" id="next-act-btn">${i18n.t('nextActButton')}</button>`
                : ''
            }
            <button type="button" class="btn btn-primary" data-testid="restart-btn" id="restart-btn">${i18n.t('restartButton')}</button>
            <button type="button" class="btn" data-testid="menu-btn" id="menu-btn">${i18n.t('menuButton')}</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#save-score-btn')?.addEventListener('click', () => {
      if (this.resultScoreSaved) return;
      this.resultScoreSaved = true;
      audio.playClick();
      const input = this.root.querySelector('#player-name-input') as HTMLInputElement | null;
      scoreboard.addEntry({
        name: input?.value || 'Player',
        score: b.total,
        act: b.act,
        rank: b.rank,
        locale: i18n.locale,
        date: new Date().toISOString().slice(0, 10),
      });
      this.renderResult();
    });

    this.root.querySelector('#next-act-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.callbacks.onStartAct((b.act + 1) as 1 | 2 | 3);
    });

    this.root.querySelector('#restart-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.callbacks.onRestartAct();
    });

    this.root.querySelector('#menu-btn')?.addEventListener('click', () => {
      audio.playClick();
      this.callbacks.onGoMenu();
    });
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch)
    );
  }
}
