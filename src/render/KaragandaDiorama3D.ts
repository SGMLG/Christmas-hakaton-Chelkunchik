import * as THREE from 'three';
import { BOARD_COLS, BOARD_HALF_D, BOARD_HALF_W, BOARD_ROWS, PALETTE } from '../config/boardConfig.ts';
import type { LevelConfig, MapAtmosphere } from '../config/levelConfigs.ts';
import type { AssetVault } from './AssetVault.ts';
import type { DisposableScope } from './DisposableScope.ts';
import { buildDropMesh } from './EntityFactories3D.ts';

export interface DioramaHandles {
  root: THREE.Group;
  terrikonTarget: THREE.Object3D;
  hearthLight: THREE.PointLight;
  updateTreeHp: (ratio: number) => void;
  updateAnimations: (elapsedSec: number) => void;
}

interface AtmospherePalette {
  wallColor: number;
  floorColor: number;
  tableTint: number;
  trimTint: number;
  moonColor: number;
  skyTop: string;
  skyMid: string;
  skyLow: string;
  bulbColors: number[];
}

interface HeatSourceRefs {
  flameCone1: THREE.Mesh | null;
  flameCone2: THREE.Mesh | null;
  brazierFlame: THREE.Mesh | null;
  brazierLight: THREE.PointLight | null;
  hearthLight: THREE.PointLight;
  souvenirWorldPos: THREE.Vector3;
  souvenirRotY: number;
}

function getAtmospherePalette(atmo: MapAtmosphere): AtmospherePalette {
  switch (atmo) {
    case 'blizzard':
      return {
        wallColor: 0x10273d,
        floorColor: 0x071422,
        tableTint: 0x8fb0c9,
        trimTint: 0xd9e9f5,
        moonColor: 0xe6f6ff,
        skyTop: '#061933',
        skyMid: '#123e6e',
        skyLow: '#2b679c',
        bulbColors: [0x7ad7f0, 0xffffff, 0x52d681, 0xa8e8ff],
      };
    case 'siege':
      return {
        wallColor: 0x1b0c24,
        floorColor: 0x110717,
        tableTint: 0x735268,
        trimTint: 0xe5be64,
        moonColor: 0xf2cb6c,
        skyTop: '#12071b',
        skyMid: '#2c133b',
        skyLow: '#511c37',
        bulbColors: [0xe64a4a, 0xf0c14b, 0xc864ff, 0xf0c14b],
      };
    case 'survival':
      return {
        wallColor: 0x071d24,
        floorColor: 0x05151b,
        tableTint: 0x8daab5,
        trimTint: 0xd7e7ef,
        moonColor: 0xe6f6ff,
        skyTop: '#04101d',
        skyMid: '#0a2d3d',
        skyLow: '#174057',
        bulbColors: [0x58f2b8, 0xffffff, 0x7ad7f0, 0xb886ff],
      };
    default:
      return {
        wallColor: 0x0d261e,
        floorColor: 0x0b1613,
        tableTint: 0xffffff,
        trimTint: 0xffffff,
        moonColor: PALETTE.gold,
        skyTop: '#061124',
        skyMid: '#0e2445',
        skyLow: '#1e3963',
        bulbColors: [0xe64a4a, 0xf0c14b, 0x52d681, 0x7ad7f0],
      };
  }
}

function createWindowSkyTexture(atmo: MapAtmosphere, scope: DisposableScope): THREE.CanvasTexture {
  const pal = getAtmospherePalette(atmo);
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(0.6, pal.skyMid);
  skyGrad.addColorStop(1, pal.skyLow);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 110; i++) {
    const sx = ((i * 179 + 41) % 1004) + 10;
    const sy = ((i * 97 + 19) % 270) + 10;
    const r = i % 3 === 0 ? 2.6 : 1.5;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(245, 218, 150, 0.88)' : 'rgba(235, 248, 255, 0.82)';
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  if (atmo === 'blizzard') {
    ctx.strokeStyle = 'rgba(185, 234, 255, 0.28)';
    ctx.lineWidth = 3.6;
    for (let i = 0; i < 36; i++) {
      const x = (i * 59) % 1024;
      const y = (i * 43) % 350;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 88, y + 20, x + 180, y + 52);
      ctx.stroke();
    }
  } else if (atmo === 'siege') {
    for (let i = 0; i < 14; i++) {
      const cx = i * 82 + 24;
      const cy = 76 + (i % 3) * 48;
      const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 112);
      g.addColorStop(0, i % 2 === 0 ? 'rgba(150, 44, 98, 0.46)' : 'rgba(78, 36, 108, 0.54)');
      g.addColorStop(1, 'rgba(20, 8, 29, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 112, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (atmo === 'survival') {
    // Silky emerald-teal and violet Aurora Borealis bands centered across visible horizon
    const auroras = [
      { y: 132, c1: 'rgba(42, 245, 168, 0.62)', c2: 'rgba(130, 86, 255, 0.34)' },
      { y: 204, c1: 'rgba(84, 235, 255, 0.54)', c2: 'rgba(182, 74, 245, 0.34)' },
    ];
    for (const a of auroras) {
      const grad = ctx.createLinearGradient(0, a.y - 92, 0, a.y + 92);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.45, a.c1);
      grad.addColorStop(0.78, a.c2);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, a.y);
      for (let x = 0; x <= 1024; x += 32) {
        ctx.lineTo(x, a.y + Math.sin(x * 0.012 + a.y * 0.05) * 34);
      }
      ctx.lineTo(1024, a.y + 96);
      ctx.lineTo(0, a.y + 96);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  scope.onDispose(() => tex.dispose());
  return tex;
}

function createParlorRugTexture(scope: DisposableScope): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5c141c';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#d4a346';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 232, 168);
  ctx.strokeStyle = '#8b242c';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 208, 144);
  ctx.strokeStyle = 'rgba(236, 196, 102, 0.45)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const cx = 56 + i * 48;
    ctx.beginPath();
    ctx.moveTo(cx, 70);
    ctx.lineTo(cx + 18, 96);
    ctx.lineTo(cx, 122);
    ctx.lineTo(cx - 18, 96);
    ctx.closePath();
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  scope.onDispose(() => tex.dispose());
  return tex;
}

