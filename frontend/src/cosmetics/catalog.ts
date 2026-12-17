import { Binary, Building2, Candy, Castle, CloudRain, Cpu, Flame, Flower2, Gem, Landmark, Lightbulb, Moon, Orbit, Package, Rocket, Snowflake, Sparkles, Sun, Sunset, type LucideIcon } from 'lucide-react';

/**
 * How each shop item looks. Ids match the server catalogue (backend …/shop/ShopCatalog.java), which owns
 * names and prices; this file owns the visuals.
 */

export type ItemKind = 'skin' | 'style' | 'world' | 'bundle';
export type StyleId = 'style.classic' | 'style.future' | 'style.kingdom' | 'style.pagoda';
export type WindowPattern = 'grid' | 'scan' | 'gold' | 'frost' | 'cracks' | 'code' | 'sprinkle';

/** Building skin: materials and window pattern of Code City. */
export interface SkinDef {
  windows: WindowPattern;
  /** Colours the metric ramp maps onto (low → high). Null keeps the default teal → pink ramp. */
  ramp: string[] | null;
  /** Wall colour, if the skin has its own (otherwise walls are a dark shade of the metric colour). */
  wall: string | null;
  roughness: number;
  metalness: number;
  /** Multiplies how bright the windows glow. */
  glow: number;
  /** Windows scroll downwards (Matrix code rain), in texture repeats per second. */
  scroll: number;
}

export interface SunDef {
  color: string;
  /** Retro horizontal stripes cut through the lower half. */
  striped: boolean;
  /** Angular size (0–1, fraction of the sky). */
  size: number;
  /** Height above the horizon, -0.2 (below) … 1 (overhead). */
  elevation: number;
}

/** A city background: sky, ground, water, trees and weather. */
export interface WorldDef {
  /** Gradient sky; null keeps the deep-space starfield. */
  sky: { top: string; horizon: string; bottom: string } | null;
  stars: boolean;
  background: string;
  fog: string;
  sun: SunDef | null;
  /** Earth hanging in the sky (Lunar Base). */
  earth: boolean;
  aurora: boolean;
  weather: { kind: 'snow' | 'rain' | 'petals' | 'embers' | 'dust'; color: string; amount: number } | null;
  /** Neon grid stretching to the horizon (Synthwave). */
  grid: string | null;
  asphalt: string;
  park: string;
  parkGlow: string;
  water: string;
  waterGlow: string;
  canopy: string[];
  lamp: string;
  rail: string;
  /** Countryside around the city to the horizon (hills, fields, villages, roads); null keeps the city on its own. */
  land: LandDef | null;
}

/** Colours of the countryside around Code City. */
export interface LandDef {
  ground: string;
  /** Patchwork of fields near the city. */
  fields: string[];
  hill: string;
  mountain: string;
  house: string;
  roof: string;
  /** Lit windows in the villages (they brighten with the beat). */
  window: string;
  tree: string;
  road: string;
  /** Neon lines painted across the ground (Synthwave). */
  grid?: string;
  /** How wooded the country is (1 by default; 0 for none). */
  trees?: number;
  /** A cratered moonscape instead of rolling hills. */
  craters?: boolean;
  /** Domed habitats instead of pitched roofs. */
  domes?: boolean;
}

export interface Visual {
  /** Shown on the shop card. */
  icon: LucideIcon;
  swatch: string;
}

const NEON_RAMP = null;

