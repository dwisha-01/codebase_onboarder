import type { FileKind } from '../ingestion/languages.js';
import type { ParsedManifest } from '../ingestion/manifests.js';
import { parseOtherFile, usesTypeScriptParser } from './parsers/index.js';
import {
  inlineScriptParser,
  withInlineFallback,
  workerScriptParser,
} from './parsers/script-pool.js';
import { hasLexicalSupport } from './parsers/lexical.js';
import { ImportResolver } from './resolver.js';
import { extractRunSignals, isRunSignalSource, type RunSignal } from './run-signals.js';
import {
  SymbolResolver,
  type AnalyzedSource,
  type ResolvedImportDecl,
  type SymbolReference,
} from './symbols.js';
import type { ParsedFile, ParserName } from './types.js';

export interface AnalyzerFile {
  path: string;
  language: string | null;
  kind: FileKind;
  textRetained: boolean;
}

export interface AnalyzeInput {
  files: AnalyzerFile[];
  /** Paths of omitted files (not directories); they still count as existing for import resolution. */
  omittedPaths: string[];
  /** Reads a retained file's full text. */
  readText: (path: string) => Promise<string>;
  manifests: ParsedManifest[];
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Worker threads for TypeScript/JavaScript parsing (ANALYZE_WORKERS); 1 parses inline. */
  parseWorkers?: number;
  /** Called when a parser worker failed and a batch was parsed inline instead. */
  onWorkerFallback?: (error: Error) => void;
}

export type FileAnalysisStatus = 'parsed' | 'partial' | 'skipped' | 'error';

export interface FileAnalysis {
  path: string;
  language: string | null;
  parser: ParserName | null;
  status: FileAnalysisStatus;
  /** Why a file was skipped or failed, or what made it partial. */
  detail: string | null;
}

export interface AnalysisOutput {
  fileStatus: FileAnalysis[];
  sources: AnalyzedSource[];
  symbolReferences: SymbolReference[];
  runSignals: RunSignal[];
}

const TS_BATCH_SIZE = 200;
const TREE_SITTER_LANGUAGES = new Set(['Python', 'Java', 'Go']);

/** Lets queued HTTP requests (e.g. /status) run between chunks of CPU-heavy parsing. */
const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Static analysis of one repository snapshot: parses source files (TypeScript compiler API for
 * TS/JS, Tree-sitter for Python/Java/Go, a lexical fallback for others), resolves imports, links
 * imported names to their declarations, and extracts run signals. Never executes repository code.
 */
