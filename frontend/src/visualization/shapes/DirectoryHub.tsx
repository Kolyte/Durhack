import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Edges } from '@react-three/drei';
import * as THREE from 'three';
import type { DirGroup } from '../../model/repoModel';
import type { ViewMode } from '../../types';
import type { HubLayout } from '../layouts';
import { PALETTE } from '../palette';
import { liveHubPositions, pulses, readDecay } from '../pulseBus';
import { createCoronaMaterial } from './glow';
import { sunTexture } from './planets';

const HUB_COLORS = [PALETTE.teal, PALETTE.lavender, PALETTE.cyan, PALETTE.pink];

/** A directory: a glowing plaza in Code City, a star in the Dependency Galaxy. Lights up on chords. */
/** Districts in Code City are paved squares (their colour is on the kerb). */
const PAVEMENT = '#3a3842';

export const DirectoryHub = memo(function DirectoryHub({
  group,
  layout,
  mode,
  active,
}: {
  group: DirGroup;
  layout: HubLayout;
  mode: ViewMode;
  active: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshStandardMaterial>(null);
  const starGlow = useRef<THREE.MeshStandardMaterial>(null);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const sphere = useRef<THREE.Mesh>(null);

  const pos = useRef(new THREE.Vector3(...layout.pos));
  const target = useRef(new THREE.Vector3());
  const color = HUB_COLORS[group.index % HUB_COLORS.length];
  const corona = useMemo(() => createCoronaMaterial(color), [color]);
  useEffect(() => () => corona.dispose(), [corona]);
  useFrame((state, delta) => {
    target.current.set(...layout.pos);
    pos.current.lerp(target.current, 1 - Math.exp(-delta * 2.5));
    ref.current?.position.copy(pos.current);
    // Suns turn slowly, so their surface moves.
    if (sphere.current) sphere.current.rotation.y += delta * 0.05;
    liveHubPositions.set(group.key, [pos.current.x, pos.current.y, pos.current.z]);

    const chord = readDecay(pulses.hub, group.key, delta, 1.2);
    const beat = pulses.ground; // decayed by <Ground/>
    const base = active ? 0.45 : 0.14;
    // City: the district is paved ground with a coloured kerb; it only glows its colour while it plays.
    if (glow.current) glow.current.emissiveIntensity = (active ? 0.16 : 0.025) + chord * 0.45 + beat * 0.06;
    if (starGlow.current) starGlow.current.emissiveIntensity = base + 0.3 + chord * 0.9 + beat * 0.1;
    if (halo.current) halo.current.opacity = 0.06 + chord * 0.12 + (active ? 0.05 : 0);
    corona.uniforms.uIntensity.value = 0.55 + chord * 0.8 + beat * 0.2 + (active ? 0.25 : 0);
    corona.uniforms.uTime.value = state.clock.elapsedTime;
  });

  // Both looks stay mounted and are shown/hidden per view, so their shaders are compiled once and
  // switching views never rebuilds them.
  const city = mode === 'city';
  const kerb = useMemo(() => new THREE.Color(PAVEMENT).lerp(new THREE.Color(color), 0.35).offsetHSL(0, 0, 0.08), [color]);
  return (
    <group ref={ref}>
      <group visible={city}>
        <mesh position={[0, -0.06, 0]}>
          <boxGeometry args={[layout.width, 0.12, layout.depth]} />
          <meshStandardMaterial ref={glow} color={PAVEMENT} emissive={color} emissiveIntensity={0.03} roughness={0.85} />
          {/* A kerb just tinted with the district's colour; a bright outline made each district look like a tile. */}
          <Edges color={kerb} />
        </mesh>
      </group>
      <group visible={!city}>
        <mesh ref={sphere}>
          <sphereGeometry args={[layout.width, 32, 24]} />
          {/* The sun's real surface (granulation, spots), glowing in the folder's colour. */}
          <meshStandardMaterial ref={starGlow} color={color} emissive={color} emissiveMap={sunTexture()} emissiveIntensity={0.5} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[layout.width * (mode === 'tree' ? 1.8 : 2.4), 24, 16]} />
          <meshBasicMaterial ref={halo} color={color} transparent opacity={0.08} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
        {/* Galaxy: each directory is a sun with a corona and light spikes. */}
        <Billboard visible={mode === 'galaxy'}>
          <mesh material={corona} scale={layout.width * 9} raycast={() => null}>
            <planeGeometry />
          </mesh>
        </Billboard>
      </group>
    </group>
  );
});