function buildTableAndFrame(
  root: THREE.Group,
  atmo: MapAtmosphere,
  vault: AssetVault,
  scope: DisposableScope
): THREE.Material {
  const pal = getAtmospherePalette(atmo);
  const frameMat = scope.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: atmo === 'blizzard' ? 0x5c7185 : atmo === 'siege' ? 0x3b2420 : PALETTE.woodWarm,
      roughness: atmo === 'blizzard' ? 0.62 : 0.76,
    })
  );

  const tableMat = scope.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: vault.textures.wood,
      color: pal.tableTint,
      roughness: atmo === 'blizzard' ? 0.58 : 0.72,
      metalness: 0.08,
    })
  );
  const trimMat = scope.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: vault.textures.oyu,
      color: pal.trimTint,
      roughness: 0.44,
      metalness: 0.36,
    })
  );
  const boardColor =
    atmo === 'blizzard' ? 0x3b678f : atmo === 'siege' ? 0x563969 : atmo === 'survival' ? 0x2d6270 : 0x2d6858;
  const boardMat = scope.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: vault.textures.boardWood,
      color: boardColor,
      roughness: 0.76,
      metalness: 0.06,
    })
  );

  // Extended tabletop supports left portals AND the centered Christmas Tree strictly past col 9 (+4.5)
  const table = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(13.3, 0.42, 6.5)), tableMat);
  table.position.set(0.65, -0.27, 0);
  table.receiveShadow = true;
  root.add(table);

  // Stone hearth plinth flush along left table edge supporting fireplace and brazier cleanly
  const plinth = new THREE.Mesh(
    scope.trackGeometry(new THREE.BoxGeometry(1.65, 0.38, 6.2)),
    vault.materials.stoneMasonry
  );
  plinth.position.set(-BOARD_HALF_W - 1.32, -0.29, 0);
  plinth.receiveShadow = true;
  root.add(plinth);

  const boardBase = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(9.2, 0.08, 5.2)), boardMat);
  boardBase.position.set(0, -0.055, 0);
  boardBase.receiveShadow = true;
  root.add(boardBase);

  const frameTop = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(9.72, 0.1, 0.26)), trimMat);
  frameTop.position.set(0, -0.01, -BOARD_HALF_D - 0.13);
  const frameBot = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(9.72, 0.1, 0.26)), trimMat);
  frameBot.position.set(0, -0.01, BOARD_HALF_D + 0.13);
  const frameLeft = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.26, 0.1, 5.2)), trimMat);
  frameLeft.position.set(-BOARD_HALF_W - 0.13, -0.01, 0);
  const frameRight = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.26, 0.1, 5.2)), trimMat);
  frameRight.position.set(BOARD_HALF_W + 0.13, -0.01, 0);
  [frameTop, frameBot, frameLeft, frameRight].forEach((m) => {
    m.receiveShadow = true;
    root.add(m);
  });

  const roomFloor = new THREE.Mesh(
    scope.trackGeometry(new THREE.PlaneGeometry(38, 28)),
    scope.trackMaterial(new THREE.MeshStandardMaterial({ color: pal.floorColor, roughness: 0.92 }))
  );
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.y = -0.48;
  root.add(roomFloor);

  if (atmo === 'hearth') {
    const rugTex = createParlorRugTexture(scope);
    const rug = new THREE.Mesh(
      scope.trackGeometry(new THREE.PlaneGeometry(15.6, 9.4)),
      scope.trackMaterial(new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.94 }))
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0.45, -0.472, 0.25);
    root.add(rug);
  }

  // Crisp frost ledge along rear perimeter for cold maps (never overlapping tiles)
  if (atmo === 'blizzard' || atmo === 'survival') {
    const snowEdge = new THREE.Mesh(
      scope.trackGeometry(new THREE.BoxGeometry(10.4, 0.06, 0.34)),
      vault.materials.snow
    );
    snowEdge.position.set(0.1, -0.04, -BOARD_HALF_D - 0.56);
    snowEdge.receiveShadow = true;
    root.add(snowEdge);
  }

  return frameMat;
}

function buildLanePortals(
  root: THREE.Group,
  atmo: MapAtmosphere,
  frameMat: THREE.Material,
  vault: AssetVault,
  scope: DisposableScope
): void {
  const archVoidMat = scope.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x0c0608, roughness: 0.95 }));
  const portalMat =
    atmo === 'siege' || atmo === 'blizzard' || atmo === 'survival' ? vault.materials.stoneMasonry : frameMat;
  const snowDomeGeo = scope.trackGeometry(
    new THREE.SphereGeometry(0.36, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)
  );
  const archRimGeo = scope.trackGeometry(new THREE.TorusGeometry(0.23, 0.056, 8, 14, Math.PI));
  const holeBoxGeo = scope.trackGeometry(new THREE.CylinderGeometry(0.19, 0.19, 0.32, 12));
  const frostTrimGeo = scope.trackGeometry(new THREE.TorusGeometry(0.26, 0.024, 6, 12, Math.PI));
  const keystoneGeo = scope.trackGeometry(new THREE.BoxGeometry(0.1, 0.1, 0.14));

  for (let r = 0; r < BOARD_ROWS; r++) {
    const z = r + 0.5 - BOARD_HALF_D;
    const bx = -BOARD_HALF_W - 0.32;

    const snowMound = new THREE.Mesh(snowDomeGeo, vault.materials.snow);
    snowMound.scale.set(0.76, 0.92, 0.88);
    snowMound.position.set(bx - 0.05, 0.0, z);
    snowMound.castShadow = true;
    snowMound.receiveShadow = true;

    const archRim = new THREE.Mesh(archRimGeo, portalMat);
    archRim.rotation.y = Math.PI / 2;
    archRim.position.set(bx + 0.16, 0.02, z);
    archRim.castShadow = true;

    const hole = new THREE.Mesh(holeBoxGeo, archVoidMat);
    hole.rotation.z = Math.PI / 2;
    hole.position.set(bx + 0.1, 0.15, z);

    root.add(snowMound, archRim, hole);

    if (atmo === 'blizzard') {
      const frostRim = new THREE.Mesh(frostTrimGeo, vault.materials.iceWall);
      frostRim.rotation.y = Math.PI / 2;
      frostRim.position.set(bx + 0.18, 0.03, z);
      root.add(frostRim);
    } else if (atmo === 'siege') {
      const keystone = new THREE.Mesh(keystoneGeo, vault.materials.gold);
      keystone.position.set(bx + 0.18, 0.27, z);
      root.add(keystone);
    }
  }
}

