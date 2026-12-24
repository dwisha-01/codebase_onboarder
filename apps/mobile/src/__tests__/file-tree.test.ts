import { buildTree, parentFolders, visibleRows } from '@/lib/file-tree';

const files = ['src/lib/b.ts', 'README.md', 'src/a.ts', 'src/lib/a.ts', 'docs/x.md'].map(
  (path) => ({
    path,
  }),
);

describe('file tree', () => {
  it('puts folders first, then files, each A–Z, with file counts', () => {
    const tree = buildTree(files);
    expect(tree.fileCount).toBe(5);
    expect(tree.children.map((c) => c.name)).toEqual(['docs', 'src', 'README.md']);
    const src = tree.children[1]!;
    expect(src.kind === 'folder' && src.fileCount).toBe(3);
  });

  it('shows only the children of open folders, with their depth', () => {
    const tree = buildTree(files);
    expect(visibleRows(tree, new Set()).map((r) => r.node.path)).toEqual([
      'docs',
      'src',
      'README.md',
    ]);
    const open = visibleRows(tree, new Set(['src', 'src/lib']));
    expect(open.map((r) => [r.node.path, r.depth])).toEqual([
      ['docs', 0],
      ['src', 0],
      ['src/lib', 1],
      ['src/lib/a.ts', 2],
      ['src/lib/b.ts', 2],
      ['src/a.ts', 1],
      ['README.md', 0],
    ]);
    expect(open.find((r) => r.node.path === 'src')?.expanded).toBe(true);
  });

  it('lists the folders to open to reveal a file', () => {
    expect(parentFolders('a/b/c.ts')).toEqual(['a', 'a/b']);
    expect(parentFolders('c.ts')).toEqual([]);
  });
});
