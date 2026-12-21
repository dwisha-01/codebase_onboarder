export interface TreeFile {
  path: string;
  /** Set for files whose content was not analyzed (binary, too large, ...). */
  omittedReason?: string | null;
}

export interface TreeNode {
  name: string;
  /** Full path; directories have no trailing slash. */
  path: string;
  type: 'dir' | 'file';
  children: TreeNode[];
  omittedReason: string | null;
  /** Number of files below a directory (1 for a file). */
  fileCount: number;
}

const compareNodes = (a: TreeNode, b: TreeNode) =>
  a.type !== b.type
    ? a.type === 'dir'
      ? -1
      : 1
    : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/**
 * Builds a directory tree from forward-slash paths. Paths ending in "/" are omitted directories
 * (e.g. "node_modules/"), shown as empty folders with their reason.
 */
export function buildFileTree(files: TreeFile[]): TreeNode {
  const root: TreeNode = {
    name: '',
    path: '',
    type: 'dir',
    children: [],
    omittedReason: null,
    fileCount: 0,
  };
  const dirs = new Map<string, TreeNode>([['', root]]);
  const ensureDir = (dirPath: string): TreeNode => {
    const existing = dirs.get(dirPath);
    if (existing) return existing;
    const slash = dirPath.lastIndexOf('/');
    const parent = ensureDir(slash === -1 ? '' : dirPath.slice(0, slash));
    const node: TreeNode = {
      name: dirPath.slice(slash + 1),
      path: dirPath,
      type: 'dir',
      children: [],
      omittedReason: null,
      fileCount: 0,
    };
    parent.children.push(node);
    dirs.set(dirPath, node);
    return node;
  };
  for (const file of files) {
    if (file.path.endsWith('/')) {
      const dir = ensureDir(file.path.slice(0, -1));
      dir.omittedReason = file.omittedReason ?? null;
      continue;
    }
    const slash = file.path.lastIndexOf('/');
    const parent = ensureDir(slash === -1 ? '' : file.path.slice(0, slash));
    parent.children.push({
      name: file.path.slice(slash + 1),
      path: file.path,
      type: 'file',
      children: [],
      omittedReason: file.omittedReason ?? null,
      fileCount: 1,
    });
  }
  const finish = (node: TreeNode): number => {
    if (node.type === 'file') return 1;
    node.children.sort(compareNodes);
    node.fileCount = node.children.reduce((total, child) => total + finish(child), 0);
    return node.fileCount;
  };
  finish(root);
  return root;
}

/** Directories to expand so that `path` is visible: "a/b/c.ts" -> ["a", "a/b"]. */
export function ancestorsOf(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

/** Files whose path contains `query` (case-insensitive), capped at `limit`. */
export function filterFiles<T extends TreeFile>(
  files: T[],
  query: string,
  limit: number,
): { matches: T[]; total: number } {
  const needle = query.trim().toLowerCase();
  if (!needle) return { matches: [], total: 0 };
  const all = files.filter((f) => !f.path.endsWith('/') && f.path.toLowerCase().includes(needle));
  return { matches: all.slice(0, limit), total: all.length };
}
