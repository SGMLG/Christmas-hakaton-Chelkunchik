import * as THREE from 'three';
import {
  BOARD_COLS,
  BOARD_HALF_D,
  BOARD_HALF_W,
  BOARD_ROWS,
  colToWorldX,
  PALETTE,
  rowToWorldZ,
} from '../config/boardConfig.ts';
import type { LevelConfig } from '../config/levelConfigs.ts';
import type { SimEvent, SimViewSnapshot } from '../sim/types.ts';
import type { AssetVault } from './AssetVault.ts';
import type { BoardRaycaster } from './BoardRaycaster.ts';
import { DisposableScope } from './DisposableScope.ts';
import {
  buildDropMesh,
  buildEnemyMesh,
  buildTowerMesh,
  createSharedUnitMaterials,
  type EnemyMeshHandle,
  type SharedUnitMaterials,
  type TowerMeshHandle,
} from './EntityFactories3D.ts';
import { buildKaragandaDiorama, type DioramaHandles } from './KaragandaDiorama3D.ts';
import { VfxSystem3D } from './VfxSystem3D.ts';

interface TileVisual {
  snowMound: THREE.Mesh;
  puddle: THREE.Mesh;
  ice: THREE.Mesh;
  heatEdge: THREE.Mesh;
}

export class BoardSceneView {
  readonly scene = new THREE.Scene();
  private readonly scope = new DisposableScope();
  private readonly unitMats: SharedUnitMaterials;
  private readonly diorama: DioramaHandles;
  readonly vfx: VfxSystem3D;

  private readonly tileGrid: TileVisual[][] = [];
  private readonly towerViews = new Map<number, TowerMeshHandle>();
  private readonly enemyViews = new Map<number, EnemyMeshHandle>();
  private readonly shotViews = new Map<number, THREE.Mesh>();
  private readonly snowballViews = new Map<number, THREE.Mesh>();
  private readonly dropViews = new Map<number, THREE.Group>();

  private readonly cursorMesh: THREE.Mesh;
  private readonly alertMeshes: THREE.Mesh[] = [];
  private readonly interactiveTargets: THREE.Object3D[] = [];

  private readonly skyColorHex: number;
  private readonly isBlizzardSnow: boolean;
  private readonly isMenuShowcase: boolean;
  private readonly cleanPreviewMode: boolean;

  private lastTileEpoch = -1;
  private lastTreeRatio = 1;
  private elapsedSec = 0;

