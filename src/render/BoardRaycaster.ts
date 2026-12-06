import * as THREE from 'three';
import { BOARD_COLS, BOARD_HALF_D, BOARD_HALF_W, BOARD_ROWS } from '../config/boardConfig.ts';

const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export interface HudInsets {
  topPx: number;
  bottomPx: number;
}

export class BoardRaycaster {
  readonly camera: THREE.PerspectiveCamera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();
  private readonly baseLookAt = new THREE.Vector3();
  private readonly baseCamPos = new THREE.Vector3();
  private menuFraming = false;
  isPortrait = false;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.2, 60);
  }

  setMenuFraming(enabled: boolean, width: number, height: number, insets: HudInsets): void {
    if (this.menuFraming !== enabled) {
      this.menuFraming = enabled;
      this.updateViewport(width, height, insets);
    }
  }

  updateViewport(width: number, height: number, insets: HudInsets): void {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    this.isPortrait = safeW / safeH < 0.85;

    this.camera.aspect = safeW / safeH;

    if (this.isPortrait) {
      // Portrait 90-degree camera orbit: rows 0..4 span left->right across phone width,
      // cols 0..9 run top->bottom from burrows to Christmas tree!
      this.camera.fov = 48;
      this.camera.up.set(-1, 0, 0);
      this.baseCamPos.set(3.0, 12.2, 0.0);
      this.baseLookAt.set(-0.2, 0.0, 0.0);

      // Ensure both 5-row width (Z) and 9-col + tree length (X) fit cleanly inside HUD clear area
      const aspect = safeW / safeH;
      const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
      const hFovHalf = Math.atan(Math.tan(vFovRad / 2) * aspect);
      const neededHorizDist = 2.85 / Math.tan(hFovHalf);
      const clearH = Math.max(220, safeH - insets.topPx - insets.bottomPx);
      const clearRatio = clearH / safeH;
      const neededVertDist = 6.45 / (Math.tan(vFovRad / 2) * clearRatio);
      const distScale = Math.max(1.0, neededHorizDist / 12.6, neededVertDist / 12.6);
      this.baseCamPos.multiplyScalar(distScale);
    } else {
      // Full HD Desktop / Landscape Diorama framing:
      // In Menu mode, shift framing rightwards by looking slightly left so left menu never obscures the Nutcracker hero!
      this.camera.fov = 36;
      this.camera.up.set(0, 1, 0);
      if (this.menuFraming) {
        this.baseCamPos.set(-0.1, 6.1, 8.3);
        this.baseLookAt.set(-0.45, 0.55, -0.45);
      } else {
        this.baseCamPos.set(-0.05, 9.75, 10.25);
        this.baseLookAt.set(-0.05, 0.38, -0.35);
      }

      const aspect = safeW / safeH;
      if (aspect < 1.6) {
        const extra = 1.6 / aspect;
        this.baseCamPos.y *= Math.min(1.35, extra);
        this.baseCamPos.z *= Math.min(1.35, extra);
      }
    }

    // Center playable diorama strictly inside non-HUD vertical area via setViewOffset
    const netBiasPx = (insets.topPx - insets.bottomPx) * 0.45;
    if (Math.abs(netBiasPx) > 2) {
      this.camera.setViewOffset(safeW, safeH, 0, -netBiasPx, safeW, safeH);
    } else {
      this.camera.clearViewOffset();
    }

    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.baseLookAt);
    this.camera.updateProjectionMatrix();
  }

  applyShakeOffset(ox: number, oy: number, rollRad: number): void {
    this.camera.position.copy(this.baseCamPos);
    this.camera.position.x += ox;
    this.camera.position.y += oy;
    this.camera.lookAt(this.baseLookAt);
    this.camera.rotateZ(rollRad);
  }

  private setNdcFromClient(clientX: number, clientY: number, rect: DOMRect): void {
    this.ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.ndc.y = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
  }

  private withBaseCamera<T>(fn: () => T): T {
    const savedPos = this.camera.position.clone();
    const savedQuat = this.camera.quaternion.clone();
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.baseLookAt);
    this.camera.updateMatrixWorld();
    try {
      return fn();
    } finally {
      this.camera.position.copy(savedPos);
      this.camera.quaternion.copy(savedQuat);
      this.camera.updateMatrixWorld();
    }
  }

  raycastBoard(
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): { colF: number; rowF: number; inside: boolean } | null {
    this.setNdcFromClient(clientX, clientY, rect);
    // Always raycast from unshaken base camera posture so camera shake never drifts aim
    const hit = this.withBaseCamera(() => {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      return this.raycaster.ray.intersectPlane(GROUND_PLANE, this.hitPoint);
    });

    if (!hit) return null;
    const colF = hit.x + BOARD_HALF_W;
    const rowF = hit.z + BOARD_HALF_D;
    const inside = colF >= 0 && colF < BOARD_COLS && rowF >= 0 && rowF < BOARD_ROWS;
    return { colF, rowF, inside };
  }

  raycastObjects(clientX: number, clientY: number, rect: DOMRect, targets: THREE.Object3D[]): THREE.Object3D | null {
    if (targets.length === 0) return null;
    this.setNdcFromClient(clientX, clientY, rect);
    return this.withBaseCamera(() => {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const hits = this.raycaster.intersectObjects(targets, true);
      return hits[0]?.object ?? null;
    });
  }

  worldToScreen(
    colF: number,
    rowF: number,
    heightY: number,
    rect: DOMRect
  ): { x: number; y: number } {
    const v = new THREE.Vector3(colF - BOARD_HALF_W, heightY, rowF - BOARD_HALF_D);
    this.withBaseCamera(() => {
      v.project(this.camera);
    });
    return {
      x: ((v.x + 1) * 0.5) * rect.width,
      y: ((-v.y + 1) * 0.5) * rect.height,
    };
  }
}
