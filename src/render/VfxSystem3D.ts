import * as THREE from 'three';
import {
  BOARD_HALF_D,
  BOARD_HALF_W,
  BOARD_ROWS,
  colToWorldX,
  PALETTE,
  rowToWorldZ,
} from '../config/boardConfig.ts';
import { a11ySettings } from '../services/A11yService.ts';
import type { DragPreviewState } from '../sim/types.ts';
import type { AssetVault } from './AssetVault.ts';
import type { BoardRaycaster } from './BoardRaycaster.ts';
import type { DisposableScope } from './DisposableScope.ts';

type ParticleKind = 'snow' | 'ice' | 'wood' | 'steam' | 'gold' | 'ember';

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
  baseScale: number;
}

interface AmbientFlake {
  x: number;
  y: number;
  z: number;
  vy: number;
  phase: number;
  scale: number;
}

const PARTICLE_COLORS: Record<ParticleKind, number> = {
  snow: 0xf4fbff,
  ice: PALETTE.iceCyan,
  wood: 0xa66a38,
  steam: 0xffe8d6,
  gold: PALETTE.gold,
  ember: 0xff6b22,
};

export class VfxSystem3D {
  private readonly burstMesh: THREE.InstancedMesh;
  private readonly snowFlakeMesh: THREE.InstancedMesh;
  private readonly particles: BurstParticle[] = [];
  private readonly flakes: AmbientFlake[] = [];
  private readonly dummy = new THREE.Object3D();

  // Drag / hover visual helpers
  private readonly previewGroup = new THREE.Group();
  private readonly previewBall: THREE.Mesh;
  private readonly tileReticle: THREE.Mesh;
  private readonly laneRibbon: THREE.Mesh;
  private readonly reticleBuildMat: THREE.MeshBasicMaterial;
  private readonly reticleBowlMat: THREE.MeshBasicMaterial;
  private readonly reticleWarnMat: THREE.MeshBasicMaterial;

  // Camera trauma shake
  private trauma = 0;
  private shakeTime = 0;
  private popAnimations = new Map<number, { elapsed: number; duration: number }>();

  private readonly isBlizzard: boolean;

