import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getSignTexture } from '../shapes/geometry';
import { mulberry32, noRaycast, reducedMotion } from './random';
import { heightOf, useThemeModels, type ThemeModel } from './themeModels';

/**
 * The Cyberpunk map's air traffic and skyline: spaceships (Quaternius, CC0) fly looping lanes over
 * the city at three heights with neon light trails, giant holo billboards hang at the edge, and
 * searchlights sweep the sky. Rain comes from the theme's weather.
 */

const NEON = ['#ff2bd6', '#22e6ff', '#ffd23f', '#7cff6b'];
const SHIPS: ThemeModel[] = ['ship-a', 'ship-b', 'ship-c'];
const TRAIL = 18;

interface Lane {
  model: ThemeModel;
  r: number; // orbit radius
  y: number;
  speed: number; // rad/s (sign = direction)
  phase: number;
  wobble: number;
  color: THREE.Color;
}

export function CyberpunkScenery({ visible, radius }: { visible: boolean; radius: number }) {
  const models = useThemeModels(visible);
  const lanes = useMemo<Lane[]>(() => {
    const rnd = mulberry32(77);
    return Array.from({ length: 12 }, (_, i) => {
      const tier = i % 3;
      return {
        model: SHIPS[i % 3],
        r: radius * (0.55 + rnd() * 0.75),
        y: radius * (0.45 + tier * 0.18) + rnd() * radius * 0.05,
        speed: (0.12 + rnd() * 0.1) * (tier === 1 ? -1 : 1),
        phase: rnd() * Math.PI * 2,
        wobble: rnd() * 6,
        color: new THREE.Color(NEON[i % NEON.length]).multiplyScalar(2.2),
      };
    });
  }, [radius]);

  // Ships of each model drawn as one instanced mesh.
  const ships = useRef<Partial<Record<ThemeModel, THREE.InstancedMesh>>>({});
  const scale = useMemo(() => {
    const out = {} as Record<ThemeModel, number>;
    if (models) for (const m of SHIPS) out[m] = (radius * 0.035) / heightOf(models.geometry[m]);
    return out;
  }, [models, radius]);

  // Light trails: one line strip per ship, the last TRAIL positions, fading out.
  const trails = useMemo(
    () =>
      lanes.map((l) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(TRAIL * 3), 3));
        const col = new Float32Array(TRAIL * 3);
        for (let i = 0; i < TRAIL; i++) {
          const f = 1 - i / TRAIL;
          col.set([l.color.r * f, l.color.g * f, l.color.b * f], i * 3);
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return g;
      }),
    [lanes],
  );
  const trailMat = useMemo(() => new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  const trailLines = useMemo(
    () =>
      trails.map((g) => {
        const l = new THREE.Line(g, trailMat);
        l.frustumCulled = false;
        l.raycast = noRaycast;
        return l;
      }),
    [trails, trailMat],
  );

  // Holo billboards: big sign panels on poles around the edge, facing the centre.
  const boards = useMemo(() => {
    const rnd = mulberry32(9);
    return Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + rnd() * 0.4;
      const d = radius * (1.25 + rnd() * 0.2);
      const h = radius * (0.35 + rnd() * 0.25);
      const variant = i % 4;
      const geo = new THREE.PlaneGeometry(radius * 0.12, radius * 0.24);
      const uv = geo.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setX(k, (variant + uv.getX(k)) / 4);
      return { a, d, h, geo, color: new THREE.Color(NEON[i % NEON.length]).multiplyScalar(1.8), phase: rnd() * 6 };
    });
  }, [radius]);
  const boardMats = useMemo(
    () => boards.map((b) => new THREE.MeshBasicMaterial({ map: getSignTexture(), color: b.color, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })),
    [boards],
  );
  // Wet asphalt under the sprawl, with a faint neon street grid.
  const groundMat = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#07060d';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(255,43,214,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 126, 126);
    ctx.strokeStyle = 'rgba(34,230,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, 128);
    ctx.moveTo(0, 64);
    ctx.lineTo(128, 64);
    ctx.stroke();
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(40, 40);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.6 });
  }, []);
  const poleMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1a1c28', metalness: 0.7, roughness: 0.4 }), []);

  // Searchlight beams: tall, faint additive cones that sweep.
  const beamGeo = useMemo(() => new THREE.ConeGeometry(radius * 0.09, radius * 1.6, 24, 1, true).translate(0, -radius * 0.8, 0).rotateX(Math.PI), [radius]);
  const beamMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#9fd8ff').multiplyScalar(0.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), []);
  const beams = useRef<THREE.Group>(null);

  useEffect(
    () => () => {
      trails.forEach((g) => g.dispose());
      boards.forEach((b) => b.geo.dispose());
      boardMats.forEach((m) => m.dispose());
      for (const x of [trailMat, groundMat, poleMat, beamGeo, beamMat]) x.dispose();
    },
    [trails, boards, boardMats, trailMat, groundMat, poleMat, beamGeo, beamMat],
  );

  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  const s = useMemo(() => new THREE.Vector3(), []);

  const at = (l: Lane, t: number, out: THREE.Vector3) => {
    const a = l.phase + t * l.speed;
    return out.set(Math.cos(a) * l.r, l.y + Math.sin(t * 0.7 + l.wobble) * radius * 0.02, Math.sin(a) * l.r * 0.8);
  };

  useFrame((state) => {
    if (!visible) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const counts: Partial<Record<ThemeModel, number>> = {};
    lanes.forEach((l, i) => {
      at(l, t, p);
      // Trail: positions a little back in time along the lane.
      const pos = trails[i].getAttribute('position') as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let k = 0; k < TRAIL; k++) {
        at(l, t - k * 0.06, v);
        pos.setXYZ(k, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      const im = ships.current[l.model];
      if (!im) return;
      // Face along the direction of travel, banking into the turn.
      at(l, t + 0.05 * Math.sign(l.speed), v);
      const yaw = Math.atan2(v.x - p.x, v.z - p.z);
      e.set(0, yaw, -0.35 * Math.sign(l.speed));
      q.setFromEuler(e);
      const k = scale[l.model] ?? 1;
      s.set(k, k, k);
      const n = counts[l.model] ?? 0;
      im.setMatrixAt(n, m.compose(p, q, s));
      counts[l.model] = n + 1;
    });
    for (const model of SHIPS) {
      const im = ships.current[model];
      if (im) im.instanceMatrix.needsUpdate = true;
    }
    boardMats.forEach((mat, i) => {
      const b = boards[i];
      const flick = Math.sin(t * 17 + b.phase * 5) > 0.97 ? 0.3 : 1;
      mat.opacity = (0.75 + Math.sin(t * 1.3 + b.phase) * 0.15) * flick;
    });
    beams.current?.children.forEach((c, i) => {
      c.rotation.z = Math.sin(t * 0.35 + i * 1.9) * 0.45;
      c.rotation.x = Math.cos(t * 0.27 + i * 1.3) * 0.3;
    });
  });

  return (
    <group visible={visible}>
      <mesh material={groundMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.12, 0]} raycast={noRaycast}>
        <circleGeometry args={[radius * 4, 64]} />
      </mesh>
      {models &&
        SHIPS.map((model) => (
          <instancedMesh
            key={model}
            args={[models.geometry[model], models.material, lanes.filter((l) => l.model === model).length]}
            frustumCulled={false}
            raycast={noRaycast}
            ref={(im) => {
              if (im) ships.current[model] = im;
            }}
          />
        ))}
      {trailLines.map((l, i) => (
        <primitive key={i} object={l} />
      ))}
      {boards.map((b, i) => (
        <group key={i} position={[Math.cos(b.a) * b.d, 0, Math.sin(b.a) * b.d]} rotation={[0, -b.a - Math.PI / 2, 0]}>
          <mesh position={[0, b.h / 2, 0]} material={poleMat} raycast={noRaycast}>
            <cylinderGeometry args={[radius * 0.008, radius * 0.012, b.h, 8]} />
          </mesh>
          <mesh geometry={b.geo} material={boardMats[i]} position={[0, b.h + radius * 0.12, 0]} raycast={noRaycast} />
        </group>
      ))}
      <group ref={beams}>
        {[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2 + 0.6;
          return <mesh key={i} geometry={beamGeo} material={beamMat} position={[Math.cos(a) * radius * 1.05, 0, Math.sin(a) * radius * 1.05]} raycast={noRaycast} />;
        })}
      </group>
    </group>
  );
}