function buildFloorHeatGrate(
  root: THREE.Group,
  col: number,
  row: number,
  atmo: MapAtmosphere,
  vault: AssetVault,
  scope: DisposableScope
): void {
  const wx = col + 0.5 - BOARD_HALF_W;
  const wz = row + 0.5 - BOARD_HALF_D;
  const g = new THREE.Group();
  g.position.set(wx, 0.002, wz);

  const brassMat = vault.materials.gold;
  const emberBed = new THREE.Mesh(
    scope.trackGeometry(new THREE.BoxGeometry(0.66, 0.008, 0.66)),
    vault.materials.ember
  );
  emberBed.position.y = 0.004;

  if (atmo === 'survival') {
    const outerRing = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.43, 0.44, 0.014, 24, 1, true)),
      brassMat
    );
    outerRing.position.y = 0.007;
    const flatRim = new THREE.Mesh(
      scope.trackGeometry(new THREE.RingGeometry(0.35, 0.43, 24).rotateX(-Math.PI / 2)),
      brassMat
    );
    flatRim.position.y = 0.016;
    const innerEmber = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.34, 0.34, 0.008, 24)),
      vault.materials.ember
    );
    innerEmber.position.y = 0.005;
    const hub = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.11, 0.11, 0.017, 12)),
      vault.materials.coalIron
    );
    hub.position.y = 0.009;
    const spokeGeo = scope.trackGeometry(new THREE.BoxGeometry(0.7, 0.014, 0.048));
    for (let s = 0; s < 4; s++) {
      const spoke = new THREE.Mesh(spokeGeo, vault.materials.coalIron);
      spoke.rotation.y = (s * Math.PI) / 4;
      spoke.position.y = 0.011;
      g.add(spoke);
    }
    g.add(innerEmber, outerRing, flatRim, hub);
  } else {
    const frameGeoX = scope.trackGeometry(new THREE.BoxGeometry(0.84, 0.016, 0.075));
    const frameGeoZ = scope.trackGeometry(new THREE.BoxGeometry(0.075, 0.016, 0.84));
    const topF = new THREE.Mesh(frameGeoX, brassMat);
    topF.position.set(0, 0.008, -0.38);
    const botF = new THREE.Mesh(frameGeoX, brassMat);
    botF.position.set(0, 0.008, 0.38);
    const leftF = new THREE.Mesh(frameGeoZ, brassMat);
    leftF.position.set(-0.38, 0.008, 0);
    const rightF = new THREE.Mesh(frameGeoZ, brassMat);
    rightF.position.set(0.38, 0.008, 0);

    const barGeo = scope.trackGeometry(new THREE.BoxGeometry(0.045, 0.014, 0.72));
    for (let b = -2; b <= 2; b++) {
      const bar = new THREE.Mesh(barGeo, vault.materials.coalIron);
      bar.position.set(b * 0.135, 0.01, 0);
      g.add(bar);
    }
    g.add(emberBed, topF, botF, leftF, rightF);
  }

  const grateLight = new THREE.PointLight(0xff8e36, 0.9, 3.0, 1.8);
  grateLight.position.set(wx, 0.34, wz);
  root.add(g, grateLight);
}

