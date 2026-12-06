import { BOARD_COLS } from '../config/boardConfig.ts';
import { getLevelByAct } from '../config/levelConfigs.ts';
import { i18n } from '../i18n/I18nService.ts';
import { ActionInput } from '../input/ActionInput.ts';
import { BoardPointerInput } from '../input/BoardPointerInput.ts';
import { BoardSceneView } from '../render/BoardSceneView.ts';
import { ViewportHost } from '../render/ViewportHost.ts';
import { audio } from '../services/AudioManager.ts';
import { GameSimulation } from '../sim/GameSimulation.ts';
import type { HudSnapshot, SimCommand, SimEvent, SimViewSnapshot } from '../sim/types.ts';
import { DomShell } from '../ui/DomShell.ts';

declare global {
  interface Window {
    game?: { isRunning: boolean };
    __GAME_DEBUG__?: {
      scene: () => string;
      act: () => 1 | 2 | 3 | 4;
      fps: () => number;
      rendererMemory: () => { geometries: number; textures: number; calls: number };
      hudSnapshot: () => HudSnapshot | null;
      viewSnapshot: () => SimViewSnapshot | null;
      worldToClient: (colF: number, rowF: number, heightY?: number) => { x: number; y: number } | null;
      enqueueCommand: (cmd: SimCommand) => void;
    };
  }
}

export class AppController {
  private readonly host: ViewportHost;
  private readonly dom: DomShell;
  private readonly uiContainer: HTMLElement;
  private readonly actionInput = new ActionInput();

  private screenState: 'menu' | 'playing' | 'result' | 'error' = 'menu';
  private currentAct: 1 | 2 | 3 | 4 = 1;
  private cleanPreviewMode = false;

  private sim: GameSimulation | null = null;
  private view: BoardSceneView | null = null;
  private pointerInput: BoardPointerInput | null = null;
  private lastHudInsets = { topPx: 0, bottomPx: 0 };

  private contextLost = false;
  private disposed = false;

  constructor(canvasContainer: HTMLElement, uiContainer: HTMLElement) {
    this.uiContainer = uiContainer;
    this.dom = new DomShell(uiContainer, {
      getVault: () => this.host.vault,
      onStartAct: (act) => this.startAct(act),
      onRestartAct: () => this.startAct(this.currentAct),
      onGoMenu: () => this.showMenu(),
      onCommand: (cmd) => {
        if (this.sim) {
          this.sim.enqueue(cmd);
        }
      },
      onModalStateChange: (open) => {
        this.actionInput.setModalBlocked(open);
        this.pointerInput?.setBlocked(open);
      },
    });

    try {
      this.host = new ViewportHost(canvasContainer, (errMsg) => {
        this.screenState = 'error';
        this.dom.showWebglError(errMsg);
      });
    } catch (err) {
      this.screenState = 'error';
      throw err;
    }

    this.host.onContextState((lost) => {
      this.contextLost = lost;
      if (!lost) {
        this.host.syncSize();
      }
    });
  }

  async init(): Promise<void> {
    // Preload all 11 GLB models before entering MenuScene (bounded timeout fallback)
    await Promise.race([
      this.host.vault.preloadModels(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 4500)),
    ]);
    if (this.disposed) return;

    window.game = { isRunning: true };
    window.__GAME_DEBUG__ = {
      scene: () => {
        if (this.screenState === 'menu') return 'MenuScene';
        if (this.screenState === 'result') return 'ResultScene';
        if (this.screenState === 'error') return 'ErrorScene';
        return 'GameScene';
      },
      act: () => this.currentAct,
      fps: () => this.host.fps,
      rendererMemory: () => this.host.memoryInfo,
      hudSnapshot: () => this.sim?.getHudSnapshot() ?? null,
      viewSnapshot: () => this.sim?.getViewSnapshot() ?? null,
      worldToClient: (colF: number, rowF: number, heightY = 0.08) => {
        const rect = this.host.canvas.getBoundingClientRect();
        const pt = this.host.raycaster.worldToScreen(colF, rowF, heightY, rect);
        return { x: rect.left + pt.x, y: rect.top + pt.y };
      },
      enqueueCommand: (cmd: SimCommand) => this.sim?.enqueue(cmd),
    };

