import { analyzeRepository, type AnalysisOutput } from '../../src/analysis/analyzer.js';
import { classifyPath } from '../../src/ingestion/languages.js';
import { parseManifest, type ParsedManifest } from '../../src/ingestion/manifests.js';

/** Runs the analyzer over in-memory files (forward-slash paths), as the pipeline would after a scan. */
export async function analyzeFixture(
  files: Record<string, string>,
  extra: { omitted?: string[] } = {},
): Promise<AnalysisOutput> {
  const manifests: ParsedManifest[] = [];
  for (const [path, text] of Object.entries(files)) {
    const manifest = parseManifest(path, text);
    if (manifest) manifests.push(manifest);
  }
  return analyzeRepository({
    files: Object.keys(files).map((path) => ({ path, ...classifyPath(path), textRetained: true })),
    omittedPaths: extra.omitted ?? [],
    readText: async (path) => files[path]!,
    manifests,
  });
}

export function importsOf(output: AnalysisOutput, path: string) {
  return output.sources.find((s) => s.path === path)?.imports ?? [];
}

export function resolvedOf(output: AnalysisOutput, path: string, specifier: string) {
  return importsOf(output, path).find((i) => i.specifier === specifier)?.resolved;
}

/** symbol_references rows as [source_file, source_line, target_file, target_symbol]. */
export function symbolRows(output: AnalysisOutput) {
  return output.symbolReferences.map((r) => [
    r.sourceFile,
    r.sourceLine,
    r.targetFile,
    r.targetSymbol,
  ]);
}