export const SKINS: Record<string, SkinDef & Visual> = {
  'skin.neon': { windows: 'grid', ramp: NEON_RAMP, wall: null, roughness: 0.55, metalness: 0.5, glow: 1, scroll: 0, icon: Lightbulb, swatch: 'linear-gradient(135deg,#2dd4bf,#38bdf8,#a78bfa,#f472b6)' },
  'skin.cyberpunk': { windows: 'scan', ramp: ['#22d3ee', '#818cf8', '#e879f9', '#ff2bd6'], wall: '#120a24', roughness: 0.25, metalness: 0.8, glow: 1.45, scroll: 0, icon: Cpu, swatch: 'linear-gradient(135deg,#0f0524,#ff2bd6 55%,#22d3ee)' },
  'skin.gold': { windows: 'gold', ramp: ['#fde68a', '#fbbf24', '#f59e0b', '#fb923c'], wall: '#8a6a1f', roughness: 0.22, metalness: 0.95, glow: 1.1, scroll: 0, icon: Gem, swatch: 'linear-gradient(135deg,#78350f,#fbbf24 50%,#fef3c7)' },
  'skin.glacier': { windows: 'frost', ramp: ['#e0f2fe', '#bae6fd', '#7dd3fc', '#a5b4fc'], wall: '#b9d7ee', roughness: 0.15, metalness: 0.1, glow: 0.9, scroll: 0, icon: Snowflake, swatch: 'linear-gradient(135deg,#e0f2fe,#7dd3fc 55%,#6366f1)' },
  'skin.volcanic': { windows: 'cracks', ramp: ['#f97316', '#ef4444', '#f59e0b', '#fde047'], wall: '#120c0c', roughness: 0.95, metalness: 0.05, glow: 1.6, scroll: 0, icon: Flame, swatch: 'linear-gradient(135deg,#0c0a09,#7f1d1d 45%,#f97316 75%,#fde047)' },
  'skin.matrix': { windows: 'code', ramp: ['#14532d', '#16a34a', '#22c55e', '#86efac'], wall: '#020a04', roughness: 0.4, metalness: 0.6, glow: 1.5, scroll: 0.35, icon: Binary, swatch: 'linear-gradient(180deg,#020a04,#16a34a 60%,#86efac)' },
  'skin.candy': { windows: 'sprinkle', ramp: ['#f9a8d4', '#c4b5fd', '#93c5fd', '#fde68a'], wall: '#fbcfe8', roughness: 0.45, metalness: 0, glow: 0.85, scroll: 0, icon: Candy, swatch: 'linear-gradient(135deg,#fbcfe8,#c4b5fd 50%,#93c5fd)' },
};

export const STYLES: Record<string, Visual> = {
  'style.classic': { icon: Building2, swatch: 'linear-gradient(160deg,#0b1226,#1e293b 60%,#38bdf8)' },
  'style.future': { icon: Rocket, swatch: 'linear-gradient(160deg,#0b1226,#0e7490 55%,#a5f3fc)' },
  'style.kingdom': { icon: Castle, swatch: 'linear-gradient(160deg,#1c1917,#57534e 55%,#fcd34d)' },
  'style.pagoda': { icon: Landmark, swatch: 'linear-gradient(160deg,#1f0a0a,#b91c1c 55%,#fca5a5)' },
};

/** The default world: a city at dusk in open country, villages lighting up on the hills around it. */
const DUSK_LAND: LandDef = {
  ground: '#24222c',
  fields: ['#363226', '#2c3a26', '#3a302c', '#2a342c'],
  hill: '#1f2621',
  mountain: '#2b2436',
  house: '#3a3440',
  roof: '#4a2e2e',
  window: '#ffb45e',
  tree: '#1d3324',
  road: '#3a3742',
};

const NIGHT: WorldDef = {
  sky: { top: '#0b1030', horizon: '#d0704c', bottom: '#2a1a2a' },
  stars: true,
  background: '#1a1426',
  fog: '#6a3f4a',
  sun: { color: '#ffb36b', striped: false, size: 0.08, elevation: 0.02 },
  earth: false,
  aurora: false,
  weather: null,
  grid: null,
  asphalt: '#1c1d28',
  park: '#1e3326',
  parkGlow: '#2f5a3a',
  water: '#1a2a44',
  waterGlow: '#4a6a9a',
  canopy: ['#2f6b4a', '#3b7a52', '#2a5a40', '#4a8a5a', '#5a7a3a'],
  lamp: '#ffd08a',
  rail: '#a78bfa',
  land: DUSK_LAND,
};

