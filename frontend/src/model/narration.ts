/**
 * Plain-language narration: what each tour stop shows, and what the note you're hearing means.
 * Pure functions (no DOM, no Tone.js), so they're unit tested.
 */
import { complexityLevel, type Section } from '../audio/composer';
import type { VoiceId } from '../audio/presets';
import { purposeOf } from './explain';
import type { FileInfo, RepoModel } from './repoModel';

export type ViewMode = 'city' | 'galaxy' | 'tree';

/** What each lead instrument is called, in words people know. */
export const VOICE_NAMES: Record<VoiceId, string> = {
  glass: 'glass bells',
  pluck: 'plucked strings',
  keys: 'electric piano',
  mallet: 'marimba',
  bright: 'bright synth',
  supersaw: 'synth lead',
  kalimba: 'kalimba',
  organ: 'organ',
  flute: 'flute',
  chip: 'retro chip synth',
  bell: 'soft bells',
};

/** How each view draws a file, a folder and a link, for captions. */
const NOUNS: Record<ViewMode, { file: string; files: string; folder: string; big: string; link: string }> = {
  city: { file: 'building', files: 'buildings', folder: 'district', big: 'taller', link: 'glowing cables' },
  galaxy: { file: 'planet', files: 'planets', folder: 'solar system', big: 'bigger', link: 'light trails' },
  tree: { file: 'blossom', files: 'blossoms', folder: 'branch', big: 'bigger', link: 'glowing threads' },
};

const name = (f: FileInfo) => f.path.split('/').pop() ?? f.path;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** "simple", "fairly simple", "complex", "very complex". */
export function complexityWord(cc: number): string {
  const l = complexityLevel(cc);
  return l < 0.25 ? 'simple' : l < 0.5 ? 'fairly simple' : l < 0.75 ? 'complex' : 'very complex';
}

export interface Caption {
  headline: string;
  /** Two or three short sentences. */
  body: string[];
}

/** The caption for one tour stop. */
export function sectionCaption(section: Pick<Section, 'kind' | 'groupKey' | 'title'>, model: RepoModel, mode: ViewMode, voice?: VoiceId): Caption {
  const n = NOUNS[mode];
  const files = [...model.files.values()];
  if (section.kind === 'overview') {
    const loc = files.reduce((s, f) => s + f.loc, 0);
    return {
      headline: 'How to read this',
      body: [
        `Every ${n.file} is a file: ${n.big} means more code, and fancier means more complex code.`,
        `The ${n.link} show which files use each other. Each ${n.folder} is a folder.`,
        `This repo: ${plural(files.length, 'file')} in ${plural(model.groups.length, 'folder')}, ${plural(loc, 'line')} of code. Each file plays its own notes as the tour visits it.`,
      ],
    };
  }
  const group = section.groupKey ? model.groupIndex.get(section.groupKey) : undefined;
  if (section.kind === 'hub') {
    const hub = files.sort((a, b) => b.degree - a.degree)[0];
    if (!hub) return { headline: section.title, body: [] };
    return {
      headline: `${name(hub)}: the hub`,
      body: [
        `More files are connected to ${name(hub)} than to any other: it uses ${plural(hub.deps.length, 'file')} and ${plural(hub.dependents.length, 'file')} use it.`,
        `Listen: the melody keeps coming back to it, the way the code does.`,
      ],
    };
  }
  if (!group) return { headline: section.title, body: [] };
  const members = group.files.map((id) => model.files.get(id)).filter((f): f is FileInfo => !!f);
  const biggest = [...members].sort((a, b) => b.loc - a.loc)[0];
  const hardest = [...members].sort((a, b) => b.complexity - a.complexity)[0];
  // Which other folder this one talks to most.
  const talk = new Map<string, number>();
  for (const f of members) for (const d of [...f.deps, ...f.dependents]) {
    const g = model.files.get(d)?.group;
    if (g && g !== group.key) talk.set(g, (talk.get(g) ?? 0) + 1);
  }
  const friend = [...talk.entries()].sort((a, b) => b[1] - a[1])[0];
  const body = [purposeOf(group.key, members)];
  const facts = [`${plural(members.length, 'file')}, ${plural(group.totalLoc, 'line')}`];
  if (biggest) facts.push(`the ${n.big === 'taller' ? 'tallest' : 'biggest'} ${n.file} is ${name(biggest)}`);
  if (hardest && hardest !== biggest && complexityLevel(hardest.complexity) >= 0.5) facts.push(`the most complex is ${name(hardest)}`);
  body.push(`${facts.join('; ')}.`);
  if (friend) body.push(`It works most closely with ${model.groupIndex.get(friend[0])?.label ?? friend[0]}.`);
  if (voice && VOICE_NAMES[voice]) body.push(`You're hearing it on ${VOICE_NAMES[voice]}.`);
  return { headline: group.label, body };
}

/** One line for the note that's playing: the file, and what about it you can hear. */
export function noteCaption(file: FileInfo, from: FileInfo | null): string {
  const l = complexityLevel(file.complexity);
  const cx = complexityWord(file.complexity);
  // Same thresholds as the composer (see describeFile): calm steps, moderate leaps, wide leaps.
  const leap = l < 0.3 ? 'small steps' : l < 0.6 ? 'some jumps' : 'big jumps';
  const length = file.loc >= 500 ? 'long notes' : file.loc >= 60 ? 'medium notes' : 'short notes';
  const parts = [`${plural(file.loc, 'line')} → ${length}`, `${cx} → ${leap}`];
  if (from) parts.push(`uses or is used by ${name(from)}`);
  return `${name(file)}: ${parts.join(' · ')}`;
}
