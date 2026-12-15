import * as THREE from 'three';
import type { PlanetId } from './geometry';

/**
 * Real planet surfaces and Saturn's ring bands for the galaxy (Solar System Scope, CC BY 4.0; see
 * public/textures/planets/LICENSE.txt). Loaded on first use and cached.
 */
const cache = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();

function load(file: string): THREE.Texture {
  let t = cache.get(file);
  if (!t) {
    t = loader.load(`${import.meta.env.BASE_URL}textures/planets/${file}`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    cache.set(file, t);
  }
  return t;
}

export const planetTexture = (id: PlanetId) => load(`${id}.jpg`);
export const ringTexture = () => load('saturn_ring.png');
export const sunTexture = () => load('sun.jpg');