function buildHeatSources(
  root: THREE.Group,
  level: LevelConfig,
  atmo: MapAtmosphere,
  frameMat: THREE.Material,
  vault: AssetVault,
  scope: DisposableScope
): HeatSourceRefs {
  const archVoidMat = scope.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x0c0608, roughness: 0.95 }));
  const fireplaceGroup = new THREE.Group();
  const isAct1 = atmo === 'hearth';
  fireplaceGroup.position.set(-BOARD_HALF_W - 1.24, 0, isAct1 ? 1.54 : 1.98);
  fireplaceGroup.rotation.y = isAct1 ? 0.24 : 0.28;
  fireplaceGroup.scale.setScalar(0.88);
  root.add(fireplaceGroup);

  let flameCone1: THREE.Mesh | null = null;
  let flameCone2: THREE.Mesh | null = null;
  const fireplaceModel = vault.cloneModel('fireplace');
  if (fireplaceModel) {
    fireplaceModel.rotation.y = Math.PI / 2;
    fireplaceModel.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    fireplaceGroup.add(fireplaceModel);
  } else {
    const stoneBase = new THREE.Mesh(
      scope.trackGeometry(new THREE.BoxGeometry(0.72, 0.12, 1.95)),
      vault.materials.stoneMasonry
    );
    stoneBase.position.y = 0.06;
    const stoneBody = new THREE.Mesh(
      scope.trackGeometry(new THREE.BoxGeometry(0.6, 1.1, 1.78)),
      vault.materials.stoneMasonry
    );
    stoneBody.position.y = 0.62;
    stoneBody.castShadow = true;
    const stoneChimney = new THREE.Mesh(
      scope.trackGeometry(new THREE.BoxGeometry(0.5, 0.88, 1.1)),
      vault.materials.stoneMasonry
    );
    stoneChimney.position.set(-0.04, 1.56, 0);
    const fireboxBack = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.28, 0.6, 1.0)), archVoidMat);
    fireboxBack.position.set(0.22, 0.36, 0);
    const mantelBeam = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.74, 0.11, 1.96)), frameMat);
    mantelBeam.position.set(0.05, 1.14, 0);
    flameCone1 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.15, 0.4, 8)), vault.materials.ember);
    flameCone1.position.set(0.25, 0.4, -0.16);
    flameCone2 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.17, 0.46, 8)), vault.materials.ember);
    flameCone2.position.set(0.25, 0.44, 0.14);
    fireplaceGroup.add(stoneBase, stoneBody, stoneChimney, fireboxBack, mantelBeam, flameCone1, flameCone2);
  }

  if (atmo === 'survival') {
    // Sculpted soft snow pillow perched strictly on the rear stone chimney crown
    const snowCap = new THREE.Mesh(
      scope.trackGeometry(new THREE.SphereGeometry(0.48, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      vault.materials.snow
    );
    snowCap.scale.set(0.78, 0.34, 1.12);
    snowCap.position.set(-0.22, 1.98, 0);
    fireplaceGroup.add(snowCap);
  }

  // Compute exact world position tucked onto the upper/north side of the fireplace mantel shelf
  fireplaceGroup.updateMatrixWorld(true);
  const souvenirWorldPos = fireplaceGroup.localToWorld(new THREE.Vector3(0.08, 1.24, -0.46));

  const hearthColor = atmo === 'siege' ? 0xff6224 : 0xff8533;
  const hearthLight = new THREE.PointLight(hearthColor, 2.3, 7.6, 1.55);
  hearthLight.position.set(-BOARD_HALF_W + 0.1, 0.9, isAct1 ? 1.44 : 1.88);
  root.add(hearthLight);

  let brazierFlame: THREE.Mesh | null = null;
  let brazierLight: THREE.PointLight | null = null;
  if (atmo === 'siege') {
    const bzGroup = new THREE.Group();
    bzGroup.position.set(-BOARD_HALF_W - 1.24, 0, -2.02);
    const bzBase = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.42, 0.52, 0.24, 12)),
      vault.materials.stoneMasonry
    );
    bzBase.position.y = 0.12;
    const bzBowl = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.38, 0.25, 0.28, 12)),
      vault.materials.coalIron
    );
    bzBowl.position.y = 0.36;
    const bzEmber = new THREE.Mesh(scope.trackGeometry(new THREE.SphereGeometry(0.24, 10, 8)), vault.materials.ember);
    bzEmber.scale.set(1.1, 0.55, 1.1);
    bzEmber.position.y = 0.48;
    brazierFlame = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.21, 0.52, 8)), vault.materials.ember);
    brazierFlame.position.y = 0.72;
    bzGroup.add(bzBase, bzBowl, bzEmber, brazierFlame);
    root.add(bzGroup);

    brazierLight = new THREE.PointLight(0xff6b24, 2.1, 6.8, 1.55);
    brazierLight.position.set(-BOARD_HALF_W + 0.12, 0.85, -1.96);
    root.add(brazierLight);
  }

  for (const spot of level.heatSpots) {
    if (spot.col > 0) {
      buildFloorHeatGrate(root, spot.col, spot.row, atmo, vault, scope);
    }
  }

  return {
    flameCone1,
    flameCone2,
    brazierFlame,
    brazierLight,
    hearthLight,
    souvenirWorldPos,
    souvenirRotY: fireplaceGroup.rotation.y + Math.PI / 2,
  };
}

