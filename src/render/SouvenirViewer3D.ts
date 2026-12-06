import * as THREE from 'three';
import { PALETTE } from '../config/boardConfig.ts';
import type { AssetVault } from './AssetVault.ts';

export class SouvenirViewer3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pivot = new THREE.Group();
  private rafId: number | null = null;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private yaw = -0.35;
  private pitch = 0.22;
  private disposed = false;

  private readonly onDownBound: (ev: PointerEvent) => void;
  private readonly onMoveBound: (ev: PointerEvent) => void;
  private readonly onUpBound: () => void;

  constructor(private readonly canvas: HTMLCanvasElement, vault: AssetVault) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    const w = Math.max(260, canvas.clientWidth || 420);
    const h = Math.max(200, canvas.clientHeight || 260);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 20);
    this.camera.position.set(0, 0.48, 1.55);
    this.camera.lookAt(0, 0.16, 0);

    if (vault.envMap) {
      this.scene.environment = vault.envMap;
      this.scene.environmentIntensity = 0.85;
    }

    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x3b2a1e, 1.25);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
    key.position.set(2.5, 4.0, 3.2);
    const rim = new THREE.DirectionalLight(0x7ad7f0, 0.9);
    rim.position.set(-2.5, 2.0, -2.5);
    this.scene.add(hemi, key, rim);

    const model = vault.cloneModel('karaganda_souvenir');
    if (model) {
      model.position.y = -0.15;
      this.pivot.add(model);
    } else {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.44, 0.08, 20),
        new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 0.75, roughness: 0.25 })
      );
      this.pivot.add(base);
    }
    this.scene.add(this.pivot);

    this.onDownBound = (ev) => {
      this.dragging = true;
      this.lastX = ev.clientX;
      this.lastY = ev.clientY;
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
    };
    this.onMoveBound = (ev) => {
      if (!this.dragging) return;
      const dx = ev.clientX - this.lastX;
      const dy = ev.clientY - this.lastY;
      this.lastX = ev.clientX;
      this.lastY = ev.clientY;
      this.yaw += dx * 0.012;
      this.pitch = Math.max(-0.55, Math.min(1.05, this.pitch + dy * 0.01));
    };
    this.onUpBound = () => {
      this.dragging = false;
    };

    canvas.addEventListener('pointerdown', this.onDownBound);
    canvas.addEventListener('pointermove', this.onMoveBound);
    canvas.addEventListener('pointerup', this.onUpBound);
    canvas.addEventListener('pointercancel', this.onUpBound);

    let lastMs = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.rafId = window.requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;
      if (!this.dragging) {
        this.yaw += dt * 0.45;
      }
      this.pivot.rotation.y = this.yaw;
      this.pivot.rotation.x = this.pitch;
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = window.requestAnimationFrame(loop);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    this.canvas.removeEventListener('pointerdown', this.onDownBound);
    this.canvas.removeEventListener('pointermove', this.onMoveBound);
    this.canvas.removeEventListener('pointerup', this.onUpBound);
    this.canvas.removeEventListener('pointercancel', this.onUpBound);
    this.scene.clear();
    this.renderer.dispose();
  }
}
