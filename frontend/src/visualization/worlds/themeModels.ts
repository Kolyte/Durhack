import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Models for the themed maps (public/models/themes.glb, from Quaternius' CC0 Ultimate Space Kit):
 * spaceships for Cyberpunk's air traffic, rocks and lava trees for Volcanic. Each model is merged into
 * one geometry (they share a single palette texture) so it can be drawn as instances.
 */
export type ThemeModel = 'ship-a' | 'ship-b' | 'ship-c' | 'rock-a' | 'rock-b' | 'lava-tree-a' | 'lava-tree-b';

export interface ThemeModels {
  geometry: Record<ThemeModel, THREE.BufferGeometry>;
  material: THREE.MeshStandardMaterial;
}

let models: Promise<ThemeModels> | null = null;

function load(): Promise<ThemeModels> {
  models ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/themes.glb`).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    const geometry = {} as Record<ThemeModel, THREE.BufferGeometry>;
    let material: THREE.MeshStandardMaterial | null = null;
    for (const node of gltf.scene.children) {
      const parts: THREE.BufferGeometry[] = [];
      node.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const g = new THREE.BufferGeometry();
        for (const a of ['position', 'normal', 'uv']) {
          const src = mesh.geometry.getAttribute(a);
          if (src) g.setAttribute(a, src.clone());
        }
        g.setIndex(mesh.geometry.index ? mesh.geometry.index.clone() : null);
        parts.push(g.applyMatrix4(mesh.matrixWorld));
        material ??= mesh.material as THREE.MeshStandardMaterial;
      });
      const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts);
      if (!merged) continue;
      // Stand props on the ground at their centre; ships fly, so centre them fully.
      merged.computeBoundingBox();
      const b = merged.boundingBox!;
      const c = b.getCenter(new THREE.Vector3());
      merged.translate(-c.x, node.name.startsWith('ship') ? -c.y : -b.min.y, -c.z);
      geometry[node.name as ThemeModel] = merged;
    }
    return { geometry, material: material ?? new THREE.MeshStandardMaterial() };
  });
  return models;
}

/** The theme models, once loaded (only when a themed map is on). */
export function useThemeModels(enabled: boolean): ThemeModels | null {
  const [m, setM] = useState<ThemeModels | null>(null);
  useEffect(() => {
    if (!enabled || m) return;
    let alive = true;
    load()
      .then((x) => alive && setM(x))
      .catch(() => undefined); // the map still works without its props
    return () => {
      alive = false;
    };
  }, [enabled, m]);
  return m;
}

/** Height of a geometry's bounding box (to scale models to the scene). */
export function heightOf(g: THREE.BufferGeometry): number {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return Math.max(0.001, b.max.y - b.min.y);
}
