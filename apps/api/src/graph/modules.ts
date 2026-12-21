import type { ModuleEdge, ModuleGroup } from '@onboarder/shared';

export const ROOT_MODULE = '(root)';
const MAX_FILES_PER_GROUP = 200;

/** The module (directory prefix of `level` segments) a file belongs to. */
export function moduleOf(path: string, level: number): string {
  const dirs = path.split('/').slice(0, -1);
  return dirs.length === 0 ? ROOT_MODULE : dirs.slice(0, level).join('/');
}

export interface ModuleFile {
  path: string;
  language: string | null;
  fanIn: number;
  fanOut: number;
}

export interface ModuleImport {
  source: string;
  target: string;
  line: number;
  typeOnly: boolean;
}

/**
 * Groups files by directory and aggregates file-to-file imports into module-to-module edges
 * (with counts and the underlying imports, capped per edge). Imports inside a module are counted
 * on the module, not drawn.
 */
export function buildModules(
  files: ModuleFile[],
  imports: ModuleImport[],
  level: number,
  maxImportsPerEdge: number,
): { groups: ModuleGroup[]; edges: ModuleEdge[] } {
  const moduleByFile = new Map<string, string>();
  const groups = new Map<string, ModuleGroup>();
  for (const file of [...files].sort((a, b) => b.fanIn - a.fanIn || a.path.localeCompare(b.path))) {
    const id = moduleOf(file.path, level);
    moduleByFile.set(file.path, id);
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        fileCount: 0,
        files: [],
        filesTruncated: false,
        internalEdges: 0,
        languages: [],
      };
      groups.set(id, group);
    }
    group.fileCount++;
    if (group.files.length < MAX_FILES_PER_GROUP) group.files.push(file);
    else group.filesTruncated = true;
    if (file.language && !group.languages.includes(file.language))
      group.languages.push(file.language);
  }

  const edges = new Map<string, ModuleEdge>();
  for (const imp of [...imports].sort(
    (a, b) => a.source.localeCompare(b.source) || a.line - b.line,
  )) {
    const from = moduleByFile.get(imp.source);
    const to = moduleByFile.get(imp.target);
    if (!from || !to) continue;
    if (from === to) {
      groups.get(from)!.internalEdges++;
      continue;
    }
    const key = `${from}\u0000${to}`;
    let edge = edges.get(key);
    if (!edge) {
      edge = { source: from, target: to, count: 0, imports: [], importsTruncated: false };
      edges.set(key, edge);
    }
    edge.count++;
    if (edge.imports.length < maxImportsPerEdge) edge.imports.push(imp);
    else edge.importsTruncated = true;
  }

  return {
    groups: [...groups.values()]
      .map((g) => ({
        ...g,
        files: [...g.files].sort((a, b) => a.path.localeCompare(b.path)),
        languages: g.languages.sort(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...edges.values()].sort(
      (a, b) =>
        b.count - a.count || a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
    ),
  };
}