  constructor(
    level: LevelConfig,
    private readonly vault: AssetVault,
    isMenuShowcase = false,
    cleanPreviewMode = false
  ) {
    this.isMenuShowcase = isMenuShowcase;
    this.cleanPreviewMode = cleanPreviewMode;
    this.isBlizzardSnow = level.atmosphere === 'blizzard' || level.atmosphere === 'survival';
    this.skyColorHex =
      level.atmosphere === 'blizzard'
        ? 0x071729
        : level.atmosphere === 'siege'
          ? 0x160a1e
          : level.atmosphere === 'survival'
            ? 0x061a21
            : PALETTE.bgDeep;
    this.scene.background = new THREE.Color(this.skyColorHex);
    this.scene.fog = new THREE.FogExp2(this.skyColorHex, 0.024);
    if (vault.envMap) {
      this.scene.environment = vault.envMap;
      this.scene.environmentIntensity = 0.65;
    }

    this.unitMats = createSharedUnitMaterials(this.scope);
    this.setupLights(level);
    this.diorama = buildKaragandaDiorama(this.scene, level, vault, this.scope, isMenuShowcase);
    this.vfx = new VfxSystem3D(this.scene, vault, this.scope, this.isBlizzardSnow);

    // Build 45 tile visual pools once
    const heatEdgeMat = this.scope.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: PALETTE.fireplaceGlow,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    const heatEdgeGeo = this.scope.trackGeometry(new THREE.RingGeometry(0.42, 0.48, 4).rotateX(-Math.PI / 2).rotateY(Math.PI / 4));
    const packedMat =
      level.atmosphere === 'hearth'
        ? vault.materials.tilePacked
        : this.scope.trackMaterial(
            new THREE.MeshStandardMaterial({
              map: vault.textures.boardWood,
              color:
                level.atmosphere === 'blizzard'
                  ? 0x3b678f
                  : level.atmosphere === 'siege'
                    ? 0x563969
                    : 0x2d6270,
              roughness: 0.76,
              metalness: 0.06,
            })
          );

    for (let r = 0; r < BOARD_ROWS; r++) {
      const rowArr: TileVisual[] = [];
      for (let c = 0; c < BOARD_COLS; c++) {
        const wx = c + 0.5 - BOARD_HALF_W;
        const wz = r + 0.5 - BOARD_HALF_D;

        const base = new THREE.Mesh(
          vault.geometries.tileBase,
          c === 0 ? vault.materials.tileBurrow : packedMat
        );
        base.position.set(wx, -0.04, wz);
        base.receiveShadow = true;
        this.scene.add(base);

        const snowMound = new THREE.Mesh(vault.geometries.snowMound, vault.materials.snow);
        snowMound.position.set(wx, 0, wz);
        snowMound.receiveShadow = true;
        snowMound.castShadow = true;
        this.scene.add(snowMound);

        const puddle = new THREE.Mesh(vault.geometries.puddleDisc, vault.materials.puddle);
        puddle.position.set(wx, 0.012, wz);
        puddle.visible = false;
        this.scene.add(puddle);

        const ice = new THREE.Mesh(vault.geometries.iceSlab, vault.materials.ice);
        ice.position.set(wx, 0.02, wz);
        ice.receiveShadow = true;
        ice.visible = false;
        this.scene.add(ice);

        const heatEdge = new THREE.Mesh(heatEdgeGeo, heatEdgeMat);
        heatEdge.position.set(wx, 0.016, wz);
        heatEdge.visible = false;
        this.scene.add(heatEdge);

        rowArr.push({ snowMound, puddle, ice, heatEdge });
      }
      this.tileGrid.push(rowArr);
    }

    // Keyboard grid cursor
    this.cursorMesh = new THREE.Mesh(
      this.scope.trackGeometry(new THREE.RingGeometry(0.43, 0.49, 4).rotateX(-Math.PI / 2).rotateY(Math.PI / 4)),
      this.scope.trackMaterial(new THREE.MeshBasicMaterial({ color: PALETTE.gold }))
    );
    this.cursorMesh.position.y = 0.045;
    this.cursorMesh.visible = false;
    this.scene.add(this.cursorMesh);

    // 5 burrow spawn warning cones
    const alertMat = this.scope.trackMaterial(new THREE.MeshBasicMaterial({ color: PALETTE.crimsonBright }));
    for (let r = 0; r < BOARD_ROWS; r++) {
      const cone = new THREE.Mesh(vault.geometries.coneUnit, alertMat);
      cone.rotation.z = -Math.PI / 2;
      cone.scale.set(0.14, 0.28, 0.14);
      cone.position.set(-BOARD_HALF_W - 0.15, 0.45, r + 0.5 - BOARD_HALF_D);
      cone.visible = false;
      this.scene.add(cone);
      this.alertMeshes.push(cone);
    }

    this.diorama.terrikonTarget.userData = { kind: 'terrikon' };
    this.diorama.terrikonTarget.traverse((ch) => {
      ch.userData = { kind: 'terrikon' };
    });
    this.interactiveTargets.push(this.diorama.terrikonTarget);
  }

