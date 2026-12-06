import * as THREE from 'three';
import type { BuffKind, EnemyKind, TowerKind } from '../config/balanceConfig.ts';
import { PALETTE } from '../config/boardConfig.ts';
import type { AssetVault } from './AssetVault.ts';
import type { DisposableScope } from './DisposableScope.ts';

export interface TowerMeshHandle {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  jawMesh?: THREE.Mesh;
  shakoGroup?: THREE.Object3D;
  helmetGroup?: THREE.Object3D;
  kurtRing: THREE.Mesh;
  hpFill: THREE.Mesh;
  tierStars: THREE.Group;
  usesGlb: boolean;
  lastHpRatio: number;
  lastTier: number;
  lastHelmet: boolean;
  lastKurt: boolean;
}

export interface EnemyMeshHandle {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  flameMesh?: THREE.Object3D;
  chillRing: THREE.Mesh;
  hpFill: THREE.Mesh;
  lastHpRatio: number;
  lastChilled: boolean;
  lastCandleOut: boolean;
  lastFlash: boolean;
}

export interface SharedUnitMaterials {
  hpBg: THREE.MeshBasicMaterial;
  hpGreen: THREE.MeshBasicMaterial;
  hpGold: THREE.MeshBasicMaterial;
  hpRed: THREE.MeshBasicMaterial;
  hpIce: THREE.MeshBasicMaterial;
  flashWhite: THREE.MeshBasicMaterial;
}

export function createSharedUnitMaterials(scope: DisposableScope): SharedUnitMaterials {
  return {
    hpBg: scope.trackMaterial(new THREE.MeshBasicMaterial({ color: 0x091614 })),
    hpGreen: scope.trackMaterial(new THREE.MeshBasicMaterial({ color: 0x52d681 })),
    hpGold: scope.trackMaterial(new THREE.MeshBasicMaterial({ color: PALETTE.gold })),
    hpRed: scope.trackMaterial(new THREE.MeshBasicMaterial({ color: PALETTE.crimsonBright })),
    hpIce: scope.trackMaterial(new THREE.MeshBasicMaterial({ color: 0x6ce5ff })),
    flashWhite: scope.trackMaterial(new THREE.MeshBasicMaterial({ color: 0xffffff })),
  };
}

