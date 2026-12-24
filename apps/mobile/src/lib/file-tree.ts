export interface TreeFolder {
  kind: 'folder';
  name: string;
  /** Full path, e.g. "src/lib". */
  path: string;
  children: TreeNode[];
  /** Files anywhere below this folder. */
  fileCount: number;
}

export interface TreeFile<T> {
  kind: 'file';
  name: string;
  path: string;
  file: T;
}

export type TreeNode<T = unknown> = TreeFolder | TreeFile<T>;

export interface TreeRow<T = unknown> {
  node: TreeNode<T>;
  depth: number;
  expanded: boolean;
}

/** Builds a folder tree from repository paths; folders first, then files, each A–Z. */
export function buildTree<T extends { path: string }>(files: readonly T[]): TreeFolder {
  const root: TreeFolder = { kind: 'folder', name: '', path: '', children: [], fileCount: 0 };
  for (const file of files) {
    const parts = file.path.split('/');
    let folder = root;
    folder.fileCount++;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/');
      let next = folder.children.find(
        (c): c is TreeFolder => c.kind === 'folder' && c.path === path,
      );
      if (!next) {
        next = { kind: 'folder', name: parts[i]!, path, children: [], fileCount: 0 };
        folder.children.push(next);
      }
      next.fileCount++;
      folder = next;
    }
    folder.children.push({ kind: 'file', name: parts.at(-1)!, path: file.path, file });
  }
  const sort = (folder: TreeFolder) => {
    folder.children.sort((a, b) =>
      a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.name.localeCompare(b.name),
    );
    for (const child of folder.children) if (child.kind === 'folder') sort(child);
  };
  sort(root);
  return root;
}

/** The rows to show: children of expanded folders only, in tree order. */
export function visibleRows<T>(root: TreeFolder, expanded: ReadonlySet<string>): TreeRow<T>[] {
  const rows: TreeRow<T>[] = [];
  const walk = (folder: TreeFolder, depth: number) => {
    for (const node of folder.children) {
      const open = node.kind === 'folder' && expanded.has(node.path);
      rows.push({ node: node as TreeNode<T>, depth, expanded: open });
      if (node.kind === 'folder' && open) walk(node, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

/** Folders to open so that `path` is visible (all its parent folders). */
export function parentFolders(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}