function buildKaragandaSkyline(
  root: THREE.Group,
  atmo: MapAtmosphere,
  backdropZ: number,
  scaleMult: number,
  vault: AssetVault,
  scope: DisposableScope
): THREE.Mesh {
  const pal = getAtmospherePalette(atmo);
  const cityMat = scope.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: atmo === 'blizzard' ? 0x1e4063 : atmo === 'siege' ? 0x241736 : 0x162d47,
      roughness: 0.84,
    })
  );
  const sillY = 0.56;
  const lineZ = backdropZ + 0.02;

  // Crescent Moon lowered inside window header height
  const moon = new THREE.Mesh(
    scope.trackGeometry(new THREE.SphereGeometry(0.17 * scaleMult, 12, 10)),
    scope.trackMaterial(new THREE.MeshBasicMaterial({ color: pal.moonColor }))
  );
  moon.position.set(-2.95, 2.02, lineZ);

  const circus = new THREE.Mesh(
    scope.trackGeometry(new THREE.SphereGeometry(0.6 * scaleMult, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    cityMat
  );
  circus.scale.set(1.2, 0.68, 0.16);
  circus.position.set(-1.7, sillY, lineZ);

  const obeliskH = 1.08 * scaleMult;
  const obelisk = new THREE.Mesh(
    scope.trackGeometry(new THREE.ConeGeometry(0.13 * scaleMult, obeliskH, 4)),
    cityMat
  );
  obelisk.scale.z = 0.2;
  obelisk.position.set(0.22, sillY + obeliskH * 0.5, lineZ);

  const h1 = 1.2 * scaleMult;
  const terrikon1 = new THREE.Mesh(
    scope.trackGeometry(new THREE.ConeGeometry(0.8 * scaleMult, h1, 4)),
    cityMat
  );
  terrikon1.rotation.y = Math.PI / 4;
  terrikon1.scale.z = 0.16;
  terrikon1.position.set(2.25, sillY + h1 * 0.5, lineZ);

  const h2 = 1.04 * scaleMult;
  const terrikon2 = new THREE.Mesh(
    scope.trackGeometry(new THREE.ConeGeometry(0.7 * scaleMult, h2, 4)),
    cityMat
  );
  terrikon2.rotation.y = Math.PI / 4;
  terrikon2.scale.z = 0.16;
  terrikon2.position.set(3.15, sillY + h2 * 0.5, lineZ);

  const cap1H = 0.44 * scaleMult;
  const cap1 = new THREE.Mesh(
    scope.trackGeometry(new THREE.ConeGeometry(0.3 * scaleMult, cap1H, 4)),
    vault.materials.snow
  );
  cap1.rotation.y = Math.PI / 4;
  cap1.scale.z = 0.16;
  cap1.position.set(2.25, sillY + h1 - cap1H * 0.5 + 0.02, lineZ + 0.01);

  const cap2H = 0.38 * scaleMult;
  const cap2 = new THREE.Mesh(
    scope.trackGeometry(new THREE.ConeGeometry(0.26 * scaleMult, cap2H, 4)),
    vault.materials.snow
  );
  cap2.rotation.y = Math.PI / 4;
  cap2.scale.z = 0.16;
  cap2.position.set(3.15, sillY + h2 - cap2H * 0.5 + 0.02, lineZ + 0.01);

  const krgBeacon = new THREE.Mesh(
    scope.trackGeometry(new THREE.SphereGeometry(0.09, 10, 8)),
    scope.trackMaterial(new THREE.MeshBasicMaterial({ color: PALETTE.gold }))
  );
  krgBeacon.position.set(2.7, sillY + 0.34, 0.05);

  const skylineGroup = new THREE.Group();
  skylineGroup.position.set(0, 0, lineZ);
  skylineGroup.scale.z = 0.15;
  [moon, circus, obelisk, terrikon1, terrikon2, cap1, cap2, krgBeacon].forEach((m) => {
    m.position.z = 0;
  });
  circus.scale.z = 1.0;
  obelisk.scale.z = 1.0;
  terrikon1.scale.z = 1.0;
  terrikon2.scale.z = 1.0;
  cap1.scale.z = 1.0;
  cap2.scale.z = 1.0;
  krgBeacon.position.z = 0.25;
  skylineGroup.add(moon, circus, obelisk, terrikon1, terrikon2, cap1, cap2, krgBeacon);
  root.add(skylineGroup);
  return krgBeacon;
}

function buildStageBackdrop(
  root: THREE.Group,
  atmo: MapAtmosphere,
  frameMat: THREE.Material,
  vault: AssetVault,
  scope: DisposableScope
): THREE.Mesh {
  const pal = getAtmospherePalette(atmo);
  const skyTex = createWindowSkyTexture(atmo, scope);
  const skyMat = scope.trackMaterial(new THREE.MeshBasicMaterial({ map: skyTex }));
  const wallMat = scope.trackMaterial(new THREE.MeshStandardMaterial({ color: pal.wallColor, roughness: 0.88 }));

  if (atmo === 'blizzard') {
    const parapetMat = vault.materials.stoneMasonry;
    const sillMat = scope.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x3b5369, roughness: 0.65 }));
    const frostGlassMat = scope.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xb8e6ff,
        transparent: true,
        opacity: 0.12,
        roughness: 0.18,
      })
    );

    const centerBay = new THREE.Mesh(scope.trackGeometry(new THREE.PlaneGeometry(7.8, 2.45)), skyMat);
    centerBay.position.set(0, 1.74, -BOARD_HALF_D - 1.24);
    const parapet = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(8.2, 0.62, 0.28)), parapetMat);
    parapet.position.set(0, 0.26, -BOARD_HALF_D - 1.06);
    const header = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(8.2, 0.16, 0.22)), sillMat);
    header.position.set(0, 2.94, -BOARD_HALF_D - 1.05);
    const sill = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(8.2, 0.12, 0.26)), vault.materials.snow);
    sill.position.set(0, 0.58, -BOARD_HALF_D - 1.02);
    const centerGlass = new THREE.Mesh(scope.trackGeometry(new THREE.PlaneGeometry(7.7, 2.3)), frostGlassMat);
    centerGlass.position.set(0, 1.74, -BOARD_HALF_D - 1.02);
    root.add(centerBay, parapet, header, sill, centerGlass);

    for (let m = 0; m < 5; m++) {
      const mullion = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.1, 2.38, 0.12)), sillMat);
      mullion.position.set(-3.8 + m * 1.9, 1.74, -BOARD_HALF_D - 1.02);
      root.add(mullion);
    }

    for (const side of [-1, 1] as const) {
      const wing = new THREE.Group();
      wing.position.set(side * 4.0, 0, -BOARD_HALF_D - 1.06);
      wing.rotation.y = side * -0.52;
      const wSky = new THREE.Mesh(scope.trackGeometry(new THREE.PlaneGeometry(5.0, 2.45)), skyMat);
      wSky.position.set(side * 2.45, 1.74, -0.08);
      const wPara = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(5.1, 0.62, 0.26)), parapetMat);
      wPara.position.set(side * 2.45, 0.26, 0);
      const wHead = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(5.1, 0.16, 0.2)), sillMat);
      wHead.position.set(side * 2.45, 2.94, 0);
      const wPost = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.11, 2.38, 0.12)), sillMat);
      wPost.position.set(side * 2.45, 1.74, 0.04);
      const wSill = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(5.0, 0.11, 0.22)), vault.materials.snow);
      wSill.position.set(side * 2.45, 0.58, 0.04);
      wing.add(wSky, wPara, wHead, wPost, wSill);
      root.add(wing);
    }

    for (let ic = 0; ic < 13; ic++) {
      const ih = 0.18 + ((ic * 37) % 9) * 0.024;
      const icicle = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.048, ih, 6)), vault.materials.ice);
      icicle.rotation.x = Math.PI;
      icicle.position.set(-3.6 + ic * 0.6, 2.86 - ih * 0.5, -BOARD_HALF_D - 0.96);
      root.add(icicle);
    }

    return buildKaragandaSkyline(root, atmo, -BOARD_HALF_D - 1.2, 1.12, vault, scope);
  }

  if (atmo === 'survival') {
    const backdrop = new THREE.Mesh(scope.trackGeometry(new THREE.PlaneGeometry(21.0, 6.2)), skyMat);
    backdrop.position.set(0.2, 2.15, -BOARD_HALF_D - 2.1);
    root.add(backdrop);

    const rail = new THREE.Mesh(
      scope.trackGeometry(new THREE.BoxGeometry(15.6, 0.52, 0.26)),
      vault.materials.stoneMasonry
    );
    rail.position.set(0.4, 0.22, -BOARD_HALF_D - 1.04);
    const railSnow = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(15.7, 0.1, 0.3)), vault.materials.snow);
    railSnow.position.set(0.4, 0.51, -BOARD_HALF_D - 1.04);
    root.add(rail, railSnow);

    const colGeo = scope.trackGeometry(new THREE.BoxGeometry(0.18, 2.9, 0.18));
    for (let i = 0; i < 6; i++) {
      const px = -5.5 + i * 2.3;
      const pillar = new THREE.Mesh(colGeo, frameMat);
      pillar.position.set(px, 1.44, -BOARD_HALF_D - 1.02);
      root.add(pillar);
    }
    const topBeam = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(12.8, 0.15, 0.2)), frameMat);
    topBeam.position.set(0.25, 2.92, -BOARD_HALF_D - 1.02);
    const beamSnow = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(12.9, 0.08, 0.22)), vault.materials.snow);
    beamSnow.position.set(0.25, 3.03, -BOARD_HALF_D - 1.02);
    root.add(topBeam, beamSnow);

    // Layered 3-tier exterior snow-dusted pines outside balustrade corners
    const spruceMat = scope.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x104736, roughness: 0.82 }));
    for (const px of [-6.6, -5.4, 5.8, 7.0]) {
      const zTree = -BOARD_HALF_D - 1.56;
      const trunk = new THREE.Mesh(scope.trackGeometry(new THREE.CylinderGeometry(0.09, 0.13, 0.65, 8)), frameMat);
      trunk.position.set(px, 0.12, zTree);
      const t1 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.64, 0.9, 10)), spruceMat);
      t1.position.set(px, 0.72, zTree);
      const t2 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.5, 0.8, 10)), spruceMat);
      t2.position.set(px, 1.18, zTree);
      const t3 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.36, 0.65, 10)), vault.materials.snow);
      t3.position.set(px, 1.58, zTree);
      root.add(trunk, t1, t2, t3);
    }

    return buildKaragandaSkyline(root, atmo, -BOARD_HALF_D - 1.88, 1.04, vault, scope);
  }

  // Enclosed architectural rooms for Act I ('hearth') & Act III ('siege')
  const rearWall = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(18.8, 5.0, 0.3)), wallMat);
  rearWall.position.set(0.2, 2.0, -BOARD_HALF_D - 1.16);
  rearWall.receiveShadow = true;
  root.add(rearWall);

  const windowW = atmo === 'siege' ? 7.8 : 8.4;
  const windowSky = new THREE.Mesh(scope.trackGeometry(new THREE.PlaneGeometry(windowW, 2.25)), skyMat);
  windowSky.position.set(0, 1.64, -BOARD_HALF_D - 1.0);
  const winFrameBot = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(windowW + 0.3, 0.15, 0.22)), frameMat);
  winFrameBot.position.set(0, 0.48, -BOARD_HALF_D - 0.88);
  const winFrameTop = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(windowW + 0.3, 0.15, 0.18)), frameMat);
  winFrameTop.position.set(0, 2.74, -BOARD_HALF_D - 0.88);
  root.add(windowSky, winFrameBot, winFrameTop);

  for (let m = 0; m < 4; m++) {
    const mx = -windowW * 0.5 + (m * windowW) / 3;
    const mullion = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.11, 2.28, 0.12)), frameMat);
    mullion.position.set(mx, 1.62, -BOARD_HALF_D - 0.88);
    root.add(mullion);
  }

  if (atmo === 'hearth') {
    const wainscot = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(18.5, 0.68, 0.14)), frameMat);
    wainscot.position.set(0.2, 0.1, -BOARD_HALF_D - 0.98);
    root.add(wainscot);

    for (const px of [-5.8, -4.5, 4.5, 5.9]) {
      const pilaster = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.22, 3.3, 0.14)), frameMat);
      pilaster.position.set(px, 1.65, -BOARD_HALF_D - 0.96);
      root.add(pilaster);
    }

    for (const sx of [-5.15, 5.2]) {
      const backplate = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.26, 0.42, 0.08)), frameMat);
      backplate.position.set(sx, 1.84, -BOARD_HALF_D - 0.96);
      const bracket = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.1, 0.2, 0.14)), vault.materials.gold);
      bracket.position.set(sx, 1.76, -BOARD_HALF_D - 0.88);
      const shade = new THREE.Mesh(
        scope.trackGeometry(new THREE.ConeGeometry(0.16, 0.22, 10)),
        scope.trackMaterial(new THREE.MeshBasicMaterial({ color: 0xffe4a8 }))
      );
      shade.position.set(sx, 1.98, -BOARD_HALF_D - 0.82);
      root.add(backplate, bracket, shade);
    }

    // Lush horizontal evergreen swag draped cleanly along top window frame
    const swag = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.1, 0.1, windowW + 0.1, 10)),
      vault.materials.pineWarm
    );
    swag.rotation.z = Math.PI / 2;
    swag.position.set(0, 2.74, -BOARD_HALF_D - 0.78);
    root.add(swag);
  } else {
    // Act III Grand Palace Banquet Hall: fluted stone pilasters & pleated dark burgundy velvet drapes
    const velvetMat = scope.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x691021, roughness: 0.92, metalness: 0.04 })
    );
    for (const cx of [-6.0, -4.35, 4.35, 6.2]) {
      const col = new THREE.Mesh(
        scope.trackGeometry(new THREE.CylinderGeometry(0.2, 0.22, 3.08, 12)),
        vault.materials.stoneMasonry
      );
      col.position.set(cx, 1.54, -BOARD_HALF_D - 0.9);
      const cap = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(0.5, 0.14, 0.42)), vault.materials.gold);
      cap.position.set(cx, 3.12, -BOARD_HALF_D - 0.9);
      root.add(col, cap);
    }
    for (const side of [-1, 1] as const) {
      for (let f = -1; f <= 1; f++) {
        const pleat = new THREE.Mesh(
          scope.trackGeometry(new THREE.CylinderGeometry(0.13, 0.18, 2.48, 10)),
          velvetMat
        );
        pleat.position.set(side * 3.85 + f * 0.18, 1.62, -BOARD_HALF_D - 0.78 + Math.abs(f) * 0.03);
        root.add(pleat);
      }
      const tie = new THREE.Mesh(
        scope.trackGeometry(new THREE.TorusGeometry(0.32, 0.04, 6, 14)),
        vault.materials.gold
      );
      tie.rotation.x = Math.PI / 2;
      tie.position.set(side * 3.85, 1.2, -BOARD_HALF_D - 0.78);
      root.add(tie);
    }
    const valance = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(8.2, 0.34, 0.24)), velvetMat);
    valance.position.set(0, 2.84, -BOARD_HALF_D - 0.76);
    const goldTrim = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(8.24, 0.06, 0.26)), vault.materials.gold);
    goldTrim.position.set(0, 2.66, -BOARD_HALF_D - 0.76);
    root.add(valance, goldTrim);
  }

  const bulbMats = pal.bulbColors.map((c) => scope.trackMaterial(new THREE.MeshBasicMaterial({ color: c })));
  for (let i = 0; i < 15; i++) {
    const bulb = new THREE.Mesh(
      scope.trackGeometry(new THREE.SphereGeometry(0.06, 8, 6)),
      bulbMats[i % bulbMats.length]
    );
    bulb.position.set(-3.6 + i * 0.51, 2.68 + (i % 2) * 0.05, -BOARD_HALF_D - 0.74);
    root.add(bulb);
  }

  return buildKaragandaSkyline(root, atmo, -BOARD_HALF_D - 0.96, 1.0, vault, scope);
}