export function buildTowerMesh(
  kind: TowerKind,
  vault: AssetVault,
  unitMats: SharedUnitMaterials
): TowerMeshHandle {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const shadow = new THREE.Mesh(vault.geometries.shadowQuad, vault.materials.shadowDecal);
  shadow.position.y = 0.014;
  group.add(shadow);

  let jawMesh: THREE.Mesh | undefined;
  let shakoGroup: THREE.Object3D | undefined;
  let helmetGroup: THREE.Object3D | undefined;
  let usesGlb = false;

  const glbClone = vault.cloneModel(kind);
  if (glbClone) {
    usesGlb = true;
    const facingHolder = new THREE.Group();
    // All GLBs face +Z; towers look left (-X), coal_stove slightly angled toward viewer
    facingHolder.rotation.y = kind === 'coal_stove' ? -Math.PI * 0.34 : -Math.PI / 2;
    facingHolder.add(glbClone);

    if (kind === 'nutcracker') {
      glbClone.traverse((child) => {
        if (child.name.toLowerCase().includes('shako')) {
          shakoGroup = child;
        }
      });
      const helmClone = vault.cloneModel('karaganda_helmet');
      if (helmClone) {
        helmClone.position.set(0, 0.632, 0.012);
        helmClone.visible = false;
        facingHolder.add(helmClone);
        helmetGroup = helmClone;
      }
    }

    bodyGroup.add(facingHolder);
  } else {
    // Procedural fallback if GLB was unavailable
    const plinth = new THREE.Mesh(vault.geometries.cylinderUnit, vault.materials.snow);
    plinth.scale.set(0.36, 0.06, 0.36);
    plinth.position.y = 0.03;
    plinth.receiveShadow = true;
    bodyGroup.add(plinth);

    if (kind === 'nutcracker') {
      const torso = new THREE.Mesh(vault.geometries.nutTorso, vault.materials.crimson);
      torso.position.y = 0.06;
      torso.castShadow = true;
      bodyGroup.add(torso);

      const head = new THREE.Mesh(vault.geometries.nutHead, vault.materials.woodSkin);
      head.position.y = 0.72;
      head.castShadow = true;
      bodyGroup.add(head);

      jawMesh = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.white);
      jawMesh.scale.set(0.08, 0.1, 0.24);
      jawMesh.position.set(-0.14, 0.63, 0);
      bodyGroup.add(jawMesh);

      const shakoWrap = new THREE.Group();
      const shako = new THREE.Mesh(vault.geometries.nutShako, vault.materials.darkCloth);
      shako.position.y = 0.96;
      shakoWrap.add(shako);
      bodyGroup.add(shakoWrap);
      shakoGroup = shakoWrap;

      const helmWrap = new THREE.Group();
      const dome = new THREE.Mesh(vault.geometries.helmetDome, vault.materials.minerOrange);
      dome.position.y = 0.84;
      helmWrap.add(dome);
      helmWrap.visible = false;
      bodyGroup.add(helmWrap);
      helmetGroup = helmWrap;
    } else if (kind === 'snow_cannon') {
      const carriage = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.crimson);
      carriage.scale.set(0.46, 0.2, 0.36);
      carriage.position.y = 0.2;
      bodyGroup.add(carriage);
      const barrel = new THREE.Mesh(vault.geometries.cylinderUnit, vault.materials.cannonBlue);
      barrel.rotation.z = Math.PI / 2 - 0.16;
      barrel.scale.set(0.13, 0.54, 0.13);
      barrel.position.set(-0.08, 0.38, 0);
      bodyGroup.add(barrel);
    } else if (kind === 'barricade') {
      const wall = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.iceWall);
      wall.scale.set(0.44, 0.5, 0.76);
      wall.position.y = 0.28;
      bodyGroup.add(wall);
    } else if (kind === 'coal_stove') {
      const stove = new THREE.Mesh(vault.geometries.stoveBody, vault.materials.coalIron);
      stove.position.y = 0.04;
      bodyGroup.add(stove);
    }
  }

  const kurtRing = new THREE.Mesh(vault.geometries.ring, vault.materials.kurtRing);
  kurtRing.position.y = 0.045;
  kurtRing.visible = false;
  group.add(kurtRing);

  const hpY = kind === 'nutcracker' ? 1.08 : kind === 'coal_stove' ? 0.95 : 0.84;
  const hpBg = new THREE.Mesh(vault.geometries.boxUnit, unitMats.hpBg);
  hpBg.scale.set(0.62, 0.065, 0.05);
  hpBg.position.y = hpY;
  group.add(hpBg);

  const hpFill = new THREE.Mesh(vault.geometries.boxUnit, unitMats.hpIce);
  hpFill.scale.set(0.58, 0.045, 0.06);
  hpFill.position.y = hpY;
  group.add(hpFill);

  const tierStars = new THREE.Group();
  tierStars.position.set(0, hpY + 0.11, 0);
  for (let i = 0; i < 3; i++) {
    const star = new THREE.Mesh(vault.geometries.sphere, vault.materials.gold);
    star.scale.set(0.28, 0.28, 0.28);
    star.position.x = (i - 1) * 0.14;
    star.visible = i === 0;
    tierStars.add(star);
  }
  group.add(tierStars);

  return {
    group,
    bodyGroup,
    jawMesh,
    shakoGroup,
    helmetGroup,
    kurtRing,
    hpFill,
    tierStars,
    usesGlb,
    lastHpRatio: 1,
    lastTier: 1,
    lastHelmet: false,
    lastKurt: false,
  };
}

