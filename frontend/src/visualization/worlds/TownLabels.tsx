import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { liveTowns } from '../pulseBus';

/**
 * Library town names, drawn as plain DOM labels over the canvas (like the folder labels) and moved to
 * each town every frame. A fixed set of slots: nothing is added or removed as the library list arrives.
 */

const MAX = 16;
const slots: (HTMLDivElement | null)[] = new Array(MAX).fill(null);
const shown: string[] = new Array(MAX).fill('');
const placed: string[] = new Array(MAX).fill('');
const v = new THREE.Vector3();

export function TownLabelLayer() {
  return (
    <div className="town-labels" aria-hidden>
      {slots.map((_, i) => (
        <div
          key={i}
          ref={(el) => {
            slots[i] = el;
          }}
          className="town-label"
          style={{ opacity: 0 }}
        />
      ))}
    </div>
  );
}

/** Lives inside the <Canvas>. */
export function TownLabelProjector() {
  const { camera, size } = useThree();
  useFrame(() => {
    for (let i = 0; i < MAX; i++) {
      const el = slots[i];
      if (!el) continue;
      const t = liveTowns[i];
      if (!t) {
        if (el.style.opacity !== '0') el.style.opacity = '0';
        continue;
      }
      if (shown[i] !== t.name) {
        shown[i] = t.name;
        el.textContent = t.name;
        el.className = `town-label${t.dev ? ' town-label--dev' : ''}`;
      }
      v.set(t.x, t.y + 3.2, t.z).project(camera);
      const visible = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      const opacity = visible ? '1' : '0';
      if (el.style.opacity !== opacity) el.style.opacity = opacity;
      if (!visible) continue;
      // Whole pixels, and only touch the style when the label actually moves.
      const transform = `translate(-50%, -100%) translate(${Math.round(((v.x + 1) / 2) * size.width)}px, ${Math.round(((1 - v.y) / 2) * size.height)}px)`;
      if (placed[i] !== transform) {
        placed[i] = transform;
        el.style.transform = transform;
      }
    }
  });
  return null;
}
