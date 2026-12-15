import { apiFetch } from '../api/http';
import type { FileNode, RepoMeta } from '../types';
import { createStore } from './store';

/**
 * What teams want to know about their code, from GitHub (through the backend):
 *  - churn: how often each file changed in the last year. With complexity it marks the risky spots.
 *  - pull requests: which files an open pull request changes, so the city can show (and play) it.
 */

export interface PullFile {
  path: string;
  status: 'added' | 'removed' | 'modified' | 'renamed' | string;
  additions: number;
  deletions: number;
  previousPath?: string;
}

export interface PullRequest {
  number: number;
  title: string;
  state: string;
  author: string;
  url: string | null;
  files: PullFile[];
}

export interface PullSummary {
  number: number;
  title: string;
  author: string;
}

interface InsightState {
  repo: string | null;
  churn: Record<string, number> | null;
  churnState: 'idle' | 'loading' | 'ready' | 'error';
  churnError: string | null;
  pulls: PullSummary[] | null;
  pull: PullRequest | null;
  pullState: 'idle' | 'loading' | 'ready' | 'error';
  pullError: string | null;
  /** Show the city as it would be after the pull request (true) or as it is now. */
  pullAfter: boolean;
}

const initial: InsightState = {
  repo: null,
  churn: null,
  churnState: 'idle',
  churnError: null,
  pulls: null,
  pull: null,
  pullState: 'idle',
  pullError: null,
  pullAfter: true,
};

export const insightStore = createStore<InsightState>(initial);

/** A new repo was opened: forget the last one's insight. */
export function resetInsight(repo: string | null) {
  if (insightStore.get().repo !== repo) insightStore.set({ ...initial, repo });
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
  return body as T;
}

/** Loads churn for the repo's files (once per repo). */
export async function loadChurn(meta: RepoMeta, paths: string[]) {
  const s = insightStore.get();
  if (s.repo === meta.repoName && (s.churnState === 'loading' || s.churnState === 'ready')) return;
  insightStore.set({ repo: meta.repoName, churnState: 'loading', churnError: null });
  try {
    const churn = await json<Record<string, number>>(
      await apiFetch('/api/insight/churn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: meta.repoName, paths: paths.slice(0, 200), privateRepo: !!meta.privateRepo }),
      }),
    );
    if (insightStore.get().repo === meta.repoName) insightStore.set({ churn, churnState: 'ready' });
  } catch (e) {
    if (insightStore.get().repo === meta.repoName) insightStore.set({ churnState: 'error', churnError: (e as Error).message });
  }
}

/** Risk of a file, 0–1: complex and changed often. Null until churn has loaded. */
export function riskOf(path: string, complexityLevel: number): number | null {
  const churn = insightStore.get().churn;
  if (!churn) return null;
  const max = Math.max(1, ...Object.values(churn));
  const c = churn[path] ?? 0;
  // log scale: a file changed 40 times isn't 40× riskier than one changed once.
  return complexityLevel * (Math.log(1 + c) / Math.log(1 + max));
}

/** The riskiest files (highest complexity × churn), for the inspector and the risk list. */
export function topRisks(files: { path: string; id: string; level: number }[], n = 5) {
  return files
    .map((f) => ({ ...f, risk: riskOf(f.path, f.level) ?? 0, changes: insightStore.get().churn?.[f.path] ?? 0 }))
    .filter((f) => f.risk > 0)
    .sort((a, b) => b.risk - a.risk)
    .slice(0, n);
}

export async function loadPulls(meta: RepoMeta) {
  try {
    const pulls = await json<PullSummary[]>(
      await fetch(`/api/insight/pulls?repo=${encodeURIComponent(meta.repoName)}&privateRepo=${!!meta.privateRepo}`, { credentials: 'same-origin' }),
    );
    insightStore.set({ pulls });
  } catch {
    insightStore.set({ pulls: [] });
  }
}

export async function openPull(meta: RepoMeta, number: number) {
  insightStore.set({ pullState: 'loading', pullError: null, pullAfter: true });
  try {
    const pull = await json<PullRequest>(
      await fetch(`/api/insight/pull?repo=${encodeURIComponent(meta.repoName)}&number=${number}&privateRepo=${!!meta.privateRepo}`, {
        credentials: 'same-origin',
      }),
    );
    insightStore.set({ pull, pullState: 'ready' });
  } catch (e) {
    insightStore.set({ pull: null, pullState: 'error', pullError: (e as Error).message });
  }
}

export function closePull() {
  insightStore.set({ pull: null, pullState: 'idle', pullError: null });
}

/**
 * The files as they would be after the pull request: changed files grow or shrink by the lines added and
 * removed, new files appear (as analysed source files) and removed files go.
 */
export function applyPull(nodes: FileNode[], pull: PullRequest): FileNode[] {
  const byPath = new Map(pull.files.map((f) => [f.path, f]));
  const out: FileNode[] = [];
  for (const n of nodes) {
    const f = byPath.get(n.path);
    if (!f) out.push(n);
    else if (f.status === 'removed') continue;
    else out.push({ ...n, loc: Math.max(1, n.loc + f.additions - f.deletions) });
  }
  const known = new Set(nodes.map((n) => n.path));
  for (const f of pull.files) {
    if (known.has(f.path) || f.status === 'removed' || !/\.(java|tsx?|jsx?|mjs|py|go|rs|c|cc|cpp|h|hpp|cs|kt|swift|rb|php|scala)$/.test(f.path)) continue;
    const directory = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    out.push({
      id: f.path,
      path: f.path,
      directory,
      depth: f.path.split('/').length - 1,
      loc: Math.max(5, f.additions),
      complexity: 1 + Math.round(f.additions / 12),
      concurrency: 0,
      imports: 0,
      role: /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\./.test(f.path) ? 'test' : 'source',
      analyzed: true,
    });
  }
  return out;
}

/** How much a pull request changes a file, 0–1 (0 = untouched), for the "change" colour. */
export function changeOf(path: string): number {
  const pull = insightStore.get().pull;
  if (!pull) return 0;
  const f = pull.files.find((x) => x.path === path);
  if (!f) return 0;
  const max = Math.max(1, ...pull.files.map((x) => x.additions + x.deletions));
  return 0.35 + 0.65 * Math.sqrt((f.additions + f.deletions) / max);
}