export const WORLDS: Record<string, WorldDef & Visual> = {
  'world.night': { ...NIGHT, icon: Moon, swatch: 'linear-gradient(180deg,#0b1030 0%,#5a3a5a 45%,#d0704c 62%,#1f2621 66%,#1d1b26)' },
  'world.synthwave': {
    ...NIGHT,
    sky: { top: '#12002e', horizon: '#ff2e88', bottom: '#2a0845' },
    stars: true,
    background: '#12002e',
    fog: '#3b0a4f',
    sun: { color: '#ffb000', striped: true, size: 0.2, elevation: 0.08 },
    grid: '#ff2bd6',
    asphalt: '#14002b',
    park: '#2a0845',
    parkGlow: '#c026d3',
    water: '#0e1a6b',
    waterGlow: '#22d3ee',
    canopy: ['#e879f9', '#f472b6', '#22d3ee', '#a78bfa'],
    lamp: '#22d3ee',
    rail: '#ff2bd6',
    icon: Sunset,
    swatch: 'linear-gradient(180deg,#12002e 0%,#7e1d8f 45%,#ff2e88 60%,#ffb000 62%,#2a0845 63%)',
    land: { ground: '#1a0630', fields: ['#1d0736', '#220a3d', '#1a0630'], hill: '#2a0a4a', mountain: '#3b0d5c', house: '#1a0a2e', roof: '#2b0f45', window: '#22d3ee', tree: '#3b0d5c', road: '#14002b', grid: '#ff2bd6', trees: 0.35 },
  },
  'world.aurora': {
    ...NIGHT,
    sky: { top: '#020617', horizon: '#0f2b46', bottom: '#0b1d2e' },
    background: '#020617',
    fog: '#0f2b46',
    aurora: true,
    weather: { kind: 'snow', color: '#f1f5f9', amount: 1 },
    asphalt: '#c9d6e3',
    park: '#e2e8f0',
    parkGlow: '#94a3b8',
    water: '#7dd3fc',
    waterGlow: '#38bdf8',
    canopy: ['#065f46', '#047857', '#e2e8f0', '#0f766e'],
    lamp: '#fef3c7',
    rail: '#5eead4',
    icon: Sparkles,
    swatch: 'linear-gradient(180deg,#020617,#064e3b 40%,#34d399 55%,#020617 75%,#e2e8f0)',
    land: { ground: '#c9d6e3', fields: ['#dbe4ee', '#cfd9e4', '#e6edf4'], hill: '#b8c6d6', mountain: '#8fa3bb', house: '#3b4556', roof: '#e8eef5', window: '#ffd08a', tree: '#1f3b3a', road: '#9aa8b8' },
    sun: null,
  },
  'world.neonrain': {
    ...NIGHT,
    sky: { top: '#0a0412', horizon: '#5b1145', bottom: '#14061f' },
    stars: false,
    background: '#0a0412',
    fog: '#3a0b33',
    weather: { kind: 'rain', color: '#c4b5fd', amount: 1 },
    asphalt: '#0d0a18',
    park: '#1a0f2e',
    parkGlow: '#7c3aed',
    water: '#1e1b4b',
    waterGlow: '#f472b6',
    canopy: ['#a21caf', '#7c3aed', '#db2777'],
    lamp: '#f472b6',
    rail: '#22d3ee',
    icon: CloudRain,
    swatch: 'repeating-linear-gradient(100deg,transparent 0 6px,#c4b5fd33 6px 7px),linear-gradient(180deg,#0a0412,#5b1145 70%,#14061f)',
    land: { ground: '#120d1c', fields: ['#17121f', '#1a1424', '#15101d'], hill: '#1a1326', mountain: '#2a1438', house: '#241a30', roof: '#301c3c', window: '#ff5ab4', tree: '#12101c', road: '#0d0a18' },
    sun: null,
  },
  'world.desert': {
    ...NIGHT,
    sky: { top: '#1e1b4b', horizon: '#f59e0b', bottom: '#7c2d12' },
    stars: true,
    background: '#1e1b4b',
    fog: '#9a3412',
    sun: { color: '#fb923c', striped: false, size: 0.3, elevation: 0.05 },
    weather: { kind: 'dust', color: '#fdba74', amount: 0.6 },
    asphalt: '#7c4a21',
    park: '#a16207',
    parkGlow: '#ca8a04',
    water: '#0e7490',
    waterGlow: '#22d3ee',
    canopy: ['#65a30d', '#4d7c0f', '#84cc16'],
    lamp: '#fde68a',
    rail: '#f59e0b',
    icon: Sun,
    swatch: 'linear-gradient(180deg,#1e1b4b,#9a3412 50%,#f59e0b 60%,#c2410c 61%,#7c2d12)',
    land: { ground: '#7c4a21', fields: ['#9a5a26', '#8b5123', '#a4652e'], hill: '#a0602a', mountain: '#6b3416', house: '#c08a52', roof: '#8a4b20', window: '#ffcf7a', tree: '#4d5a22', road: '#5e3417' },
  },
  'world.sakura': {
    ...NIGHT,
    sky: { top: '#3b2a5c', horizon: '#fbcfe8', bottom: '#f5d0e6' },
    stars: false,
    background: '#3b2a5c',
    fog: '#f0abfc',
    sun: { color: '#fff1f2', striped: false, size: 0.12, elevation: 0.25 },
    weather: { kind: 'petals', color: '#f9a8d4', amount: 1 },
    asphalt: '#4a3a5a',
    park: '#86efac',
    parkGlow: '#22c55e',
    water: '#93c5fd',
    waterGlow: '#bfdbfe',
    canopy: ['#f9a8d4', '#fbcfe8', '#f472b6', '#fda4af'],
    lamp: '#fff1f2',
    rail: '#f9a8d4',
    icon: Flower2,
    swatch: 'radial-gradient(circle at 30% 60%,#f9a8d4 0 8px,transparent 9px),linear-gradient(180deg,#3b2a5c,#fbcfe8 70%,#f5d0e6)',
    land: { ground: '#5a4a62', fields: ['#6f8a5a', '#7d9a62', '#8aa06a'], hill: '#6c8a5c', mountain: '#9a7fb0', house: '#f5e6ee', roof: '#c25b7a', window: '#ffd9a8', tree: '#e9a6c6', road: '#4a3a5a' },
  },
  'world.lunar': {
    ...NIGHT,
    sky: null,
    stars: true,
    background: '#000000',
    fog: '#05070d',
    earth: true,
    asphalt: '#4b5563',
    park: '#374151',
    parkGlow: '#64748b',
    water: '#0f172a',
    waterGlow: '#38bdf8',
    canopy: ['#94a3b8', '#cbd5e1', '#38bdf8'],
    lamp: '#e0f2fe',
    rail: '#38bdf8',
    icon: Orbit,
    swatch: 'radial-gradient(circle at 70% 35%,#3b82f6 0 12px,#1e3a8a 13px,transparent 14px),linear-gradient(180deg,#000,#111827 70%,#6b7280)',
    land: { ground: '#5f636a', fields: ['#676b72', '#5c6067', '#70747b'], hill: '#7d8188', mountain: '#959aa1', house: '#cbd5e1', roof: '#e2e8f0', window: '#7dd3fc', tree: '#4b5563', road: '#3a3f47', trees: 0, craters: true, domes: true },
    sun: null,
  },
};

export const BUNDLE_VISUAL: Visual = { icon: Package, swatch: 'linear-gradient(135deg,#a78bfa,#f472b6,#fbbf24)' };

export function visualFor(id: string): Visual {
  return SKINS[id] ?? STYLES[id] ?? WORLDS[id] ?? BUNDLE_VISUAL;
}

export interface Loadout {
  skin: string;
  style: string;
  world: string;
}

export const DEFAULT_LOADOUT: Loadout = { skin: 'skin.neon', style: 'style.classic', world: 'world.night' };

export const skinDef = (id: string) => SKINS[id] ?? SKINS['skin.neon'];
export const worldDef = (id: string) => WORLDS[id] ?? WORLDS['world.night'];
export const styleId = (id: string): StyleId => (id in STYLES ? (id as StyleId) : 'style.classic');
