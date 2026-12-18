import type { RepoModel } from './repoModel';
import { complexityLevel } from '../audio/composer';

/** GitHub's file statuses for a pull request. */
export type ChangeStatus = 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed' | 'unchanged';

export interface ChangedFile {
  path: string;
  status: ChangeStatus;
  additions: number;
  deletions: number;
  previousPath: string | null;
}

/** GET /api/review. */
export interface PullRequest {
  repo: string;
  number: number;
  title: string;
  author: string;
  authorAvatar: string;
  state: 'open' | 'closed';
  draft: boolean;
  merged: boolean;
  url: string;
  baseRef: string;
  headRef: string;
  headSha: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  files: ChangedFile[];
  /** The repo's CODEOWNERS file on the base branch, if it has one. */
  codeowners?: string | null;
  codeownersPath?: string | null;
}

export interface PullRequestRef {
  repo: string;
  number: number;
}

/**
 * "https://github.com/o/r/pull/12", "github.com/o/r/pull/12/files", "o/r/pull/12" or "o/r#12" → { repo, number }.
 * Anything else (a plain repo link) → null.
 */
export function parsePullRequestUrl(raw: string): PullRequestRef | null {
  const t = raw.trim().replace(/^https?:\/\//i, '').replace(/^(www\.)?github\.com\//i, '');
  const m = /^([A-Za-z0-9][\w-]*)\/([\w.-]+?)(?:\/pulls?\/|#)(\d+)(?:[/?#].*)?$/.exec(t);
  if (!m) return null;
  const number = Number(m[3]);
  return number > 0 ? { repo: `${m[1]}/${m[2]}`, number } : null;
}

export interface ReviewFile extends ChangedFile {
  /** Present on the map (removed files, and files beyond the sampling cap, are not). */
  mapped: boolean;
  /** Files on the map that import this one: what this change can break. */
  dependents: number;
  /** Branch-heavy or widely imported: worth a closer look. */
  hotspot: boolean;
  complexity: number;
}

export interface ReviewImpact {
  /** Change status of every changed file on the map, by file id. */
  status: Map<string, ChangeStatus>;
  /** Unchanged files that import a changed file (the blast radius). */
  impacted: Set<string>;
  /** Changed files, riskiest first. */
  files: ReviewFile[];
  /** Folders (map districts) the PR touches, directly or through the blast radius. */
  groupsTouched: number;
  /** Changed files that aren't drawn (removed, or past the sampling cap). */
  unmapped: number;
  hotspots: number;
}

const HOTSPOT_COMPLEXITY = 0.6;
const HOTSPOT_DEPENDENTS = 3;

/** Lays a pull request over the map: what changed, what depends on it, and which changes deserve attention. */
export function computeReviewImpact(model: RepoModel, pr: PullRequest): ReviewImpact {
  const status = new Map<string, ChangeStatus>();
  for (const f of pr.files) {
    if (f.status !== 'removed' && model.files.has(f.path)) status.set(f.path, f.status);
  }

  const impacted = new Set<string>();
  for (const id of status.keys()) {
    for (const dep of model.files.get(id)?.dependents ?? []) {
      if (!status.has(dep)) impacted.add(dep);
    }
  }

  const groups = new Set<string>();
  for (const id of [...status.keys(), ...impacted]) {
    const g = model.files.get(id)?.group;
    if (g) groups.add(g);
  }

  const files: ReviewFile[] = pr.files.map((f) => {
    const info = f.status === 'removed' ? undefined : model.files.get(f.path);
    const dependents = info?.dependents.length ?? 0;
    const complexity = info ? complexityLevel(info.complexity) : 0;
    return {
      ...f,
      mapped: !!info,
      dependents,
      complexity,
      hotspot: !!info && (complexity >= HOTSPOT_COMPLEXITY || dependents >= HOTSPOT_DEPENDENTS),
    };
  });
  // Riskiest first: hotspots, then by how much depends on the file, then by size of the change.
  files.sort(
    (a, b) =>
      Number(b.hotspot) - Number(a.hotspot) ||
      b.dependents - a.dependents ||
      b.additions + b.deletions - (a.additions + a.deletions) ||
      a.path.localeCompare(b.path),
  );

  return {
    status,
    impacted,
    files,
    groupsTouched: groups.size,
    unmapped: files.filter((f) => !f.mapped).length,
    hotspots: files.filter((f) => f.hotspot).length,
  };
}

export const CHANGE_COLORS: Record<'added' | 'modified' | 'renamed' | 'impacted' | 'unchanged', string> = {
  added: '#7ccf8a',
  modified: '#f2d16b',
  renamed: '#cfe3f2',
  // Rose: code that wasn't touched but could break.
  impacted: '#ff7b8a',
  unchanged: '#24507e',
};

/** Colour key for a change status (copied/changed draw like modified). */
export function changeColorKey(status: ChangeStatus): keyof typeof CHANGE_COLORS {
  if (status === 'added') return 'added';
  if (status === 'renamed') return 'renamed';
  return 'modified';
}