export function buildEnemyMesh(
  kind: EnemyKind,
  vault: AssetVault,
  unitMats: SharedUnitMaterials
): EnemyMeshHandle {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const scale = kind === 'boss' ? 1.38 : 1.0;

  const shadow = new THREE.Mesh(vault.geometries.shadowQuad, vault.materials.shadowDecal);
  shadow.scale.setScalar(scale * 0.65);
  shadow.position.y = 0.015;
  group.add(shadow);

  let flameMesh: THREE.Object3D | undefined;
  const modelKey = (`mouse_${kind}`) as `mouse_${EnemyKind}`;
  const glbClone = vault.cloneModel(modelKey);

  if (glbClone) {
    const facingHolder = new THREE.Group();
    // Mice face +Z in GLB; rotate +PI/2 so they march left-to-right (+X)
    facingHolder.rotation.y = Math.PI / 2;
    facingHolder.add(glbClone);

    if (kind === 'candle') {
      glbClone.traverse((child) => {
        if (child.name.toLowerCase().includes('candle_flame')) {
          flameMesh = child;
        }
      });
    }

    bodyGroup.add(facingHolder);
  } else {
    const bodyMat =
      kind === 'boss'
        ? vault.materials.mouseBoss
        : kind === 'armored'
          ? vault.materials.mouseArmored
          : kind === 'skater'
            ? vault.materials.mouseSkater
            : kind === 'candle'
              ? vault.materials.mouseCandle
              : vault.materials.mouseGray;
    const body = new THREE.Mesh(vault.geometries.mouseBody, bodyMat);
    body.position.y = 0.22 * scale;
    body.scale.setScalar(scale);
    body.castShadow = true;
    bodyGroup.add(body);

    if (kind === 'candle') {
      const fm = new THREE.Mesh(vault.geometries.coneUnit, vault.materials.ember);
      fm.scale.set(0.065, 0.14, 0.065);
      fm.position.set(-0.04, 0.62, 0);
      bodyGroup.add(fm);
      flameMesh = fm;
    }
  }

  const chillRing = new THREE.Mesh(vault.geometries.ring, vault.materials.chillRing);
  chillRing.scale.setScalar(scale * 0.8);
  chillRing.position.y = 0.03;
  chillRing.visible = false;
  group.add(chillRing);

  const hpW = kind === 'boss' ? 0.78 : 0.48;
  const hpY = kind === 'boss' ? 1.24 : 0.78;
  const hpBg = new THREE.Mesh(vault.geometries.boxUnit, unitMats.hpBg);
  hpBg.scale.set(hpW + 0.04, 0.06, 0.04);
  hpBg.position.y = hpY;
  group.add(hpBg);

  const hpFill = new THREE.Mesh(vault.geometries.boxUnit, kind === 'boss' ? unitMats.hpGold : unitMats.hpRed);
  hpFill.scale.set(hpW, 0.04, 0.05);
  hpFill.position.y = hpY;
  group.add(hpFill);

  return {
    group,
    bodyGroup,
    flameMesh,
    chillRing,
    hpFill,
    lastHpRatio: 1,
    lastChilled: false,
    lastCandleOut: false,
    lastFlash: false,
  };
}