function buildTerrikonTarget(
  root: THREE.Group,
  souvenirWorldPos: THREE.Vector3,
  souvenirRotY: number,
  vault: AssetVault,
  scope: DisposableScope
): THREE.Group {
  const terrikonTarget = new THREE.Group();
  const hitProxyMat = scope.trackMaterial(
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  const windowTerrikonHit = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(2.2, 1.7, 0.8)), hitProxyMat);
  windowTerrikonHit.position.set(2.8, 1.25, -BOARD_HALF_D - 0.75);

  const souvenirHit = new THREE.Mesh(
    scope.trackGeometry(new THREE.CylinderGeometry(0.42, 0.46, 0.5, 12)),
    hitProxyMat
  );
  souvenirHit.position.set(souvenirWorldPos.x, souvenirWorldPos.y + 0.18, souvenirWorldPos.z);
  terrikonTarget.add(windowTerrikonHit, souvenirHit);

  // Place Karaganda Souvenir tucked neatly onto the fireplace mantel shelf
  const souvenirModel = vault.cloneModel('karaganda_souvenir');
  if (souvenirModel) {
    souvenirModel.scale.setScalar(0.45);
    souvenirModel.rotation.y = souvenirRotY;
    souvenirModel.position.copy(souvenirWorldPos);
    terrikonTarget.add(souvenirModel);
  } else {
    const souvenirBase = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.22, 0.25, 0.06, 14)),
      vault.materials.gold
    );
    souvenirBase.position.copy(souvenirWorldPos);
    terrikonTarget.add(souvenirBase);
  }
  root.add(terrikonTarget);
  return terrikonTarget;
}

