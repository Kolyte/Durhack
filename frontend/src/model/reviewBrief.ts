import type { RepoModel } from './repoModel';
import type { ReviewImpact, ReviewFile } from './review';

/**
 * The review brief: how big and how risky a pull request is, the order to read it in,
 * and whether it splits into independent parts. Thresholds come from code review research:
 * - Reviewers find the most defects per line below ~200 changed lines, and detection drops past ~400
 *   (SmartBear/Cisco study of 2,500 reviews).
 * - Google's engineering practices: ~100 lines is a reasonable change, 1,000 is usually too large.
 * - Effective review runs at roughly 300–500 lines an hour, for at most 60–90 minutes at a time.
 */

export type SizeBand = 'small' | 'medium' | 'large' | 'very large';
export type RiskLevel = 'low' | 'medium' | 'high';

export interface ReviewPart {
  /** Short label: the folder the part's files share. */
  label: string;
  paths: string[];
  lines: number;
}

export interface ReviewBrief {
  /** Lines added + deleted, without lockfiles and generated files. */
  lines: number;
  /** Lines in lockfiles and generated files, left out of the estimate. */
  generatedLines: number;
  size: SizeBand;
  /** Rough focused review time, in minutes [low, high]. */
  minutes: [number, number];
  risk: RiskLevel;
  /** Why the risk is what it is, most important first. */
  reasons: string[];
  /** Changed files in a sensible reading order: what others build on comes first. */
  readingOrder: string[];
  /** Independent groups of changes. More than one means the PR could be split. */
  parts: ReviewPart[];
  /** Splitting is worth suggesting: the PR is large and has independent parts. */
  suggestSplit: boolean;
}

const GENERATED = [
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum|uv\.lock)$/,
  /\.min\.(js|css)$/,
  /\.snap$/,
  /(^|\/)(dist|build|vendor|__generated__|generated)\//,
  /\.(pb|g)\.(go|dart|ts)$/,
];

export function isGenerated(path: string): boolean {
  return GENERATED.some((re) => re.test(path));
}

export function sizeBand(lines: number): SizeBand {
  if (lines <= 200) return 'small';
  if (lines <= 400) return 'medium';
  if (lines <= 1000) return 'large';
  return 'very large';
}

/** 300–500 lines an hour, never less than 5 minutes; rounded to 5. */
export function reviewMinutes(lines: number): [number, number] {
  const round = (m: number) => Math.max(5, Math.round(m / 5) * 5);
  return [round((lines / 500) * 60), round((lines / 300) * 60)];
}

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** "src/api/client.test.ts" → "client", so tests pair with the file they test. */
function stem(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.(test|spec|tests|stories)(?=\.)/, '').replace(/(_test|Test|Tests|Spec)(?=\.)/, '').replace(/\.[^.]+$/, '').toLowerCase();
}

function commonDir(paths: string[]): string {
  const dirs = paths.map((p) => dirOf(p).split('/').filter(Boolean));
  if (dirs.length === 0) return '';
  const first = dirs[0];
  let n = first.length;
  for (const d of dirs) {
    let i = 0;
    while (i < n && i < d.length && d[i] === first[i]) i++;
    n = i;
  }
  return first.slice(0, n).join('/');
}

/** Names a group by its folders ("src/api + test"), or the folder they share when there are many. */
function partLabel(paths: string[]): string {
  const dirs = [...new Set(paths.map((p) => dirOf(p) || '(root)'))].sort();
  if (dirs.length <= 3) return dirs.join(' + ');
  const shared = commonDir(paths);
  if (shared) return `${shared}/…`;
  const tops = [...new Set(paths.map((p) => (p.includes('/') ? p.slice(0, p.indexOf('/')) : '(root)')))].sort();
  return tops.length > 3 ? `${tops.slice(0, 3).join(' + ')} + more` : tops.join(' + ');
}

/**
 * Groups changed files that belong together: they import each other, sit in the same folder,
 * or one is the other's test. What's left are independent parts that could be separate PRs.
 */