    const previewParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('mapPreview') : null;
    const previewAct = previewParam ? Number(previewParam) : 0;
    if (previewAct === 1 || previewAct === 2 || previewAct === 3 || previewAct === 4) {
      this.cleanPreviewMode = true;
      this.uiContainer.style.display = 'none';
      this.startAct(previewAct);
      this.sim?.enqueue({ type: 'toggle_pause' });
    } else {
      this.showMenu();
    }
    this.host.startLoop((rawDtSec) => this.tick(rawDtSec));
  }

  private disposeRun(): void {
    this.pointerInput?.dispose();
    this.pointerInput = null;
    this.view?.dispose();
    this.view = null;
    this.sim = null;
    this.actionInput.clear();
  }

  showMenu(): void {
    this.disposeRun();

    this.screenState = 'menu';
    this.dom.showMenu();
    this.applyInsets({ topPx: 0, bottomPx: 0 });
    this.host.setMenuFraming(true);
    this.host.renderer.clear();
    this.actionInput.setModalBlocked(true);
    audio.startBgm();
  }

  startAct(act: 1 | 2 | 3 | 4): void {
    this.disposeRun();

    this.currentAct = act;
    this.screenState = 'playing';
    this.host.setMenuFraming(false);
    audio.startBgm();

    const level = getLevelByAct(act);
    this.sim = new GameSimulation(level);
    this.view = new BoardSceneView(level, this.host.vault, false, this.cleanPreviewMode);
    this.pointerInput = new BoardPointerInput(
      this.host.canvas,
      this.host.raycaster,
      () => this.view?.getInteractiveTargets() ?? [],
      (cmd) => this.sim?.enqueue(cmd)
    );

    const hud = this.sim.getHudSnapshot();
    if (this.cleanPreviewMode) {
      this.applyInsets({ topPx: 0, bottomPx: 0 });
    } else {
      this.dom.showPlaying(hud);
      this.syncHudInsets();
    }
    this.actionInput.setModalBlocked(this.cleanPreviewMode);
    this.pointerInput.setBlocked(this.cleanPreviewMode);
  }

  private applyInsets(insets: { topPx: number; bottomPx: number }): void {
    if (
      insets.topPx !== this.lastHudInsets.topPx ||
      insets.bottomPx !== this.lastHudInsets.bottomPx
    ) {
      this.lastHudInsets = { ...insets };
      this.host.setHudInsets(insets);
    }
  }

  private syncHudInsets(): void {
    this.applyInsets(this.dom.getHudInsets());
  }

  private pollKeyboardActions(rawDtSec: number, modalOpen: boolean): void {
    if (!this.sim || this.screenState !== 'playing') return;

    if (this.actionInput.consume('pause')) {
      if (!this.dom.isNativeDialogOpen() && !this.dom.tryCloseSettings()) {
        this.sim.enqueue({ type: 'toggle_pause' });
      }
      return;
    }

    if (modalOpen) return;

    this.actionInput.advanceClock(rawDtSec);

    if (this.actionInput.consume('tower_1')) this.sim.enqueue({ type: 'select_tower', kind: 'nutcracker' });
    if (this.actionInput.consume('tower_2')) this.sim.enqueue({ type: 'select_tower', kind: 'snow_cannon' });
    if (this.actionInput.consume('tower_3')) this.sim.enqueue({ type: 'select_tower', kind: 'barricade' });
    if (this.actionInput.consume('tower_4')) this.sim.enqueue({ type: 'select_tower', kind: 'coal_stove' });

    if (this.actionInput.consume('buff_kurt')) this.sim.enqueue({ type: 'trigger_buff', kind: 'kurt' });
    if (this.actionInput.consume('buff_baursak')) this.sim.enqueue({ type: 'trigger_buff', kind: 'baursak' });
    if (this.actionInput.consume('buff_tea')) this.sim.enqueue({ type: 'trigger_buff', kind: 'tea' });
    if (this.actionInput.consume('buff_coal')) this.sim.enqueue({ type: 'trigger_buff', kind: 'coal' });

    if (this.actionInput.consume('speed_toggle')) this.sim.enqueue({ type: 'toggle_speed' });

    const portrait = this.host.raycaster.isPortrait;
    if (this.actionInput.consume('cursor_up')) {
      this.sim.enqueue(portrait ? { type: 'cursor_move', dCol: -1, dRow: 0 } : { type: 'cursor_move', dCol: 0, dRow: -1 });
    }
    if (this.actionInput.consume('cursor_down')) {
      this.sim.enqueue(portrait ? { type: 'cursor_move', dCol: 1, dRow: 0 } : { type: 'cursor_move', dCol: 0, dRow: 1 });
    }
    if (this.actionInput.consume('cursor_left')) {
      this.sim.enqueue(portrait ? { type: 'cursor_move', dCol: 0, dRow: 1 } : { type: 'cursor_move', dCol: -1, dRow: 0 });
    }
    if (this.actionInput.consume('cursor_right')) {
      this.sim.enqueue(portrait ? { type: 'cursor_move', dCol: 0, dRow: -1 } : { type: 'cursor_move', dCol: 1, dRow: 0 });
    }

    if (this.actionInput.consume('cursor_build')) this.sim.enqueue({ type: 'cursor_build' });
    if (this.actionInput.consume('cursor_bowl')) this.sim.enqueue({ type: 'cursor_bowl' });
  }

  private dispatchEvents(events: SimEvent[], rect: DOMRect): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'sfx':
          this.playSfx(ev.sound, ev.ratio);
          break;
        case 'wave_banner': {
          const text = ev.isBoss
            ? i18n.t('bossWaveBanner')
            : `${i18n.t('waveBannerLabel')} ${ev.wave} / ${ev.totalWaves}`;
          this.dom.showWaveBanner(text, ev.isBoss);
          break;
        }
        case 'hint':
          this.dom.showHint(i18n.t(ev.key), ev.color, ev.durationMs);
          break;
        case 'need_snow_toast': {
          const pt = this.host.raycaster.worldToScreen(ev.colF, ev.rowF, 0.7, rect);
          this.dom.spawnProjectedPop(pt.x, pt.y, `${i18n.t('needSnowMsg')} (-${ev.missing})`, '#ff7b7b');
          break;
        }
        case 'number_pop': {
          const pt = this.host.raycaster.worldToScreen(ev.colF, ev.rowF, 0.72, rect);
          this.dom.spawnProjectedPop(pt.x, pt.y, ev.text, ev.color);
          break;
        }
        case 'open_souvenir_modal':
          this.dom.openSouvenirModal(true);
          break;
        case 'game_ended':
          this.screenState = 'result';
          this.actionInput.setModalBlocked(true);
          this.pointerInput?.setBlocked(true);
          this.applyInsets({ topPx: 0, bottomPx: 0 });
          this.dom.showResult(ev.breakdown);
          break;
      }
    }
  }

  private playSfx(
    sound: Extract<SimEvent, { type: 'sfx' }>['sound'],
    ratio?: number
  ): void {
    switch (sound) {
      case 'click':
        audio.playClick();
        break;
      case 'roll':
        audio.playRollTick(ratio ?? 0.4);
        break;
      case 'throw':
        audio.playThrow();
        break;
      case 'snow_hit':
        audio.playSnowHit();
        break;
      case 'nut_crack':
        audio.playNutCrack();
        break;
      case 'build':
        audio.playBuild();
        break;
      case 'freeze':
        audio.playFreeze();
        break;
      case 'melt':
        audio.playMelt();
        break;
      case 'buff':
        audio.playBuff();
        break;
      case 'easter_egg':
        audio.playEasterEgg();
        break;
      case 'win':
        audio.playWin();
        break;
      case 'lose':
        audio.playLose();
        break;
    }
  }

  private tick(rawDtSec: number): void {
    if (this.disposed || this.contextLost) return;

    if (this.screenState === 'menu') {
      return;
    }

    if (!this.sim || !this.view) return;

    const modalOpen = this.dom.isModalOpen();
    this.actionInput.setModalBlocked(modalOpen);
    this.pointerInput?.setBlocked(modalOpen);

    if (this.screenState === 'playing') {
      this.pollKeyboardActions(rawDtSec, modalOpen);
      const events = this.sim.step(rawDtSec);
      const viewSnap = this.sim.getViewSnapshot();
      const hudSnap = this.sim.getHudSnapshot();
      const rect = this.host.canvas.getBoundingClientRect();

      this.dispatchEvents(events, rect);

      if (!this.cleanPreviewMode && (this.screenState as string) === 'playing') {
        this.dom.syncHud(hudSnap, viewSnap.secretUnlocked);
        this.syncHudInsets();

        const dragPos = viewSnap.drag.active
          ? this.host.raycaster.worldToScreen(viewSnap.drag.colF, viewSnap.drag.rowF, 0.85, rect)
          : null;

        let tutPos: { x: number; y: number } | null = null;
        if (hudSnap.tutorialStep < 3) {
          const targetColF =
            hudSnap.tutorialStep === 0 ? 1.5 : hudSnap.tutorialStep === 1 ? 3.5 : BOARD_COLS - 3.5;
          tutPos = this.host.raycaster.worldToScreen(targetColF, 2.5, 0.25, rect);
        }

        this.dom.updateProjectedGuides(hudSnap, dragPos, tutPos);
      }

      this.view.sync(viewSnap, events, rawDtSec, this.host.raycaster, this.pointerInput?.getHoverCell() ?? null);
      this.host.renderScene(this.view.scene);
      return;
    }

    if (this.screenState === 'result') {
      const viewSnap = this.sim.getViewSnapshot();
      viewSnap.paused = true;
      this.view.sync(viewSnap, [], rawDtSec, this.host.raycaster, null);
      this.host.renderScene(this.view.scene);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeRun();
    this.dom.dispose();
    this.actionInput.destroy();
    this.host.dispose();
  }
}
