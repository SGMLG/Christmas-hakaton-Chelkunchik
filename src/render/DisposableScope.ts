import * as THREE from 'three';

export class DisposableScope {
  private geometries = new Set<THREE.BufferGeometry>();
  private materials = new Set<THREE.Material>();
  private textures = new Set<THREE.Texture>();
  private callbacks: Array<() => void> = [];

  trackGeometry<T extends THREE.BufferGeometry>(geom: T): T {
    this.geometries.add(geom);
    return geom;
  }

  trackMaterial<T extends THREE.Material>(mat: T): T {
    this.materials.add(mat);
    return mat;
  }

  trackTexture<T extends THREE.Texture>(tex: T): T {
    this.textures.add(tex);
    return tex;
  }

  onDispose(cb: () => void): void {
    this.callbacks.push(cb);
  }

  disposeAll(): void {
    for (const cb of this.callbacks) {
      cb();
    }
    this.callbacks = [];

    for (const g of this.geometries) g.dispose();
    this.geometries.clear();

    for (const m of this.materials) m.dispose();
    this.materials.clear();

    for (const t of this.textures) t.dispose();
    this.textures.clear();
  }
}