export function buildDropMesh(kind: BuffKind, vault: AssetVault): THREE.Group {
  const g = new THREE.Group();

  // Golden collectible pedestal ring / halo base
  const halo = new THREE.Mesh(vault.geometries.ring, vault.materials.gold);
  halo.scale.setScalar(0.68);
  halo.position.y = 0.02;
  g.add(halo);

  if (kind === 'kurt') {
    const bowl = new THREE.Mesh(vault.geometries.dropBowl, vault.materials.kurtBowl);
    bowl.castShadow = true;
    g.add(bowl);

    const offsets = [
      [0, 0.15, 0],
      [-0.08, 0.13, 0.05],
      [0.08, 0.13, 0.05],
      [-0.05, 0.13, -0.07],
      [0.06, 0.13, -0.06],
      [0, 0.22, 0.01],
    ];
    for (const [x, y, z] of offsets) {
      const ball = new THREE.Mesh(vault.geometries.sphere, vault.materials.white);
      ball.scale.setScalar(0.34);
      ball.position.set(x, y, z);
      ball.castShadow = true;
      g.add(ball);
    }

    const tag = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.gold);
    tag.scale.set(0.08, 0.11, 0.02);
    tag.position.set(0.19, 0.14, 0.15);
    tag.rotation.y = 0.6;
    g.add(tag);
  } else if (kind === 'baursak') {
    const basket = new THREE.Mesh(vault.geometries.dropBowl, vault.materials.baursakBasket);
    basket.scale.set(1.06, 0.9, 1.06);
    basket.castShadow = true;
    g.add(basket);

    const offsets = [
      [0, 0.14, 0],
      [-0.09, 0.13, 0.06],
      [0.09, 0.13, 0.05],
      [-0.05, 0.13, -0.08],
      [0.07, 0.13, -0.07],
      [0, 0.21, 0],
    ];
    for (const [x, y, z] of offsets) {
      const bun = new THREE.Mesh(vault.geometries.sphere, vault.materials.baursakDough);
      bun.scale.set(0.36, 0.28, 0.36);
      bun.position.set(x, y, z);
      bun.castShadow = true;
      const sugar = new THREE.Mesh(vault.geometries.sphere, vault.materials.white);
      sugar.scale.set(0.24, 0.08, 0.24);
      sugar.position.set(x, y + 0.04, z);
      g.add(bun, sugar);
    }

    const tag = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.gold);
    tag.scale.set(0.09, 0.11, 0.02);
    tag.position.set(0.2, 0.13, 0.15);
    tag.rotation.y = 0.6;
    g.add(tag);
  } else if (kind === 'tea') {
    const piala = new THREE.Mesh(vault.geometries.dropBowl, vault.materials.pialaCobalt);
    piala.scale.set(1.02, 1.0, 1.02);
    piala.castShadow = true;
    g.add(piala);

    const rim = new THREE.Mesh(vault.geometries.cylinderUnit, vault.materials.gold);
    rim.scale.set(0.235, 0.02, 0.235);
    rim.position.y = 0.21;
    g.add(rim);

    const liquid = new THREE.Mesh(vault.geometries.cylinderUnit, vault.materials.teaSwirl);
    liquid.scale.set(0.205, 0.02, 0.205);
    liquid.position.y = 0.175;
    g.add(liquid);

    const spoon = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.gold);
    spoon.scale.set(0.03, 0.24, 0.018);
    spoon.position.set(0.11, 0.24, -0.05);
    spoon.rotation.z = -0.45;
    g.add(spoon);

    const tag = new THREE.Mesh(vault.geometries.boxUnit, vault.materials.gold);
    tag.scale.set(0.08, 0.11, 0.02);
    tag.position.set(0.19, 0.14, 0.15);
    tag.rotation.y = 0.6;
    g.add(tag);
  } else {
    // Karaganda glowing anthracite coal cluster with brass belt & gauge
    const core = new THREE.Mesh(vault.geometries.sphere, vault.materials.ember);
    core.scale.set(0.85, 0.85, 0.85);
    core.position.y = 0.19;
    g.add(core);

    const rockOffsets = [
      [0, 0.25, 0, 1.0],
      [-0.08, 0.16, 0.06, 0.85],
      [0.09, 0.16, 0.05, 0.85],
      [0, 0.15, -0.09, 0.85],
      [0.04, 0.1, 0.02, 0.75],
    ];
    for (const [x, y, z, s] of rockOffsets) {
      const chunk = new THREE.Mesh(vault.geometries.dodecaUnit, vault.materials.coalIron);
      chunk.scale.setScalar(s);
      chunk.position.set(x, y, z);
      chunk.rotation.set(x * 4, y * 5, z * 4);
      chunk.castShadow = true;
      g.add(chunk);
    }

    const belt = new THREE.Mesh(vault.geometries.cylinderUnit, vault.materials.gold);
    belt.scale.set(0.21, 0.05, 0.21);
    belt.position.y = 0.17;
    g.add(belt);

    const gauge = new THREE.Mesh(vault.geometries.cylinderUnit, vault.materials.white);
    gauge.rotation.x = Math.PI / 2;
    gauge.scale.set(0.065, 0.03, 0.065);
    gauge.position.set(0.18, 0.18, 0.1);
    gauge.rotation.z = -0.8;
    g.add(gauge);
  }

  return g;
}