export async function analyzeRepository(input: AnalyzeInput): Promise<AnalysisOutput> {
  const fileStatus: FileAnalysis[] = [];
  const parsed = new Map<string, ParsedFile>();
  const languageOf = new Map(input.files.map((f) => [f.path, f.language]));

  const scriptFiles: AnalyzerFile[] = [];
  const otherFiles: AnalyzerFile[] = [];
  for (const file of input.files) {
    if (file.kind !== 'source') continue;
    const supported =
      usesTypeScriptParser(file.language, file.path) ||
      TREE_SITTER_LANGUAGES.has(file.language ?? '') ||
      hasLexicalSupport(file.language);
    if (!supported) {
      fileStatus.push({
        path: file.path,
        language: file.language,
        parser: null,
        status: 'skipped',
        detail: 'no parser for this language',
      });
    } else if (!file.textRetained) {
      fileStatus.push({
        path: file.path,
        language: file.language,
        parser: null,
        status: 'skipped',
        detail: 'full text was not retained (retention limit)',
      });
    } else if (usesTypeScriptParser(file.language, file.path)) {
      scriptFiles.push(file);
    } else {
      otherFiles.push(file);
    }
  }

  const total = scriptFiles.length + otherFiles.length;
  let done = 0;
  const record = (file: AnalyzerFile, result: ParsedFile) => {
    parsed.set(file.path, result);
    fileStatus.push({
      path: file.path,
      language: file.language,
      parser: result.parser,
      status: result.hasSyntaxErrors ? 'partial' : 'parsed',
      detail: result.hasSyntaxErrors ? 'syntax errors; results may be incomplete' : null,
    });
  };
  const fail = (file: AnalyzerFile, error: unknown) => {
    fileStatus.push({
      path: file.path,
      language: file.language,
      parser: null,
      status: 'error',
      detail: error instanceof Error ? error.message : String(error),
    });
  };

  const batches: AnalyzerFile[][] = [];
  for (let i = 0; i < scriptFiles.length; i += TS_BATCH_SIZE)
    batches.push(scriptFiles.slice(i, i + TS_BATCH_SIZE));
  // Batches are independent, so a worker pool changes wall time only. One batch is not worth
  // starting a worker for.
  const workers = Math.min(input.parseWorkers ?? 1, batches.length);
  const parser =
    workers > 1
      ? withInlineFallback(workerScriptParser(workers), (error) => input.onWorkerFallback?.(error))
      : inlineScriptParser();
  // Reads run ahead of parsing by a bounded window, so memory stays bounded on large repositories.
  const lookahead = workers > 1 ? workers * 2 : 1;
  const started: {
    texts: Promise<{ path: string; text: string }[]>;
    results: Promise<Map<string, ParsedFile>>;
  }[] = [];
  const start = (batch: AnalyzerFile[]) => {
    const texts = Promise.all(
      batch.map(async (file) => ({ path: file.path, text: await input.readText(file.path) })),
    );
    const results = texts.then((t) => parser.parse(t));
    // Awaited below in order; these handlers only stop early failures being reported as unhandled.
    texts.catch(() => {});
    results.catch(() => {});
    return { texts, results };
  };
  try {
    for (let b = 0; b < batches.length; b++) {
      input.signal?.throwIfAborted();
      for (let n = started.length; n < batches.length && n < b + lookahead; n++)
        started.push(start(batches[n]!));
      const batch = batches[b]!;
      const pending = started[b]!;
      await pending.texts; // a read failure fails the analysis, as before
      try {
        const results = await pending.results;
        for (const file of batch) {
          const result = results.get(file.path);
          if (result) record(file, result);
          else fail(file, new Error('parser returned no result'));
        }
      } catch (error) {
        batch.forEach((file) => fail(file, error));
      }
      done += batch.length;
      input.onProgress?.(done, total);
      await yieldToEventLoop();
    }
  } finally {
    await parser.close();
  }

  for (const file of otherFiles) {
    input.signal?.throwIfAborted();
    try {
      const result = await parseOtherFile(
        await input.readText(file.path),
        file.language,
        file.path,
      );
      if (result) record(file, result);
    } catch (error) {
      fail(file, error);
    }
    done++;
    if (done % 25 === 0) {
      input.onProgress?.(done, total);
      await yieldToEventLoop();
    }
  }
  input.onProgress?.(total, total);

  // Import resolution needs the text of tsconfig/jsconfig and package.json files.
  const configTexts = new Map<string, string>();
  for (const file of input.files) {
    if (!file.textRetained) continue;
    if (/(^|\/)(tsconfig[\w.-]*|jsconfig[\w.-]*|package)\.json$/.test(file.path))
      configTexts.set(file.path, await input.readText(file.path));
  }
  const resolver = new ImportResolver({
    allPaths: new Set([...input.files.map((f) => f.path), ...input.omittedPaths]),
    textOf: (path) => configTexts.get(path) ?? null,
    manifests: input.manifests,
    parsed,
  });

  const sources: AnalyzedSource[] = [];
  for (const [path, file] of parsed) {
    const language = languageOf.get(path) ?? null;
    const imports: ResolvedImportDecl[] = file.imports.map((decl) => ({
      ...decl,
      resolved: resolver.resolve(path, language, decl),
    }));
    sources.push({ path, language, parsed: file, imports });
  }
  sources.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const symbolReferences = new SymbolResolver(sources).resolveAll();

  const signalFiles: { path: string; text: string }[] = [];
  for (const file of input.files) {
    if (file.textRetained && isRunSignalSource(file.path))
      signalFiles.push({ path: file.path, text: await input.readText(file.path) });
  }
  const runSignals = extractRunSignals(signalFiles, input.manifests);

  fileStatus.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { fileStatus, sources, symbolReferences, runSignals };
}
