import * as THREE from 'three';
import { AssetVault } from './AssetVault.ts';
import { BoardRaycaster, type HudInsets } from './BoardRaycaster.ts';

export class ViewportHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly vault: AssetVault;
  readonly raycaster = new BoardRaycaster();

  private readonly container: HTMLElement;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private onFrameCb: ((rawDtSec: number) => void) | null = null;
  private onContextLostCb: ((lost: boolean) => void) | null = null;
  private insets: HudInsets = { topPx: 54, bottomPx: 92 };

  // Rolling 60 FPS watchdog & adaptive DPR
  private currentDprCap: number;
  private fpsFrames = 0;
  private fpsAccumSec = 0;
  private measuredFps = 60;
  private lowFpsStreak = 0;
  private readonly isSoftwareRenderer: boolean;

  constructor(container: HTMLElement, onWebglError: (msg: string) => void) {
    this.container = container;
    const isCoarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    this.currentDprCap = isCoarse ? 1.5 : 2.0;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WebGL initialization failed';
      onWebglError(msg);
      throw err;
    }

    this.renderer = renderer;
    this.canvas = renderer.domElement;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';

    const gl = renderer.getContext();
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugExt ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)) : '';
    this.isSoftwareRenderer = /swiftshader|llvmpipe|software/i.test(rendererStr);
    if (this.isSoftwareRenderer) {
      this.currentDprCap = 1.0;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !this.isSoftwareRenderer;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    container.appendChild(this.canvas);
    this.vault = new AssetVault(this.renderer);

    this.canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      this.onContextLostCb?.(true);
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.onContextLostCb?.(false);
    });

    this.resizeObserver = new ResizeObserver(() => this.syncSize());
    this.resizeObserver.observe(this.container);
    this.syncSize();
  }

  setHudInsets(insets: HudInsets): void {
    this.insets = insets;
    this.syncSize();
  }

  setMenuFraming(enabled: boolean): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.raycaster.setMenuFraming(enabled, w, h, this.insets);
  }

  onContextState(cb: (lost: boolean) => void): void {
    this.onContextLostCb = cb;
  }

  syncSize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.currentDprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.raycaster.updateViewport(w, h, this.insets);
  }

  startLoop(onFrame: (rawDtSec: number) => void): void {
    this.onFrameCb = onFrame;
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) {
        this.lastFrameMs = now;
        return;
      }
      const rawDtSec = Math.min(0.1, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;

      this.trackFpsWatchdog(rawDtSec);
      this.onFrameCb?.(rawDtSec);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private trackFpsWatchdog(rawDtSec: number): void {
    this.fpsFrames++;
    this.fpsAccumSec += rawDtSec;
    if (this.fpsAccumSec >= 1.0) {
      this.measuredFps = Math.round(this.fpsFrames / this.fpsAccumSec);
      this.fpsFrames = 0;
      this.fpsAccumSec = 0;

      if (this.measuredFps < 42) {
        this.lowFpsStreak++;
        if (this.lowFpsStreak >= 2 && this.currentDprCap > 1.0) {
          this.currentDprCap = 1.0;
          this.syncSize();
        } else if (this.lowFpsStreak >= 3 && this.renderer.shadowMap.enabled) {
          this.renderer.shadowMap.enabled = false;
        }
      } else {
        this.lowFpsStreak = 0;
      }
    }
  }

  renderScene(scene: THREE.Scene): void {
    this.renderer.render(scene, this.raycaster.camera);
  }

  get fps(): number {
    return this.measuredFps;
  }

  get memoryInfo(): { geometries: number; textures: number; calls: number } {
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      calls: this.renderer.info.render.calls,
    };
  }

  dispose(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.vault.dispose();
    this.renderer.dispose();
  }
}
