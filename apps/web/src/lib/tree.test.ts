import { describe, expect, it } from 'vitest';
import { ancestorsOf, buildFileTree, filterFiles } from './tree';

describe('buildFileTree', () => {
  it('nests files, sorts folders first and counts files', () => {
    const tree = buildFileTree([
      { path: 'src/b.ts' },
      { path: 'README.md' },
      { path: 'src/lib/a.ts' },
      { path: 'node_modules/', omittedReason: 'ignored_directory' },
    ]);
    expect(tree.children.map((c) => c.name)).toEqual(['node_modules', 'src', 'README.md']);
    const src = tree.children[1]!;
    expect(src.fileCount).toBe(2);
    expect(src.children.map((c) => c.path)).toEqual(['src/lib', 'src/b.ts']);
    expect(tree.children[0]!.omittedReason).toBe('ignored_directory');
    expect(tree.fileCount).toBe(3);
  });
});

describe('ancestorsOf / filterFiles', () => {
  it('lists the folders to expand', () => {
    expect(ancestorsOf('a/b/c.ts')).toEqual(['a', 'a/b']);
    expect(ancestorsOf('c.ts')).toEqual([]);
  });
  it('filters by name case-insensitively with a limit', () => {
    const files = [
      { path: 'src/App.tsx' },
      { path: 'src/app.test.tsx' },
      { path: 'docs/guide.md' },
    ];
    expect(filterFiles(files, 'APP', 10).matches.map((f) => f.path)).toEqual([
      'src/App.tsx',
      'src/app.test.tsx',
    ]);
    expect(filterFiles(files, 'app', 1)).toMatchObject({ total: 2 });
    expect(filterFiles(files, 'app', 1).matches).toHaveLength(1);
  });
});
