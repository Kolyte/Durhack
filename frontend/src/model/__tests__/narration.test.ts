import { describe, expect, it } from 'vitest';
import { buildSections } from '../../audio/composer';
import type { FileNode } from '../../types';
import { complexityWord, noteCaption, sectionCaption } from '../narration';
import { buildRepoModel } from '../repoModel';

const file = (path: string, extra: Partial<FileNode> = {}): FileNode => ({
  id: path, path, directory: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
  depth: path.split('/').length - 1, loc: 120, complexity: 10, concurrency: 0, imports: 1,
  role: 'source', analyzed: true, ...extra,
});

const model = buildRepoModel(
  [
    file('lib/app.js', { loc: 600, complexity: 60 }),
    file('lib/router/index.js'),
    file('lib/router/layer.js'),
    file('lib/view.js', { loc: 40, complexity: 2 }),
    file('test/app.test.js', { role: 'test' }),
  ],
  [
    { sourceId: 'lib/app.js', targetId: 'lib/router/index.js' },
    { sourceId: 'lib/router/index.js', targetId: 'lib/router/layer.js' },
    { sourceId: 'lib/app.js', targetId: 'lib/view.js' },
    { sourceId: 'test/app.test.js', targetId: 'lib/app.js' },
  ],
);

describe('narration', () => {
  it("explains how to read the view at the overview stop, in that view's words", () => {
    const overview = buildSections(model)[0];
    const city = sectionCaption(overview, model, 'city');
    expect(city.headline).toBe('How to read this');
    expect(city.body.join(' ')).toContain('building');
    expect(city.body.join(' ')).toContain('5 files');
    expect(sectionCaption(overview, model, 'galaxy').body.join(' ')).toContain('planet');
  });

  it('names the biggest file, the instrument and a neighbouring folder at a folder stop', () => {
    const dir = buildSections(model).find((s) => s.kind === 'directory' && s.groupKey && model.groupIndex.get(s.groupKey)?.files.includes('lib/app.js'));
    expect(dir).toBeDefined();
    const c = sectionCaption(dir!, model, 'city', 'xylophone');
    expect(c.body.join(' ')).toContain('app.js');
    expect(c.body.join(' ')).toContain('xylophone');
  });

  it('says what you hear for a note', () => {
    const app = model.files.get('lib/app.js')!;
    const view = model.files.get('lib/view.js')!;
    expect(noteCaption(app, view)).toMatch(/^app\.js: 600 lines → long notes · .* → (some|big) jumps · uses or is used by view\.js$/);
    expect(noteCaption(view, null)).toContain('small steps');
    expect(complexityWord(1)).toBe('simple');
  });
});