  private setupLights(level: LevelConfig): void {
    const hemiSky =
      level.atmosphere === 'blizzard'
        ? 0x9cd8ff
        : level.atmosphere === 'siege'
          ? 0xb88ce6
          : level.atmosphere === 'survival'
            ? 0x8ef5d4
            : 0xbfe6ff;
    const hemi = new THREE.HemisphereLight(hemiSky, 0x422b20, 1.15);
    this.scene.add(hemi);

    // Strictly ONE shadow-casting DirectionalLight fitted closely to the 9x5 table
    const sunColor =
      level.atmosphere === 'blizzard'
        ? 0xdceeff
        : level.atmosphere === 'siege'
          ? 0xf2cce6
          : 0xfff1d6;
    const sun = new THREE.DirectionalLight(sunColor, level.atmosphere === 'siege' ? 1.85 : 2.05);
    sun.position.set(5.2, 11.2, 6.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -6.2;
    sun.shadow.camera.right = 6.2;
    sun.shadow.camera.top = 4.6;
    sun.shadow.camera.bottom = -4.6;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 25;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    this.scope.onDispose(() => {
      sun.shadow?.dispose();
      sun.dispose();
      hemi.dispose();
    });
  }

  getInteractiveTargets(): THREE.Object3D[] {
    return this.interactiveTargets;
  }

  sync(
    snap: SimViewSnapshot,
    events: SimEvent[],
    rawDtSec: number,
    raycaster: BoardRaycaster,
    hoverCell: { col: number; row: number } | null
  ): void {
    this.elapsedSec += rawDtSec;
    this.diorama.updateAnimations(this.elapsedSec);

    // 1. Handle SimEvents for VFX / Trauma / Pops
    for (const ev of events) {
      if (ev.type === 'burst') {
        this.vfx.emitBurst(ev.colF, ev.rowF, ev.particle, ev.count, ev.speed);
      } else if (ev.type === 'impact') {
        const trauma = ev.tier === 'large' ? 0.65 : ev.tier === 'medium' ? 0.34 : 0.14;
        const count = ev.tier === 'large' ? 18 : ev.tier === 'medium' ? 9 : 4;
        const spd = ev.tier === 'large' ? 2.1 : ev.tier === 'medium' ? 1.5 : 1.0;
        this.vfx.addTrauma(trauma);
        this.vfx.emitBurst(ev.colF, ev.rowF, ev.particle, count, spd);
      } else if (ev.type === 'pop_entity') {
        this.vfx.triggerPop(ev.entityId);
      }
    }

    // 2. Sync tile surface states only when dirtyEpoch advances
    if (snap.tileDirtyEpoch !== this.lastTileEpoch) {
      this.lastTileEpoch = snap.tileDirtyEpoch;
      for (let r = 0; r < BOARD_ROWS; r++) {
        for (let c = 0; c < BOARD_COLS; c++) {
          const tile = snap.tiles[r][c];
          const vis = this.tileGrid[r][c];
          if (tile.state === 'snow' && tile.snowAmount > 8) {
            const norm = Math.max(0.2, tile.snowAmount / 100);
            vis.snowMound.visible = true;
            vis.snowMound.scale.set(0.86 + norm * 0.14, 0.35 + norm * 0.8, 0.86 + norm * 0.14);
            vis.puddle.visible = false;
            vis.ice.visible = false;
          } else {
            vis.snowMound.visible = false;
            vis.puddle.visible = tile.state === 'puddle';
            vis.ice.visible = tile.state === 'ice';
          }
          vis.heatEdge.visible = tile.baseHeat + tile.dynamicHeat >= 0.65;
        }
      }
    }

    // 3. Tree ornaments HP
    const treeRatio = snap.treeHp / Math.max(1, snap.maxTreeHp);
    if (Math.abs(treeRatio - this.lastTreeRatio) > 0.01) {
      this.lastTreeRatio = treeRatio;
      this.diorama.updateTreeHp(treeRatio);
    }

    // 4. Sync Towers
    const activeTowerIds = new Set<number>();
    for (const t of snap.towers) {
      activeTowerIds.add(t.id);
      let handle = this.towerViews.get(t.id);
      if (!handle) {
        handle = buildTowerMesh(t.kind, this.vault, this.unitMats);
        handle.group.position.set(t.col + 0.5 - BOARD_HALF_W, 0, t.row + 0.5 - BOARD_HALF_D);
        this.scene.add(handle.group);
        this.towerViews.set(t.id, handle);
      }

      const pop = this.vfx.getPopScale(t.id, rawDtSec);
      handle.bodyGroup.scale.set(pop.sx, pop.sy, pop.sx);
      handle.bodyGroup.position.x = t.recoilOffset;

      if (handle.jawMesh) {
        handle.jawMesh.position.y = t.jawSnapSec > 0 ? 0.58 : 0.63;
      } else if (t.kind === 'nutcracker') {
        handle.bodyGroup.rotation.z = t.jawSnapSec > 0 ? 0.08 : 0;
      }
      if (t.hasMinerHelmet !== handle.lastHelmet) {
        handle.lastHelmet = t.hasMinerHelmet;
        if (handle.shakoGroup) handle.shakoGroup.visible = !t.hasMinerHelmet;
        if (handle.helmetGroup) handle.helmetGroup.visible = t.hasMinerHelmet;
      }

      const kurt = t.kurtShieldSec > 0;
      if (kurt !== handle.lastKurt) {
        handle.lastKurt = kurt;
        handle.kurtRing.visible = kurt;
      }

      if (t.tier !== handle.lastTier) {
        handle.lastTier = t.tier;
        handle.tierStars.children.forEach((star, i) => {
          star.visible = i < t.tier;
        });
      }

      const hpRatio = Math.max(0.02, Math.min(1, t.snowHp / t.maxSnowHp));
      if (Math.abs(hpRatio - handle.lastHpRatio) > 0.01) {
        handle.lastHpRatio = hpRatio;
        handle.hpFill.scale.x = 0.58 * hpRatio;
        handle.hpFill.material = kurt
          ? this.unitMats.hpIce
          : hpRatio > 0.5
            ? this.unitMats.hpGreen
            : hpRatio > 0.25
              ? this.unitMats.hpGold
              : this.unitMats.hpRed;
      }
    }
    for (const [id, handle] of this.towerViews) {
      if (!activeTowerIds.has(id)) {
        this.scene.remove(handle.group);
        this.towerViews.delete(id);
      }
    }

    // 5. Sync Enemies
    const activeEnemyIds = new Set<number>();
    for (const e of snap.enemies) {
      activeEnemyIds.add(e.id);
      let handle = this.enemyViews.get(e.id);
      if (!handle) {
        handle = buildEnemyMesh(e.kind, this.vault, this.unitMats);
        this.scene.add(handle.group);
        this.enemyViews.set(e.id, handle);
      }

      const pop = this.vfx.getPopScale(e.id, rawDtSec);
      handle.group.position.set(colToWorldX(e.colF), 0, e.row + 0.5 - BOARD_HALF_D);
      handle.bodyGroup.scale.set(pop.sx, pop.sy, pop.sx);
      handle.bodyGroup.position.y = Math.abs(Math.sin(e.wobblePhase)) * 0.04;
      handle.bodyGroup.rotation.z =
        e.onIce && e.kind !== 'skater' ? Math.sin(e.wobblePhase) * 0.14 : 0;

      const chilled = e.chillSec > 0;
      if (chilled !== handle.lastChilled) {
        handle.lastChilled = chilled;
        handle.chillRing.visible = chilled;
      }

      const candleOut = e.candleOutSec > 0;
      if (handle.flameMesh && candleOut !== handle.lastCandleOut) {
        handle.lastCandleOut = candleOut;
        handle.flameMesh.visible = !candleOut;
      }

      const hpRatio = Math.max(0.02, Math.min(1, e.hp / e.maxHp));
      if (Math.abs(hpRatio - handle.lastHpRatio) > 0.01) {
        handle.lastHpRatio = hpRatio;
        const baseW = e.kind === 'boss' ? 0.74 : 0.48;
        handle.hpFill.scale.x = baseW * hpRatio;
      }
    }
    for (const [id, handle] of this.enemyViews) {
      if (!activeEnemyIds.has(id)) {
        this.scene.remove(handle.group);
        this.enemyViews.delete(id);
      }
    }

    // 6. Sync Shots
    const activeShotIds = new Set<number>();
    for (const s of snap.shots) {
      activeShotIds.add(s.id);
      let mesh = this.shotViews.get(s.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          this.vault.geometries.sphere,
          s.kind === 'frost' ? this.vault.materials.frostOrb : this.vault.materials.walnut
        );
        mesh.scale.setScalar(s.kind === 'frost' ? 0.7 : 0.52);
        mesh.castShadow = true;
        this.scene.add(mesh);
        this.shotViews.set(s.id, mesh);
      }
      mesh.position.set(colToWorldX(s.colF), 0.42, s.row + 0.5 - BOARD_HALF_D);
      mesh.rotation.z += rawDtSec * 8;
    }
    for (const [id, mesh] of this.shotViews) {
      if (!activeShotIds.has(id)) {
        this.scene.remove(mesh);
        this.shotViews.delete(id);
      }
    }

    // 7. Sync Rolling Snowballs
    const activeBallIds = new Set<number>();
    for (const b of snap.snowballs) {
      activeBallIds.add(b.id);
      let mesh = this.snowballViews.get(b.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          this.vault.geometries.sphere,
          b.isKurtShot ? this.vault.materials.gold : this.vault.materials.snow
        );
        mesh.castShadow = true;
        this.scene.add(mesh);
        this.snowballViews.set(b.id, mesh);
      }
      const radiusScale = 0.8 + b.size * 0.42;
      mesh.scale.setScalar(radiusScale);
      mesh.position.set(colToWorldX(b.colF), 0.16 * radiusScale, b.row + 0.5 - BOARD_HALF_D);
      mesh.rotation.z = -b.rotation;
    }
    for (const [id, mesh] of this.snowballViews) {
      if (!activeBallIds.has(id)) {
        this.scene.remove(mesh);
        this.snowballViews.delete(id);
      }
    }

