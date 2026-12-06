import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PALETTE } from '../config/boardConfig.ts';

export type ModelKey =
  | 'nutcracker'
  | 'karaganda_helmet'
  | 'snow_cannon'
  | 'barricade'
  | 'coal_stove'
  | 'karaganda_souvenir'
  | 'christmas_tree'
  | 'fireplace'
  | 'mouse_grunt'
  | 'mouse_skater'
  | 'mouse_candle'
  | 'mouse_armored'
  | 'mouse_boss';

const MODEL_PATHS: Record<ModelKey, string> = {
  nutcracker: './models/nutcracker.glb',
  karaganda_helmet: './models/karaganda_helmet.glb',
  snow_cannon: './models/snow_cannon.glb',
  barricade: './models/barricade.glb',
  coal_stove: './models/coal_stove.glb',
  karaganda_souvenir: './models/karaganda_souvenir.glb',
  christmas_tree: './models/christmas_tree.glb',
  fireplace: './models/fireplace.glb',
  mouse_grunt: './models/mouse_grunt.glb',
  mouse_skater: './models/mouse_skater.glb',
  mouse_candle: './models/mouse_candle.glb',
  mouse_armored: './models/mouse_armored.glb',
  mouse_boss: './models/mouse_boss.glb',
};

function createCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function createRoundedBoxGeo(w: number, h: number, d: number, radius: number, segments = 3): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, segments * 2, segments, segments * 2);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const hw = w * 0.5 - radius;
  const hh = h * 0.5 - radius;
  const hd = d * 0.5 - radius;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const cx = Math.max(-hw, Math.min(hw, v.x));
    const cy = Math.max(-hh, Math.min(hh, v.y));
    const cz = Math.max(-hd, Math.min(hd, v.z));
    const dx = v.x - cx;
    const dy = v.y - cy;
    const dz = v.z - cz;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-5) {
      v.set(cx + (dx / len) * radius, cy + (dy / len) * radius, cz + (dz / len) * radius);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

export class AssetVault {
  readonly textures: Record<string, THREE.CanvasTexture> = {};
  readonly materials: Record<string, THREE.Material> = {};
  readonly geometries: Record<string, THREE.BufferGeometry> = {};
  readonly modelTemplates: Partial<Record<ModelKey, THREE.Group>> = {};

  private envTarget: THREE.WebGLRenderTarget | null = null;
  readonly envMap: THREE.Texture | null = null;
  private preloadPromise: Promise<void> | null = null;

  constructor(renderer?: THREE.WebGLRenderer) {
    this.buildTextures();
    this.buildMaterials();
    this.buildGeometries();

    if (renderer) {
      try {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        this.envTarget = pmrem.fromScene(room, 0.04);
        this.envMap = this.envTarget.texture;
        room.dispose();
        pmrem.dispose();
      } catch {
        this.envMap = null;
      }
    }
  }

  preloadModels(): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise;
    const loader = new GLTFLoader();
    const entries = Object.entries(MODEL_PATHS) as Array<[ModelKey, string]>;

    this.preloadPromise = Promise.allSettled(
      entries.map(async ([key, url]) => {
        const gltf = await loader.loadAsync(url);
        const root = gltf.scene;
        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        this.modelTemplates[key] = root;
      })
    ).then(() => undefined);

    return this.preloadPromise;
  }

  cloneModel(key: ModelKey): THREE.Group | null {
    const tpl = this.modelTemplates[key];
    return tpl ? tpl.clone(true) : null;
  }

  private buildTextures(): void {
    // Rich warm walnut parquet wood grain
    this.textures.wood = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#47281a';
      ctx.fillRect(0, 0, s, s);
      const planks = 4;
      const pw = s / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#553220' : '#402417';
        ctx.fillRect(i * pw, 0, pw - 2, s);
        ctx.strokeStyle = 'rgba(20, 10, 5, 0.32)';
        ctx.lineWidth = 2;
        for (let g = 0; g < 10; g++) {
          ctx.beginPath();
          const gx = i * pw + 6 + g * 5;
          ctx.moveTo(gx, 0);
          ctx.bezierCurveTo(gx + 3, s * 0.35, gx - 3, s * 0.65, gx, s);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = '#24120a';
      ctx.lineWidth = 3;
      ctx.strokeRect(1, 1, s - 2, s - 2);
    }, 5, 3);

    // Neutral slate-carved tabletop tile texture (tinted per-act in BoardSceneView/KaragandaDiorama3D)
    this.textures.boardWood = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#58626e';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#252c34';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, s - 6, s - 6);
      ctx.strokeStyle = 'rgba(240, 193, 75, 0.3)';
      ctx.lineWidth = 2;
      ctx.strokeRect(12, 12, s - 24, s - 24);
    }, 1, 1);

    // Soft sculpted snow cushion grain
    this.textures.snow = createCanvasTexture(256, (ctx, s) => {
      const grad = ctx.createRadialGradient(s * 0.45, s * 0.4, s * 0.04, s * 0.5, s * 0.5, s * 0.65);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.68, '#edf6ff');
      grad.addColorStop(1, '#c9dff3');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.68)' : 'rgba(175,212,240,0.34)';
        const x = (i * 73) % s;
        const y = (i * 137) % s;
        ctx.fillRect(x, y, 3, 3);
      }
    });

    // Glossy cracked translucent ice texture
    this.textures.ice = createCanvasTexture(256, (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, s, s);
      grad.addColorStop(0, '#bdf2ff');
      grad.addColorStop(0.5, '#68cce9');
      grad.addColorStop(1, '#3996ba');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(24, 52);
      ctx.lineTo(118, 22);
      ctx.moveTo(140, 210);
      ctx.lineTo(226, 152);
      ctx.moveTo(48, 175);
      ctx.lineTo(132, 128);
      ctx.lineTo(175, 168);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230, 252, 255, 0.9)';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, s - 8, s - 8);
    });

    // Water puddle ripple texture
    this.textures.puddle = createCanvasTexture(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      const grad = ctx.createRadialGradient(s / 2, s / 2, 14, s / 2, s / 2, s * 0.44);
      grad.addColorStop(0, '#2a688c');
      grad.addColorStop(0.72, '#3d86b3');
      grad.addColorStop(0.92, '#86cdf2');
      grad.addColorStop(1, 'rgba(120, 195, 235, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(235, 248, 255, 0.76)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s * 0.46, s * 0.46, s * 0.24, 0.3, 2.2);
      ctx.stroke();
    });

    // Carved Kazakh gold oyu trim strip (for table border)
    this.textures.oyu = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#4c2b17';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#d49d35';
      ctx.lineWidth = 6;
      for (let i = 0; i < 4; i++) {
        const cx = i * 64 + 32;
        ctx.beginPath();
        ctx.moveTo(cx, 22);
        ctx.lineTo(cx + 22, 128);
        ctx.lineTo(cx, 234);
        ctx.lineTo(cx - 22, 128);
        ctx.closePath();
        ctx.stroke();

        ctx.strokeStyle = '#f2cb5a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx - 12, 68, 10, Math.PI * 0.4, Math.PI * 1.7);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + 12, 188, 10, -Math.PI * 0.6, Math.PI * 0.7);
        ctx.stroke();
        ctx.strokeStyle = '#d49d35';
        ctx.lineWidth = 6;
      }
    }, 6, 1);

    // Carved wooden oyu bowl (Kurt drop)
    this.textures.oyuBowl = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#8b4a24';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#a85d30';
      ctx.fillRect(0, 0, s, 46);
      ctx.strokeStyle = '#f0c14b';
      ctx.lineWidth = 7;
      for (let i = 0; i < 4; i++) {
        const cx = i * 64 + 32;
        ctx.beginPath();
        ctx.moveTo(cx, 72);
        ctx.bezierCurveTo(cx + 24, 52, cx + 28, 130, cx, 148);
        ctx.bezierCurveTo(cx - 28, 130, cx - 24, 52, cx, 72);
        ctx.stroke();
      }
      ctx.fillStyle = '#338c94';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(i * 64 + 24, 175, 16, 26);
      }
    }, 2, 1);

    // Woven wicker basket (Baursak drop)
    this.textures.basketWeave = createCanvasTexture(128, (ctx, s) => {
      ctx.fillStyle = '#9c6734';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 16) {
        for (let x = 0; x < s; x += 16) {
          ctx.fillStyle = ((x + y) / 16) % 2 === 0 ? '#bd8142' : '#7b4e23';
          ctx.fillRect(x + 1, y + 1, 14, 14);
        }
      }
    }, 3, 2);

    // Royal cobalt piala with Kazakh gold ornament (Tea drop)
    this.textures.pialaCobalt = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#18367a';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#e8bd4c';
      ctx.fillRect(0, 0, s, 26);
      ctx.strokeStyle = '#f2ca58';
      ctx.lineWidth = 7;
      for (let i = 0; i < 4; i++) {
        const cx = i * 64 + 32;
        ctx.beginPath();
        ctx.arc(cx - 14, 128, 14, Math.PI * 0.2, Math.PI * 1.6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + 14, 128, 14, -Math.PI * 0.6, Math.PI * 0.8);
        ctx.stroke();
      }
    }, 2, 1);

    // Swirling milk tea surface
    this.textures.teaSwirl = createCanvasTexture(128, (ctx, s) => {
      const grad = ctx.createRadialGradient(s / 2, s / 2, 6, s / 2, s / 2, s * 0.5);
      grad.addColorStop(0, '#f3d4aa');
      grad.addColorStop(0.55, '#d59d66');
      grad.addColorStop(1, '#ba7e47');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(255, 244, 224, 0.72)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 4; a += 0.2) {
        const r = a * 3.5;
        const x = s / 2 + Math.cos(a) * r;
        const y = s / 2 + Math.sin(a) * r;
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });

    // Cozy stacked stone masonry texture (fireplace & Act 3 brazier)
    this.textures.stone = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#383030';
      ctx.fillRect(0, 0, s, s);
      const rows = 4;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * 32;
        for (let c = -1; c < 4; c++) {
          const x = c * 64 + offset + 3;
          const y = r * rh + 3;
          ctx.fillStyle = (r + c) % 2 === 0 ? '#685f5d' : '#564e4c';
          ctx.fillRect(x, y, 58, rh - 6);
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 1, y + 1, 56, rh - 8);
        }
      }
    }, 2, 2);

    // Soft radial ground shadow blob
    this.textures.shadow = createCanvasTexture(128, (ctx, s) => {
      const grad = ctx.createRadialGradient(s / 2, s / 2, 6, s / 2, s / 2, s * 0.48);
      grad.addColorStop(0, 'rgba(3, 10, 8, 0.62)');
      grad.addColorStop(1, 'rgba(3, 10, 8, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
    });
  }

  private buildMaterials(): void {
    this.materials.woodTable = new THREE.MeshStandardMaterial({
      map: this.textures.wood,
      roughness: 0.72,
      metalness: 0.08,
    });
    this.materials.oyuTrim = new THREE.MeshStandardMaterial({
      map: this.textures.oyu,
      roughness: 0.46,
      metalness: 0.35,
    });
    this.materials.stoneMasonry = new THREE.MeshStandardMaterial({
      map: this.textures.stone,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.materials.tilePacked = new THREE.MeshStandardMaterial({
      map: this.textures.boardWood,
      color: 0x2d6858,
      roughness: 0.76,
      metalness: 0.06,
    });
    this.materials.tileBurrow = new THREE.MeshStandardMaterial({
      color: 0x261a18,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.materials.snow = new THREE.MeshStandardMaterial({
      map: this.textures.snow,
      roughness: 0.88,
      metalness: 0.02,
    });
    this.materials.ice = new THREE.MeshStandardMaterial({
      map: this.textures.ice,
      roughness: 0.12,
      metalness: 0.14,
      transparent: true,
      opacity: 0.9,
    });
    this.materials.puddle = new THREE.MeshStandardMaterial({
      map: this.textures.puddle,
      transparent: true,
      roughness: 0.1,
      metalness: 0.22,
      depthWrite: false,
    });
    this.materials.heatGlow = new THREE.MeshBasicMaterial({
      color: PALETTE.fireplaceGlow,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.materials.crimson = new THREE.MeshStandardMaterial({
      color: PALETTE.crimson,
      roughness: 0.46,
      metalness: 0.08,
    });
    this.materials.gold = new THREE.MeshStandardMaterial({
      color: PALETTE.gold,
      roughness: 0.24,
      metalness: 0.78,
    });
    this.materials.woodSkin = new THREE.MeshStandardMaterial({
      color: 0xf4cfb4,
      roughness: 0.62,
    });
    this.materials.darkCloth = new THREE.MeshStandardMaterial({
      color: 0x1a2233,
      roughness: 0.75,
    });
    this.materials.white = new THREE.MeshStandardMaterial({
      color: 0xf8f9fb,
      roughness: 0.82,
    });
    this.materials.minerOrange = new THREE.MeshStandardMaterial({
      color: 0xff8a1f,
      roughness: 0.34,
      metalness: 0.25,
    });
    this.materials.headlamp = new THREE.MeshBasicMaterial({
      color: 0xfff6a8,
    });
    this.materials.cannonBlue = new THREE.MeshStandardMaterial({
      color: 0x3b8ec4,
      roughness: 0.34,
      metalness: 0.42,
    });
    this.materials.iceWall = new THREE.MeshStandardMaterial({
      color: 0xc8e7ff,
      roughness: 0.42,
    });
    this.materials.coalIron = new THREE.MeshStandardMaterial({
      color: 0x1d2026,
      roughness: 0.42,
      metalness: 0.65,
    });
    this.materials.ember = new THREE.MeshStandardMaterial({
      color: 0xff5a1f,
      emissive: 0xff621a,
      emissiveIntensity: 1.5,
      roughness: 0.38,
    });
    this.materials.kurtBowl = new THREE.MeshStandardMaterial({
      map: this.textures.oyuBowl,
      roughness: 0.56,
    });
    this.materials.baursakBasket = new THREE.MeshStandardMaterial({
      map: this.textures.basketWeave,
      roughness: 0.72,
    });
    this.materials.baursakDough = new THREE.MeshStandardMaterial({
      color: 0xd9842c,
      roughness: 0.36,
      metalness: 0.04,
    });
    this.materials.pialaCobalt = new THREE.MeshStandardMaterial({
      map: this.textures.pialaCobalt,
      roughness: 0.26,
      metalness: 0.22,
    });
    this.materials.teaSwirl = new THREE.MeshStandardMaterial({
      map: this.textures.teaSwirl,
      roughness: 0.2,
    });
    this.materials.mouseGray = new THREE.MeshStandardMaterial({
      color: 0x7b808e,
      roughness: 0.88,
    });
    this.materials.mouseSkater = new THREE.MeshStandardMaterial({
      color: 0x557aa1,
      roughness: 0.85,
    });
    this.materials.mouseCandle = new THREE.MeshStandardMaterial({
      color: 0x7b5f58,
      roughness: 0.85,
    });
    this.materials.mouseArmored = new THREE.MeshStandardMaterial({
      color: 0x5d6b7a,
      roughness: 0.4,
      metalness: 0.5,
    });
    this.materials.mouseBoss = new THREE.MeshStandardMaterial({
      color: 0x4b2b5e,
      roughness: 0.72,
    });
    this.materials.pink = new THREE.MeshStandardMaterial({
      color: 0xe89eb0,
      roughness: 0.7,
    });
    this.materials.steel = new THREE.MeshStandardMaterial({
      color: 0xcbd7e6,
      roughness: 0.22,
      metalness: 0.88,
    });
    this.materials.pine = new THREE.MeshStandardMaterial({
      color: 0x166347,
      roughness: 0.78,
    });
    this.materials.pineWarm = new THREE.MeshStandardMaterial({
      color: 0x1f7b58,
      roughness: 0.74,
    });
    this.materials.walnut = new THREE.MeshStandardMaterial({
      color: 0x8e5628,
      roughness: 0.68,
    });
    this.materials.frostOrb = new THREE.MeshStandardMaterial({
      color: PALETTE.iceCyan,
      emissive: 0x3eb8de,
      emissiveIntensity: 0.72,
      roughness: 0.18,
    });
    this.materials.shadowDecal = new THREE.MeshBasicMaterial({
      map: this.textures.shadow,
      transparent: true,
      depthWrite: false,
    });
    this.materials.kurtRing = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
    });
    this.materials.chillRing = new THREE.MeshBasicMaterial({
      color: PALETTE.iceCyan,
      transparent: true,
      opacity: 0.82,
    });
    this.materials.particle = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });
    this.materials.eyeRed = new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
    });
    this.materials.eyeDark = new THREE.MeshBasicMaterial({
      color: 0x161616,
    });
  }

  private buildGeometries(): void {
    this.geometries.tileBase = new THREE.BoxGeometry(0.96, 0.08, 0.96);

    // Sculpted pillow-cushion snow tile matching the 9x5 reference maps
    this.geometries.snowMound = createRoundedBoxGeo(0.92, 0.17, 0.92, 0.075, 3);
    this.geometries.snowMound.translate(0, 0.075, 0);

    this.geometries.iceSlab = createRoundedBoxGeo(0.91, 0.12, 0.91, 0.045, 2);
    this.geometries.iceSlab.translate(0, 0.045, 0);

    this.geometries.puddleDisc = new THREE.PlaneGeometry(0.9, 0.9);
    this.geometries.puddleDisc.rotateX(-Math.PI / 2);

    this.geometries.shadowQuad = new THREE.PlaneGeometry(0.86, 0.86);
    this.geometries.shadowQuad.rotateX(-Math.PI / 2);

    // Lathe bowl / basket / piala profile for drop meshes
    const bowlPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.11, 0.0),
      new THREE.Vector2(0.15, 0.04),
      new THREE.Vector2(0.22, 0.15),
      new THREE.Vector2(0.24, 0.21),
      new THREE.Vector2(0.21, 0.21),
      new THREE.Vector2(0.18, 0.13),
      new THREE.Vector2(0.0, 0.11),
    ];
    this.geometries.dropBowl = new THREE.LatheGeometry(bowlPts, 18);

    // Fallback procedural geometries
    const torsoPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.18, 0.0),
      new THREE.Vector2(0.2, 0.18),
      new THREE.Vector2(0.16, 0.42),
      new THREE.Vector2(0.19, 0.56),
      new THREE.Vector2(0.0, 0.56),
    ];
    this.geometries.nutTorso = new THREE.LatheGeometry(torsoPts, 14);
    this.geometries.nutHead = new THREE.BoxGeometry(0.3, 0.28, 0.28);
    this.geometries.nutShako = new THREE.CylinderGeometry(0.17, 0.14, 0.26, 12);
    this.geometries.helmetDome = new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);

    const stovePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.26, 0.2),
      new THREE.Vector2(0.22, 0.48),
      new THREE.Vector2(0.15, 0.56),
      new THREE.Vector2(0.08, 0.62),
      new THREE.Vector2(0.08, 0.88),
      new THREE.Vector2(0.0, 0.88),
    ];
    this.geometries.stoveBody = new THREE.LatheGeometry(stovePts, 14);

    const mousePts = [
      new THREE.Vector2(0.0, -0.26),
      new THREE.Vector2(0.14, -0.18),
      new THREE.Vector2(0.2, 0.02),
      new THREE.Vector2(0.15, 0.22),
      new THREE.Vector2(0.04, 0.34),
      new THREE.Vector2(0.0, 0.36),
    ];
    this.geometries.mouseBody = new THREE.LatheGeometry(mousePts, 12);
    this.geometries.mouseBody.rotateZ(-Math.PI / 2);

    this.geometries.sphere = new THREE.SphereGeometry(0.16, 14, 12);
    this.geometries.boxUnit = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.cylinderUnit = new THREE.CylinderGeometry(1, 1, 1, 12);
    this.geometries.coneUnit = new THREE.ConeGeometry(1, 1, 12);
    this.geometries.dodecaUnit = new THREE.DodecahedronGeometry(0.14, 0);
    this.geometries.ring = new THREE.RingGeometry(0.38, 0.44, 24);
    this.geometries.ring.rotateX(-Math.PI / 2);
    this.geometries.particleBox = new THREE.IcosahedronGeometry(0.075, 0);
  }

  dispose(): void {
    for (const k of Object.keys(this.textures)) this.textures[k].dispose();
    for (const k of Object.keys(this.materials)) this.materials[k].dispose();
    for (const k of Object.keys(this.geometries)) this.geometries[k].dispose();

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();

    for (const key of Object.keys(this.modelTemplates) as ModelKey[]) {
      const root = this.modelTemplates[key];
      if (!root) continue;
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (m.geometry && !disposedGeos.has(m.geometry)) {
            disposedGeos.add(m.geometry);
            m.geometry.dispose();
          }
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (!mat || disposedMats.has(mat)) continue;
            disposedMats.add(mat);
            const std = mat as THREE.MeshStandardMaterial;
            for (const tk of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
              const tex = std[tk];
              if (tex && !disposedTexs.has(tex)) {
                disposedTexs.add(tex);
                tex.dispose();
              }
            }
            mat.dispose();
          }
        }
      });
    }
    this.envTarget?.dispose();
  }
}
