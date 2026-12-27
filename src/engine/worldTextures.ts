import * as THREE from 'three';

type ReadyCallback = (texture: THREE.Texture) => void;

interface CacheEntry {
  texture: THREE.Texture | null;
  waiting: ReadyCallback[];
}

export interface WorldTextureOptions {
  /** Which directions the picture repeats in. */
  wrap?: 'none' | 'horizontal' | 'both';
  anisotropy?: number;
  /** Off for pictures that are never shown smaller than they are, like the sky. */
  mipmaps?: boolean;
}

const cache = new Map<string, CacheEntry>();
const sharedTextures = new Set<THREE.Texture>();

/**
 * Loads a picture once and hands the same texture to every world that asks for it, so
 * restarting a race neither downloads it nor uploads it to the GPU again.
 *
 * `onReady` runs right away when the picture is already here. If it cannot be loaded
 * `onReady` never runs, and the caller keeps the plain-colour look it started with.
 */
export function whenTextureReady(
  url: string,
  options: WorldTextureOptions,
  onReady: ReadyCallback,
): void {
  const known = cache.get(url);
  if (known) {
    if (known.texture) onReady(known.texture);
    else known.waiting.push(onReady);
    return;
  }

  const entry: CacheEntry = { texture: null, waiting: [onReady] };
  cache.set(url, entry);

  new THREE.TextureLoader().load(
    url,
    (texture) => {
      const { wrap = 'none', anisotropy = 1, mipmaps = true } = options;
      texture.colorSpace = THREE.SRGBColorSpace;
      if (wrap !== 'none') texture.wrapS = THREE.RepeatWrapping;
      if (wrap === 'both') texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = anisotropy;
      if (!mipmaps) {
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
      }
      sharedTextures.add(texture);
      entry.texture = texture;
      for (const cb of entry.waiting.splice(0)) cb(texture);
    },
    undefined,
    () => {
      console.warn(`No se pudo cargar ${url}; se mantiene el aspecto básico.`);
      // Forget it so the next race tries again.
      cache.delete(url);
    },
  );
}

/**
 * Frees the GPU memory of everything under `root`. Shared pictures are kept, because the
 * next world uses them too.
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as Partial<THREE.Mesh>;
    mesh.geometry?.dispose();
    const materials = mesh.material ? [mesh.material].flat() : [];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && !sharedTextures.has(value)) value.dispose();
      }
      material.dispose();
    }
    if (node instanceof THREE.InstancedMesh) node.dispose();
  });
}