  constructor(scene: THREE.Scene, vault: AssetVault, scope: DisposableScope, isBlizzard = false) {
    this.isBlizzard = isBlizzard;
    const burstMat = scope.trackMaterial(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.burstMesh = new THREE.InstancedMesh(vault.geometries.particleBox, burstMat, 160);
    this.burstMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.burstMesh.frustumCulled = false;
    scene.add(this.burstMesh);

    const flakeMat = scope.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 })
    );
    this.snowFlakeMesh = new THREE.InstancedMesh(vault.geometries.particleBox, flakeMat, 72);
    this.snowFlakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.snowFlakeMesh.frustumCulled = false;
    scene.add(this.snowFlakeMesh);

    for (let i = 0; i < 160; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 4,
        life: 0,
        maxLife: 0.4,
        color: new THREE.Color(0xffffff),
        baseScale: 1,
      });
      this.dummy.position.set(0, -20, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.burstMesh.setMatrixAt(i, this.dummy.matrix);
      this.burstMesh.setColorAt(i, new THREE.Color(0xffffff));
    }

    for (let i = 0; i < 72; i++) {
      this.flakes.push({
        x: (Math.random() - 0.5) * 12,
        y: Math.random() * 4.2 + 0.3,
        z: (Math.random() - 0.5) * 6.5,
        vy: 0.45 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        scale: 0.35 + Math.random() * 0.45,
      });
    }

    // Lifted snowball preview + ground reticle + lane bowling ribbon
    this.previewBall = new THREE.Mesh(vault.geometries.sphere, vault.materials.snow);
    this.previewBall.castShadow = true;
    this.previewGroup.add(this.previewBall);
    this.previewGroup.visible = false;
    scene.add(this.previewGroup);

    this.reticleBuildMat = scope.trackMaterial(
      new THREE.MeshBasicMaterial({ color: PALETTE.gold, transparent: true, opacity: 0.75 })
    );
    this.reticleBowlMat = scope.trackMaterial(
      new THREE.MeshBasicMaterial({ color: PALETTE.iceCyan, transparent: true, opacity: 0.78 })
    );
    this.reticleWarnMat = scope.trackMaterial(
      new THREE.MeshBasicMaterial({ color: PALETTE.crimsonBright, transparent: true, opacity: 0.72 })
    );

    this.tileReticle = new THREE.Mesh(
      scope.trackGeometry(new THREE.RingGeometry(0.41, 0.48, 24)).rotateX(-Math.PI / 2),
      this.reticleBuildMat
    );
    this.tileReticle.position.y = 0.035;
    this.tileReticle.visible = false;
    scene.add(this.tileReticle);

    this.laneRibbon = new THREE.Mesh(
      scope.trackGeometry(new THREE.PlaneGeometry(9, 0.42)).rotateX(-Math.PI / 2),
      scope.trackMaterial(
        new THREE.MeshBasicMaterial({
          color: PALETTE.iceCyan,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      )
    );
    this.laneRibbon.position.y = 0.025;
    this.laneRibbon.visible = false;
    scene.add(this.laneRibbon);
  }

  addTrauma(amount: number): void {
    const { shakeStrength, reduceMotion } = a11ySettings.get();
    if (shakeStrength <= 0 || reduceMotion) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  triggerPop(entityId: number): void {
    if (a11ySettings.get().reduceMotion) return;
    this.popAnimations.set(entityId, { elapsed: 0, duration: 0.19 });
  }

  getPopScale(entityId: number, dtSec: number): { sx: number; sy: number } {
    const anim = this.popAnimations.get(entityId);
    if (!anim) return { sx: 1, sy: 1 };
    anim.elapsed += dtSec;
    if (anim.elapsed >= anim.duration) {
      this.popAnimations.delete(entityId);
      return { sx: 1, sy: 1 };
    }
    const k = anim.elapsed / anim.duration;
    // EaseOutBack overshoot
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const m = k - 1;
    const ease = 1 + c3 * m * m * m + c1 * m * m;
    return {
      sx: 1.24 + (1 - 1.24) * ease,
      sy: 0.78 + (1 - 0.78) * ease,
    };
  }

  emitBurst(colF: number, rowF: number, kind: ParticleKind, count: number, speed: number): void {
    const wx = colToWorldX(colF);
    const wz = rowToWorldZ(rowF);
    const col = new THREE.Color(PARTICLE_COLORS[kind]);
    let spawned = 0;

    for (const p of this.particles) {
      if (p.active) continue;
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.75);
      p.active = true;
      p.x = wx;
      p.y = 0.25;
      p.z = wz;
      p.vx = Math.cos(a) * spd;
      p.vy = 1.1 + Math.random() * 1.4;
      p.vz = Math.sin(a) * spd;
      p.gravity = kind === 'steam' || kind === 'ember' ? -1.8 : 5.2;
      p.maxLife = 0.35 + Math.random() * 0.25;
      p.life = p.maxLife;
      p.color.copy(col);
      p.baseScale = kind === 'steam' ? 1.5 : 0.95;
      spawned++;
      if (spawned >= count) break;
    }
  }

  updateDragVisuals(
    drag: DragPreviewState,
    hoverCell: { col: number; row: number } | null,
    isPortrait = false
  ): void {
    if (drag.active && drag.gatheredMass > 0) {
      this.previewGroup.visible = true;
      const radiusScale = 0.7 + (drag.gatheredMass / 60) * 1.1;
      this.previewBall.scale.setScalar(radiusScale);
      // Lift snowball visually along screen-up (camera.up) so fingers never obscure it on touch
      if (isPortrait) {
        this.previewGroup.position.set(colToWorldX(drag.colF) - 0.65, 0.28, rowToWorldZ(drag.rowF));
      } else {
        this.previewGroup.position.set(colToWorldX(drag.colF), 0.72, rowToWorldZ(drag.rowF));
      }

      if (drag.hoverCol !== null && drag.hoverRow !== null) {
        this.tileReticle.visible = true;
        this.tileReticle.position.set(
          drag.hoverCol + 0.5 - BOARD_HALF_W,
          0.035,
          drag.hoverRow + 0.5 - BOARD_HALF_D
        );
        this.tileReticle.material =
          drag.intent === 'bowl'
            ? this.reticleBowlMat
            : drag.intent === 'harvest'
              ? this.reticleWarnMat
              : this.reticleBuildMat;
      }

      if (drag.intent === 'bowl') {
        this.laneRibbon.visible = true;
        const laneZ = Math.max(0, Math.min(BOARD_ROWS - 1, drag.targetRow)) + 0.5 - BOARD_HALF_D;
        this.laneRibbon.position.z = laneZ;
      } else {
        this.laneRibbon.visible = false;
      }
    } else {
      this.previewGroup.visible = false;
      this.laneRibbon.visible = false;
      if (hoverCell) {
        this.tileReticle.visible = true;
        this.tileReticle.position.set(
          hoverCell.col + 0.5 - BOARD_HALF_W,
          0.035,
          hoverCell.row + 0.5 - BOARD_HALF_D
        );
        this.tileReticle.material = this.reticleBuildMat;
      } else {
        this.tileReticle.visible = false;
      }
    }
  }

  update(rawDtSec: number, raycaster: BoardRaycaster, simPaused: boolean): void {
    // Trauma shake decays in real time
    if (this.trauma > 0) {
      const { shakeStrength, reduceMotion } = a11ySettings.get();
      this.trauma = Math.max(0, this.trauma - 1.65 * rawDtSec);
      const shake = this.trauma * this.trauma * shakeStrength;
      this.shakeTime += rawDtSec * 34;

      if (this.trauma === 0 || shakeStrength <= 0 || reduceMotion) {
        raycaster.applyShakeOffset(0, 0, 0);
      } else {
        const ox = 0.22 * shake * (0.6 * Math.sin(this.shakeTime * 1.7) + 0.4 * Math.sin(this.shakeTime * 2.9));
        const oy = 0.16 * shake * (0.6 * Math.sin(this.shakeTime * 2.3) + 0.4 * Math.sin(this.shakeTime * 3.1));
        const roll = 0.014 * shake * Math.sin(this.shakeTime * 1.1);
        raycaster.applyShakeOffset(ox, oy, roll);
      }
    }

    // Burst particle pool
    let burstDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      burstDirty = true;
      p.life -= rawDtSec;
      if (p.life <= 0) {
        p.active = false;
        this.dummy.position.set(0, -20, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.burstMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * rawDtSec;
      p.x += p.vx * rawDtSec;
      p.y = Math.max(0.04, p.y + p.vy * rawDtSec);
      p.z += p.vz * rawDtSec;
      const lifeRatio = Math.max(0.05, p.life / p.maxLife);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(p.baseScale * lifeRatio);
      this.dummy.rotation.set(p.life * 4, p.life * 3, 0);
      this.dummy.updateMatrix();
      this.burstMesh.setMatrixAt(i, this.dummy.matrix);
      this.burstMesh.setColorAt(i, p.color);
    }
    if (burstDirty) {
      this.burstMesh.instanceMatrix.needsUpdate = true;
      if (this.burstMesh.instanceColor) this.burstMesh.instanceColor.needsUpdate = true;
    }

    // Ambient falling 3D snow
    const flakeDt = simPaused ? 0 : rawDtSec;
    const windSpeed = this.isBlizzard ? 1.55 : 0.25;
    const fallMult = this.isBlizzard ? 1.65 : 1.0;
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      f.y -= f.vy * fallMult * flakeDt;
      f.phase += flakeDt * 1.4;
      f.x += (this.isBlizzard ? windSpeed : Math.sin(f.phase) * windSpeed) * flakeDt;
      if (f.x > 6.5) f.x = -6.5;
      if (f.y < 0.05) {
        f.y = 4.2;
        f.x = (Math.random() - 0.5) * 12;
      }
      this.dummy.position.set(f.x, f.y, f.z);
      this.dummy.scale.setScalar(f.scale);
      this.dummy.rotation.set(0, f.phase, 0);
      this.dummy.updateMatrix();
      this.snowFlakeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.snowFlakeMesh.instanceMatrix.needsUpdate = true;
  }
}
