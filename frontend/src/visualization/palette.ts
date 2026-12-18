import * as THREE from 'three';
import type { FileInfo, RepoModel } from '../model/repoModel';
import type { MetricOverlay } from '../types';
import { complexityLevel } from '../audio/composer';

/**
 * The planning-office palette: blueprint ground, chalk linework, and a heat scale for metrics
 * (pale cyan for calm code, through yellow and orange, to red for the busiest files).
 * The old names (teal, lavender, pink…) are kept so the scene code reads the same, but map onto this palette.
 */
export const PALETTE = {
  bg: '#12345a',
  navy: '#0c2340',
  grid: '#24507e',
  teal: '#9ad1d4',
  cyan: '#cfe3f2',
  lavender: '#f2d16b',
  purple: '#ff8a3d',
  pink: '#e5484d',
  text: '#eef3f8',
  muted: '#a9bdd3',
  /** Linework: cables, rails, district outlines. */
  chalk: '#8fb3d9',
  /** Districts: quiet blue tints, so they never compete with the heat scale. */
  districts: ['#8fb3d9', '#9ad1d4', '#b9c9dc', '#6f9cc7'],
};

const RAMP = ['#9ad1d4', '#f2d16b', '#ff8a3d', '#e5484d'].map((c) => new THREE.Color(c));

/** Heat scale: pale cyan → yellow → orange → red. */
export function rampColor(t: number, out = new THREE.Color()): THREE.Color {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  return out.copy(RAMP[i]).lerp(RAMP[i + 1], x - i);
}

/** 0–1 value of the selected metric for one file. */
export function metricValue(file: FileInfo, overlay: MetricOverlay, model: RepoModel): number {
  switch (overlay) {
    case 'complexity':
      return complexityLevel(file.complexity);
    case 'size':
      return Math.log(1 + file.loc) / Math.log(1 + model.maxLoc);
    case 'dependencies':
      return file.degree / model.maxDegree;
    case 'concurrency':
      return file.concurrency > 0 ? 0.45 + 0.55 * Math.min(1, file.concurrency / 10) : 0;
  }
}

export const OVERLAY_INFO: Record<MetricOverlay, { label: string; low: string; high: string }> = {
  complexity: { label: 'Complexity', low: 'simple', high: 'branch-heavy' },
  size: { label: 'File size', low: 'small', high: 'large' },
  dependencies: { label: 'Dependencies', low: 'isolated', high: 'hub' },
  concurrency: { label: 'Concurrency', low: 'none', high: 'async-heavy' },
};

export const ROLE_TINT: Partial<Record<FileInfo['kind'], string>> = {
  docs: '#eef3f8',
  config: '#8fb3d9',
};
