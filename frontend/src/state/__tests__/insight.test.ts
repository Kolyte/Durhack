import { describe, expect, it } from 'vitest';
import type { FileNode } from '../../types';
import { applyPull, changeOf, closePull, insightStore, riskOf, topRisks } from '../insight';

const node = (path: string, loc: number): FileNode => ({
  id: path,
  path,
  directory: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
  depth: path.split('/').length - 1,
  loc,
  complexity: 10,
  concurrency: 0,
  imports: 0,
  role: 'source',
  analyzed: true,
});

describe('pull requests on the city', () => {
  const pull = {
    number: 7,
    title: 'x',
    state: 'open',
    author: 'ada',
    url: null,
    files: [
      { path: 'src/a.ts', status: 'modified', additions: 50, deletions: 10 },
      { path: 'src/b.ts', status: 'removed', additions: 0, deletions: 100 },
      { path: 'src/new.ts', status: 'added', additions: 80, deletions: 0 },
      { path: 'README.md', status: 'modified', additions: 3, deletions: 0 },
    ],
  };

  it('grows changed files, removes deleted ones and adds new source files', () => {
    const after = applyPull([node('src/a.ts', 100), node('src/b.ts', 100), node('src/c.ts', 40)], pull);
    expect(after.map((n) => [n.path, n.loc])).toEqual([
      ['src/a.ts', 140],
      ['src/c.ts', 40],
      ['src/new.ts', 80],
    ]);
  });

  it('colours changed files by how much they change', () => {
    insightStore.set({ pull });
    expect(changeOf('src/c.ts')).toBe(0);
    expect(changeOf('src/b.ts')).toBe(1);
    expect(changeOf('src/a.ts')).toBeGreaterThan(0.35);
    closePull();
    expect(changeOf('src/a.ts')).toBe(0);
  });
});

describe('risky spots', () => {
  it('needs churn, then ranks complex files that change often', () => {
    insightStore.set({ churn: null });
    expect(riskOf('a', 1)).toBeNull();
    insightStore.set({ churn: { a: 40, b: 1, c: 40 } });
    expect(riskOf('a', 1)).toBeCloseTo(1);
    const top = topRisks([
      { id: 'a', path: 'a', level: 0.2 },
      { id: 'b', path: 'b', level: 1 },
      { id: 'c', path: 'c', level: 0.9 },
    ]);
    expect(top[0].id).toBe('c');
  });
});