function buildChristmasTreeBastion(
  root: THREE.Group,
  atmo: MapAtmosphere,
  frameMat: THREE.Material,
  vault: AssetVault,
  scope: DisposableScope
): { starObj: THREE.Object3D | null; ornaments: THREE.Mesh[] } {
  // Strictly centered along vertical axis (z = 0) AND well clear after all 9 columns (x = +4.5) and frameRight (+4.76)
  const treeX = BOARD_COLS - BOARD_HALF_W + 1.38; // 5.88 (left skirt radius ~1.03 => 4.85 > 4.76)
  const treeGroup = new THREE.Group();
  treeGroup.position.set(treeX, 0, 0);
  root.add(treeGroup);

  if (atmo === 'siege') {
    const dais = new THREE.Mesh(scope.trackGeometry(new THREE.BoxGeometry(2.05, 0.14, 2.15)), frameMat);
    dais.position.y = -0.02;
    const runner = new THREE.Mesh(
      scope.trackGeometry(new THREE.BoxGeometry(1.85, 0.03, 1.95)),
      vault.materials.crimson
    );
    runner.position.y = 0.06;
    treeGroup.add(dais, runner);
  }

  let starObj: THREE.Object3D | null = null;
  const treeModel = vault.cloneModel('christmas_tree');
  if (treeModel) {
    treeModel.rotation.y = -0.25;
    treeModel.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
      if (!starObj && obj.name.toLowerCase().includes('tree_star')) {
        starObj = obj;
      }
    });
    treeGroup.add(treeModel);
    if (!starObj) {
      const fallbackStar = new THREE.Mesh(
        scope.trackGeometry(new THREE.OctahedronGeometry(0.19, 0)),
        vault.materials.gold
      );
      fallbackStar.position.y = 2.86;
      treeGroup.add(fallbackStar);
      starObj = fallbackStar;
    }
  } else {
    const treeSkirt = new THREE.Mesh(
      scope.trackGeometry(new THREE.CylinderGeometry(0.92, 1.04, 0.09, 18)),
      vault.materials.snow
    );
    treeSkirt.position.y = 0.02;
    const trunk = new THREE.Mesh(scope.trackGeometry(new THREE.CylinderGeometry(0.18, 0.23, 0.55, 10)), frameMat);
    trunk.position.y = 0.28;
    const tier1 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.98, 1.05, 14)), vault.materials.pine);
    tier1.position.y = 0.92;
    const tier2 = new THREE.Mesh(
      scope.trackGeometry(new THREE.ConeGeometry(0.78, 0.92, 14)),
      vault.materials.pineWarm
    );
    tier2.position.y = 1.48;
    const tier3 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.58, 0.78, 14)), vault.materials.pine);
    tier3.position.y = 1.98;
    const tier4 = new THREE.Mesh(
      scope.trackGeometry(new THREE.ConeGeometry(0.38, 0.62, 14)),
      vault.materials.pineWarm
    );
    tier4.position.y = 2.42;
    const starMesh = new THREE.Mesh(scope.trackGeometry(new THREE.OctahedronGeometry(0.19, 0)), vault.materials.gold);
    starMesh.position.y = 2.86;
    treeGroup.add(treeSkirt, trunk, tier1, tier2, tier3, tier4, starMesh);
    starObj = starMesh;
  }

  const ornaments: THREE.Mesh[] = [];
  const rScale = treeModel ? 1.14 : 1.0;
  const ornSpecs = [
    { x: -0.52, y: 0.74, z: 0.44, c: 0xe64a4a },
    { x: 0.42, y: 0.86, z: 0.5, c: 0xf0c14b },
    { x: -0.44, y: 1.28, z: 0.4, c: 0x7ad7f0 },
    { x: 0.36, y: 1.38, z: 0.36, c: 0xe64a4a },
    { x: -0.28, y: 1.76, z: 0.3, c: 0xf0c14b },
    { x: 0.26, y: 1.88, z: 0.28, c: 0x52d681 },
    { x: -0.16, y: 2.26, z: 0.18, c: 0xe64a4a },
    { x: 0.16, y: 2.32, z: 0.18, c: 0xf0c14b },
  ];
  for (const os of ornSpecs) {
    const om = new THREE.Mesh(
      scope.trackGeometry(new THREE.SphereGeometry(treeModel ? 0.072 : 0.082, 8, 8)),
      scope.trackMaterial(new THREE.MeshBasicMaterial({ color: os.c }))
    );
    om.position.set(os.x * rScale, os.y, os.z * rScale);
    treeGroup.add(om);
    ornaments.push(om);
  }

  return { starObj, ornaments };
}