export function splitIntoParts(model: RepoModel, files: ReviewFile[]): ReviewPart[] {
  // Lockfiles and generated files go with whatever changed them, so they never form a part of their own.
  const live = files.filter((f) => !isGenerated(f.path));
  const parent = new Map<string, string>(live.map((f) => [f.path, f.path]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const byDir = new Map<string, string>();
  const byStem = new Map<string, string>();
  for (const f of live) {
    const d = dirOf(f.path);
    if (byDir.has(d)) union(f.path, byDir.get(d)!);
    else byDir.set(d, f.path);
    const s = stem(f.path);
    if (byStem.has(s)) union(f.path, byStem.get(s)!);
    else byStem.set(s, f.path);
    for (const dep of model.files.get(f.path)?.deps ?? []) {
      if (parent.has(dep)) union(f.path, dep);
    }
  }

  const groups = new Map<string, ReviewFile[]>();
  for (const f of live) {
    const r = find(f.path);
    groups.set(r, [...(groups.get(r) ?? []), f]);
  }
  return [...groups.values()]
    .map((g) => ({
      label: partLabel(g.map((f) => f.path)),
      paths: g.map((f) => f.path),
      lines: g.reduce((n, f) => n + f.additions + f.deletions, 0),
    }))
    .sort((a, b) => b.lines - a.lines || a.label.localeCompare(b.label));
}

/**
 * Reading order: files that other changed files import come first (read the foundation, then what builds
 * on it, like a stack of PRs read bottom to top). Ties keep the riskiest-first order. Files that aren't
 * on the map follow, removed files last.
 */
export function readingOrder(model: RepoModel, files: ReviewFile[]): string[] {
  const mapped = files.filter((f) => f.mapped).map((f) => f.path);
  const inSet = new Set(mapped);
  const rank = new Map(mapped.map((p, i) => [p, i]));
  // Edges: dependency → dependent, inside the changed set.
  const waiting = new Map<string, number>(mapped.map((p) => [p, 0]));
  const next = new Map<string, string[]>();
  for (const p of mapped) {
    for (const dep of model.files.get(p)?.deps ?? []) {
      if (!inSet.has(dep) || dep === p) continue;
      waiting.set(p, waiting.get(p)! + 1);
      next.set(dep, [...(next.get(dep) ?? []), p]);
    }
  }
  const ready = mapped.filter((p) => waiting.get(p) === 0);
  const out: string[] = [];
  const done = new Set<string>();
  const byRank = (a: string, b: string) => rank.get(a)! - rank.get(b)!;
  while (out.length < mapped.length) {
    ready.sort(byRank);
    // A cycle leaves nothing ready: take the riskiest remaining file and carry on.
    const p = ready.shift() ?? mapped.find((m) => !done.has(m))!;
    if (done.has(p)) continue;
    done.add(p);
    out.push(p);
    for (const n of next.get(p) ?? []) {
      waiting.set(n, waiting.get(n)! - 1);
      if (waiting.get(n) === 0 && !done.has(n)) ready.push(n);
    }
  }
  const unmapped = files.filter((f) => !f.mapped && f.status !== 'removed').map((f) => f.path);
  const removed = files.filter((f) => f.status === 'removed').map((f) => f.path);
  return [...out, ...unmapped, ...removed];
}

export function computeReviewBrief(model: RepoModel, impact: ReviewImpact): ReviewBrief {
  let lines = 0;
  let generatedLines = 0;
  for (const f of impact.files) {
    const n = f.additions + f.deletions;
    if (isGenerated(f.path)) generatedLines += n;
    else lines += n;
  }
  const size = sizeBand(lines);
  const parts = splitIntoParts(model, impact.files);

  // Score the risk from size, hotspots, blast radius and spread, and say why.
  let score = 0;
  const reasons: string[] = [];
  const sizeScore = { small: 0, medium: 1, large: 2, 'very large': 3 }[size];
  score += sizeScore;
  if (size === 'very large') reasons.push(`${lines.toLocaleString()} changed lines: too much to review well in one sitting`);
  else if (size === 'large') reasons.push(`${lines.toLocaleString()} changed lines: past the ~400 where reviewers start missing defects`);
  else if (size === 'medium') reasons.push(`${lines} changed lines: reviewable, but near the ~400 line limit`);

  if (impact.hotspots > 0) {
    score += impact.hotspots >= 3 ? 2 : 1;
    reasons.push(
      impact.hotspots === 1 ? 'Touches a hotspot (a complex or widely imported file)' : `Touches ${impact.hotspots} hotspots (complex or widely imported files)`,
    );
  }
  const blast = impact.impacted.size;
  if (blast >= 5) {
    score += blast >= 15 ? 2 : 1;
    reasons.push(`${blast} unchanged files import changed code and could break`);
  }
  if (impact.groupsTouched >= 4) {
    score += 1;
    reasons.push(`Reaches across ${impact.groupsTouched} folders`);
  }
  if (impact.files.some((f) => f.status === 'removed')) {
    reasons.push('Deletes files: check nothing still relies on them');
  }
  const risk: RiskLevel = score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low';
  if (reasons.length === 0) reasons.push('Small, contained change');

  return {
    lines,
    generatedLines,
    size,
    minutes: reviewMinutes(lines),
    risk,
    reasons,
    readingOrder: readingOrder(model, impact.files),
    parts,
    suggestSplit: parts.length > 1 && (size === 'large' || size === 'very large'),
  };
}