    // 8. Sync Karaganda Collectible Drops
    const activeDropIds = new Set<number>();
    for (const d of snap.drops) {
      activeDropIds.add(d.id);
      let g = this.dropViews.get(d.id);
      if (!g) {
        g = buildDropMesh(d.kind, this.vault);
        g.userData = { kind: 'drop', id: d.id };
        g.traverse((ch) => {
          ch.userData = { kind: 'drop', id: d.id };
        });
        this.scene.add(g);
        this.dropViews.set(d.id, g);
        this.interactiveTargets.push(g);
      }
      g.position.set(colToWorldX(d.colF), 0.32 + Math.sin(this.elapsedSec * 4.5 + d.id) * 0.06, rowToWorldZ(d.rowF));
      g.rotation.y = this.elapsedSec * 2.1;
    }
    for (const [id, g] of this.dropViews) {
      if (!activeDropIds.has(id)) {
        this.scene.remove(g);
        this.dropViews.delete(id);
        const idx = this.interactiveTargets.indexOf(g);
        if (idx !== -1) this.interactiveTargets.splice(idx, 1);
      }
    }

    // Keep terrikon / Karaganda souvenir interactive so repeated clicks open the 3D Souvenir Inspector
    if (this.isMenuShowcase && snap.secretUnlocked) {
      // Menu showcase ignores secret state
    }