function buildSurvivalEnduranceCorner(
  root: THREE.Group,
  vault: AssetVault,
  scope: DisposableScope
): THREE.PointLight {
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(5.35, -0.02, 2.22);
  const lBase = new THREE.Mesh(
    scope.trackGeometry(new THREE.CylinderGeometry(0.16, 0.19, 0.08, 12)),
    vault.materials.gold
  );
  lBase.position.y = 0.04;
  const lGlow = new THREE.Mesh(
    scope.trackGeometry(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10)),
    vault.materials.ember
  );
  lGlow.position.y = 0.21;
  const lCap = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.18, 0.12, 12)), vault.materials.gold);
  lCap.position.y = 0.4;
  lanternGroup.add(lBase, lGlow, lCap);

  const hgGroup = new THREE.Group();
  hgGroup.position.set(5.9, -0.02, 2.16);
  const hgBot = new THREE.Mesh(
    scope.trackGeometry(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 12)),
    vault.materials.gold
  );
  hgBot.position.y = 0.03;
  const hgTop = new THREE.Mesh(
    scope.trackGeometry(new THREE.CylinderGeometry(0.18, 0.16, 0.06, 12)),
    vault.materials.gold
  );
  hgTop.position.y = 0.46;
  const hgCone1 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.12, 0.22, 10)), vault.materials.ice);
  hgCone1.position.y = 0.16;
  const hgCone2 = new THREE.Mesh(scope.trackGeometry(new THREE.ConeGeometry(0.12, 0.22, 10)), vault.materials.ice);
  hgCone2.rotation.x = Math.PI;
  hgCone2.position.y = 0.34;
  hgGroup.add(hgBot, hgTop, hgCone1, hgCone2);

  const lanternLight = new THREE.PointLight(0xffb84d, 1.55, 5.0, 1.6);
  lanternLight.position.set(5.35, 0.55, 2.22);
  root.add(lanternGroup, hgGroup, lanternLight);
  return lanternLight;
}

export function buildKaragandaDiorama(
  scene: THREE.Scene,
  level: LevelConfig,
  vault: AssetVault,
  scope: DisposableScope,
  isMenuShowcase = false
): DioramaHandles {
  const root = new THREE.Group();
  scene.add(root);
  const atmo = level.atmosphere;

  const frameMat = buildTableAndFrame(root, atmo, vault, scope);
  buildLanePortals(root, atmo, frameMat, vault, scope);
  const heatRefs = buildHeatSources(root, level, atmo, frameMat, vault, scope);
  const krgBeacon = buildStageBackdrop(root, atmo, frameMat, vault, scope);
  const terrikonTarget = buildTerrikonTarget(
    root,
    heatRefs.souvenirWorldPos,
    heatRefs.souvenirRotY,
    vault,
    scope
  );
  const { starObj, ornaments } = buildChristmasTreeBastion(root, atmo, frameMat, vault, scope);
  const lanternLight = atmo === 'survival' ? buildSurvivalEnduranceCorner(root, vault, scope) : null;

  if (isMenuShowcase) {
    const heroNut = vault.cloneModel('nutcracker');
    if (heroNut) {
      heroNut.scale.setScalar(1.42);
      heroNut.position.set(1.1, 0.06, 0.35);
      heroNut.rotation.y = -0.32;
      root.add(heroNut);
    }
    const teaDrop = buildDropMesh('tea', vault);
    teaDrop.scale.setScalar(0.84);
    teaDrop.position.set(2.35, 0.07, 0.95);
    root.add(teaDrop);
  }

  return {
    root,
    terrikonTarget,
    hearthLight: heatRefs.hearthLight,
    updateTreeHp: (ratio: number) => {
      const lit = Math.ceil(ornaments.length * Math.max(0, ratio));
      ornaments.forEach((m, idx) => {
        m.visible = idx < lit;
      });
      if (starObj) starObj.visible = ratio > 0;
    },
    updateAnimations: (elapsedSec: number) => {
      heatRefs.hearthLight.intensity =
        2.15 + Math.sin(elapsedSec * 9.5) * 0.28 + Math.sin(elapsedSec * 15.2) * 0.14;
      if (heatRefs.flameCone1 && heatRefs.flameCone2) {
        heatRefs.flameCone1.scale.y = 0.9 + Math.sin(elapsedSec * 11.2) * 0.16;
        heatRefs.flameCone2.scale.y = 0.92 + Math.cos(elapsedSec * 13.7) * 0.18;
      }
      if (heatRefs.brazierFlame && heatRefs.brazierLight) {
        heatRefs.brazierFlame.scale.y = 0.9 + Math.sin(elapsedSec * 12.1 + 1.1) * 0.18;
        heatRefs.brazierLight.intensity = 1.95 + Math.sin(elapsedSec * 10.2 + 0.7) * 0.3;
      }
      if (lanternLight) {
        lanternLight.intensity = 1.55 + Math.sin(elapsedSec * 6.0) * 0.18;
      }
      krgBeacon.scale.setScalar(0.9 + Math.sin(elapsedSec * 4.5) * 0.22);
      if (starObj) {
        starObj.rotation.y = elapsedSec * 0.8;
      }
    },
  };
}
