import type { AnalysisOutput } from '../analysis/analyzer.js';
import type { AnalysisStore } from '../analyses/store.js';
import type { DetectedConfig } from '../ingestion/config-detect.js';
import type { ParsedManifest } from '../ingestion/manifests.js';
import type { ScannedFile } from '../ingestion/scanner.js';
import { buildArchitecture, detectTechnologies, groupOf, layerOf } from './architecture.js';
import { buildDependencyGraph } from './build.js';
import { detectEntryPoints } from './entry-points.js';

export interface GraphingInput {
  scanFiles: ScannedFile[];
  output: AnalysisOutput;
  manifests: ParsedManifest[];
  configs: DetectedConfig[];
  readText: (path: string) => Promise<string>;
  signal?: AbortSignal;
}

/**
 * Where an import edge points. For Python `from pkg import name`, a name that is a submodule
 * (pkg/name.py or pkg/name/__init__.py) is what Python loads, so the edge goes to that file; the
 * package's __init__.py is only kept when some imported name is not a submodule.
 */
export function edgeTargets(
  language: string | null,
  resolvedPath: string,
  bindings: { local: string; imported: string; kind: string }[],
  filePaths: Set<string>,
): string[] {
  const isPackage =
    resolvedPath.endsWith('/__init__.py') ||
    resolvedPath === '__init__.py' ||
    resolvedPath.endsWith('/');
  if (
    language !== 'Python' ||
    !isPackage ||
    bindings.length === 0 ||
    bindings.some((b) => b.kind === 'namespace')
  ) {
    return [resolvedPath];
  }
  const dir = resolvedPath.endsWith('/')
    ? resolvedPath.slice(0, -1)
    : resolvedPath.slice(0, -'__init__.py'.length).replace(/\/$/, '');
  const prefix = dir === '' ? '' : `${dir}/`;
  const targets = new Set<string>();
  let needsPackage = false;
  for (const binding of bindings) {
    const submodule = [
      `${prefix}${binding.imported}.py`,
      `${prefix}${binding.imported}/__init__.py`,
    ].find((p) => filePaths.has(p));
    if (submodule) targets.add(submodule);
    else needsPackage = true;
  }
  if (needsPackage) targets.add(resolvedPath);
  return [...targets];
}

/**
 * The `graphing` stage: builds the dependency graph with fan-in/fan-out, cycles and entry points,
 * derives architecture signals, indexes retained text for search, and persists all of it.
 */
export async function runGraphingStage(
  id: string,
  store: AnalysisStore,
  input: GraphingInput,
): Promise<{ nodes: number; edges: number; cycles: number }> {
  const { scanFiles, output } = input;

  const filePaths = new Set(scanFiles.map((f) => f.path));
  const graph = buildDependencyGraph(
    scanFiles.map((f) => ({ path: f.path, language: f.language, kind: f.kind })),
    output.sources.flatMap((source) =>
      source.imports
        .filter((i) => i.resolved.classification === 'internal' && i.resolved.resolvedPath)
        .flatMap((i) =>
          edgeTargets(source.language, i.resolved.resolvedPath!, i.bindings, filePaths).map(
            (resolvedPath) => ({
              from: source.path,
              line: i.line,
              resolvedPath,
              typeOnly: i.typeOnly,
            }),
          ),
        ),
    ),
  );

  const packageJsons = new Map<string, Record<string, unknown>>();
  for (const file of scanFiles) {
    if (!file.textRetained || !/(^|\/)package\.json$/.test(file.path)) continue;
    try {
      const json = JSON.parse((await input.readText(file.path)).replace(/^\uFEFF/, '')) as unknown;
      if (json && typeof json === 'object' && !Array.isArray(json))
        packageJsons.set(file.path, json as Record<string, unknown>);
    } catch {
      // Malformed package.json is reported by the manifest parser.
    }
  }
  const entryPoints = detectEntryPoints({
    filePaths: new Set(scanFiles.map((f) => f.path)),
    sources: output.sources.map((s) => ({
      path: s.path,
      language: s.language,
      packageName: s.parsed.packageName,
      symbols: s.parsed.symbols,
    })),
    runSignals: output.runSignals,
    manifests: input.manifests,
    packageJsons,
  });

  const endpointCount = new Map(output.sources.map((s) => [s.path, s.parsed.endpoints.length]));
  const nodes = graph.nodes.map((node) => {
    const layer =
      node.kind === 'source' ? layerOf(node.path, endpointCount.get(node.path) ?? 0) : null;
    return {
      ...node,
      group: groupOf(node.path),
      layer: layer?.layer ?? null,
      layerEvidence: layer?.evidence ?? null,
      entryReasons: entryPoints.get(node.path) ?? [],
    };
  });
  // Entry points that are not graph nodes (e.g. a script outside the source set) are still reported.
  const technologies = detectTechnologies(
    input.manifests,
    input.configs,
    output.sources.flatMap((s) =>
      s.imports
        .filter((i) => i.resolved.classification === 'third_party' && i.resolved.packageName)
        .map((i) => ({ packageName: i.resolved.packageName!, path: s.path })),
    ),
  );
  const architecture = buildArchitecture({ nodes, edges: graph.edges, technologies, entryPoints });
  store.saveGraph(id, { nodes, edges: graph.edges, cycles: graph.cycles, architecture });

  // Search index over every retained file (source, docs, config, manifests).
  const documents: { path: string; content: string }[] = [];
  for (const file of scanFiles) {
    input.signal?.throwIfAborted();
    if (file.textRetained)
      documents.push({ path: file.path, content: await input.readText(file.path) });
  }
  store.saveSearchIndex(id, documents);

  return { nodes: nodes.length, edges: graph.edges.length, cycles: graph.cycles.length };
}
