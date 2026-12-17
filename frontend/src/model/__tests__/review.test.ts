import { describe, expect, it } from 'vitest';
import { buildRepoModel } from '../repoModel';
import { computeReviewImpact, parsePullRequestUrl, type PullRequest } from '../review';
import type { FileNode } from '../../types';

const node = (path: string, complexity = 2): FileNode => ({
  id: path,
  path,
  directory: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
  depth: path.split('/').length - 1,
  loc: 100,
  complexity,
  concurrency: 0,
  imports: 0,
  role: 'source',
  analyzed: true,
});

const pr = (files: PullRequest['files']): PullRequest => ({
  repo: 'o/r',
  number: 1,
  title: 't',
  author: 'a',
  authorAvatar: '',
  state: 'open',
  draft: false,
  merged: false,
  url: '',
  baseRef: 'main',
  headRef: 'f',
  headSha: 'abc',
  additions: 0,
  deletions: 0,
  changedFiles: files.length,
  files,
});

describe('parsePullRequestUrl', () => {
  it('reads the usual pull request links', () => {
    expect(parsePullRequestUrl('https://github.com/facebook/react/pull/31234')).toEqual({ repo: 'facebook/react', number: 31234 });
    expect(parsePullRequestUrl('github.com/o/r.js/pull/5/files')).toEqual({ repo: 'o/r.js', number: 5 });
    expect(parsePullRequestUrl('o/r/pull/7?diff=split')).toEqual({ repo: 'o/r', number: 7 });
    expect(parsePullRequestUrl('o/r#9')).toEqual({ repo: 'o/r', number: 9 });
  });

  it('ignores plain repository links', () => {
    expect(parsePullRequestUrl('https://github.com/o/r')).toBeNull();
    expect(parsePullRequestUrl('o/r')).toBeNull();
    expect(parsePullRequestUrl('o/r/pull/0')).toBeNull();
  });
});

describe('computeReviewImpact', () => {
  // api.ts is imported by ui.ts and jobs.ts; util.ts by api.ts.
  const model = buildRepoModel(
    [node('src/api.ts', 40), node('src/ui.ts'), node('jobs/jobs.ts'), node('src/util.ts'), node('src/alone.ts')],
    [
      { sourceId: 'src/ui.ts', targetId: 'src/api.ts' },
      { sourceId: 'jobs/jobs.ts', targetId: 'src/api.ts' },
      { sourceId: 'src/api.ts', targetId: 'src/util.ts' },
    ],
  );

  it('marks changed files, their dependents, and files it cannot draw', () => {
    const impact = computeReviewImpact(
      model,
      pr([
        { path: 'src/api.ts', status: 'modified', additions: 10, deletions: 2, previousPath: null },
        { path: 'src/new.ts', status: 'added', additions: 30, deletions: 0, previousPath: null },
        { path: 'src/old.ts', status: 'removed', additions: 0, deletions: 50, previousPath: null },
      ]),
    );
    expect([...impact.status.keys()]).toEqual(['src/api.ts']);
    expect([...impact.impacted].sort()).toEqual(['jobs/jobs.ts', 'src/ui.ts']);
    expect(impact.unmapped).toBe(2);
    expect(impact.groupsTouched).toBe(2);
  });

  it('puts hotspots first: complex or widely imported files', () => {
    const impact = computeReviewImpact(
      model,
      pr([
        { path: 'src/alone.ts', status: 'modified', additions: 200, deletions: 0, previousPath: null },
        { path: 'src/api.ts', status: 'modified', additions: 1, deletions: 0, previousPath: null },
      ]),
    );
    expect(impact.files[0].path).toBe('src/api.ts');
    expect(impact.files[0].hotspot).toBe(true);
    expect(impact.files[0].dependents).toBe(2);
    expect(impact.files[1].hotspot).toBe(false);
    expect(impact.hotspots).toBe(1);
  });

  it('does not count a changed file as impacted by another change', () => {
    const impact = computeReviewImpact(
      model,
      pr([
        { path: 'src/api.ts', status: 'modified', additions: 1, deletions: 0, previousPath: null },
        { path: 'src/ui.ts', status: 'modified', additions: 1, deletions: 0, previousPath: null },
      ]),
    );
    expect(impact.impacted.has('src/ui.ts')).toBe(false);
    expect([...impact.impacted]).toEqual(['jobs/jobs.ts']);
  });
});