    // 9. Keyboard cursor + lane alerts + drag visuals
    this.cursorMesh.visible = snap.cursor.visible;
    if (snap.cursor.visible) {
      this.cursorMesh.position.set(
        snap.cursor.col + 0.5 - BOARD_HALF_W,
        0.045,
        snap.cursor.row + 0.5 - BOARD_HALF_D
      );
    }

    const alertRows = new Set(this.cleanPreviewMode ? [] : snap.laneAlerts.map((a) => a.row));
    this.alertMeshes.forEach((m, r) => {
      m.visible = alertRows.has(r);
      if (m.visible) {
        const pulse = 0.85 + Math.sin(this.elapsedSec * 12) * 0.25;
        m.scale.set(0.13 * pulse, 0.26 * pulse, 0.13 * pulse);
      }
    });

    if (!this.cleanPreviewMode) {
      this.vfx.updateDragVisuals(snap.drag, hoverCell, raycaster.isPortrait);
    }
    this.vfx.update(rawDtSec, raycaster, snap.paused);
  }

  dispose(): void {
    this.towerViews.clear();
    this.enemyViews.clear();
    this.shotViews.clear();
    this.snowballViews.clear();
    this.dropViews.clear();
    this.interactiveTargets.length = 0;
    this.scene.clear();
    this.scope.disposeAll();
  }
}
