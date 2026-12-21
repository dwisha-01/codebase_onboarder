import type { Db } from '../db/database.js';

/** Plain-text report of everything stored for one analysis, used by `pnpm verify:analysis`. */
export interface VerificationSummary {
  repo: { url: string; ref: string | null; commit: string | null };
  filesByKind: { kind: string; count: number }[];
  filesByLanguage: { language: string; count: number }[];
  omittedByReason: { reason: string; count: number }[];
  parsing: { parser: string; status: string; count: number }[];
  importsByClass: { classification: string; count: number }[];
  topUnknownImports: { specifier: string; count: number; reason: string | null; example: string }[];
  sampleInternalImports: { path: string; line: number; target: string | null }[];
  symbolCount: number;
  exportedSymbolCount: number;
  sampleSymbols: {
    path: string;
    name: string;
    kind: string;
    startLine: number;
    endLine: number;
    exported: boolean;
  }[];
  endpoints: { method: string; route: string; path: string; line: number; framework: string }[];
  bindingCount: number;
  identifierReferenceCount: number;
  symbolReferenceCount: number;
  resolvedSymbolReferenceCount: number;
  sampleSymbolReferences: {
    sourceFile: string;
    sourceLine: number;
    targetFile: string | null;
    targetSymbol: string | null;
    reason: string | null;
  }[];
  runSignals: {
    kind: string;
    name: string | null;
    value: string | null;
    path: string;
    line: number | null;
  }[];
}

export function collectVerificationSummary(db: Db, id: string): VerificationSummary {
  const all = <T>(sql: string, ...params: unknown[]) => db.prepare(sql).all(id, ...params) as T[];
  const one = <T>(sql: string) => db.prepare(sql).get(id) as T;

  const analysis = one<{
    repo_url: string;
    resolved_ref: string | null;
    commit_sha: string | null;
  }>('SELECT repo_url, resolved_ref, commit_sha FROM analyses WHERE id = ?');
  if (!analysis) throw new Error(`No analysis with id ${id}`);

  return {
    repo: { url: analysis.repo_url, ref: analysis.resolved_ref, commit: analysis.commit_sha },
    filesByKind: all(
      'SELECT kind, COUNT(*) AS count FROM files WHERE analysis_id = ? GROUP BY kind ORDER BY count DESC, kind',
    ),
    filesByLanguage: all(
      `SELECT COALESCE(language, '(unknown)') AS language, COUNT(*) AS count FROM files WHERE analysis_id = ?
        GROUP BY language ORDER BY count DESC, language`,
    ),
    omittedByReason: all(
      'SELECT reason, COUNT(*) AS count FROM omitted_files WHERE analysis_id = ? GROUP BY reason ORDER BY count DESC, reason',
    ),
    parsing: all(
      `SELECT COALESCE(parser, '(none)') AS parser, status, COUNT(*) AS count FROM file_analyses WHERE analysis_id = ?
        GROUP BY parser, status ORDER BY count DESC`,
    ),
    importsByClass: all(
      'SELECT classification, COUNT(*) AS count FROM imports WHERE analysis_id = ? GROUP BY classification ORDER BY count DESC',
    ),
    topUnknownImports: all(
      `SELECT specifier, COUNT(*) AS count, MIN(reason) AS reason, MIN(path || ':' || line) AS example
         FROM imports WHERE analysis_id = ? AND classification = 'unknown'
        GROUP BY specifier ORDER BY count DESC, specifier LIMIT 10`,
    ),
    sampleInternalImports: all(
      // One import per source file, so the sample covers different parts of the repository.
      `SELECT path, line, target FROM (
         SELECT path, line, resolved_path AS target, ROW_NUMBER() OVER (PARTITION BY path ORDER BY line) AS rn
           FROM imports WHERE analysis_id = ? AND classification = 'internal')
        WHERE rn = 1 ORDER BY path LIMIT 10`,
    ),
    symbolCount: one<{ n: number }>('SELECT COUNT(*) AS n FROM symbols WHERE analysis_id = ?').n,
    exportedSymbolCount: one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM symbols WHERE analysis_id = ? AND exported = 1',
    ).n,
    sampleSymbols: all<{
      path: string;
      name: string;
      kind: string;
      startLine: number;
      endLine: number;
      exported: number;
    }>(
      // One top-level symbol per file, preferring classes and functions over variables.
      `SELECT path, name, kind, startLine, endLine, exported FROM (
         SELECT path, name, kind, start_line AS startLine, end_line AS endLine, exported,
                ROW_NUMBER() OVER (
                  PARTITION BY path
                  ORDER BY CASE kind WHEN 'class' THEN 0 WHEN 'interface' THEN 0 WHEN 'struct' THEN 0
                                     WHEN 'function' THEN 1 WHEN 'type' THEN 2 WHEN 'enum' THEN 2 ELSE 3 END,
                           exported DESC, start_line) AS rn
           FROM symbols WHERE analysis_id = ? AND parent IS NULL)
        WHERE rn = 1
        ORDER BY CASE kind WHEN 'variable' THEN 1 ELSE 0 END, exported DESC, path LIMIT 10`,
    ).map((s) => ({ ...s, exported: s.exported === 1 })),
    endpoints: all(
      'SELECT method, route, path, line, framework FROM endpoints WHERE analysis_id = ? ORDER BY path, line, method',
    ),
    bindingCount: one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM import_bindings WHERE analysis_id = ?',
    ).n,
    identifierReferenceCount: one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM identifier_references WHERE analysis_id = ?',
    ).n,
    symbolReferenceCount: one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM symbol_references WHERE analysis_id = ?',
    ).n,
    resolvedSymbolReferenceCount: one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM symbol_references WHERE analysis_id = ? AND target_symbol IS NOT NULL',
    ).n,
    sampleSymbolReferences: all(
      // Resolved rows first, one per target symbol, so the five samples point at different declarations.
      `SELECT sourceFile, sourceLine, targetFile, targetSymbol, reason FROM (
         SELECT source_file AS sourceFile, source_line AS sourceLine, target_file AS targetFile,
                target_symbol AS targetSymbol, reason,
                ROW_NUMBER() OVER (PARTITION BY target_file, target_symbol ORDER BY source_file, source_line) AS rn
           FROM symbol_references WHERE analysis_id = ?)
        WHERE rn = 1 ORDER BY targetSymbol IS NULL, sourceFile, sourceLine LIMIT 5`,
    ),
    runSignals: all(
      `SELECT kind, name, value, path, line FROM run_signals WHERE analysis_id = ?
        ORDER BY CASE kind WHEN 'script' THEN 0 WHEN 'runtime_version' THEN 1 WHEN 'port' THEN 2 WHEN 'env_key' THEN 3 ELSE 4 END, kind, path, line`,
    ),
  };
}

const RUN_SIGNAL_TITLES: Record<string, string> = {
  script: 'Package scripts',
  runtime_version: 'Runtime versions',
  port: 'Ports',
  env_key: 'Environment keys (from env example files; values are never stored)',
  docker_command: 'Docker commands',
  docker_base_image: 'Docker base images',
  compose_command: 'Compose commands',
  readme_command: 'README shell commands',
};

export function formatVerificationSummary(s: VerificationSummary): string {
  const out: string[] = [];
  const heading = (title: string) => out.push('', title, '-'.repeat(title.length));
  const counts = (rows: { count: number }[], label: (row: never) => string) => {
    if (rows.length === 0) out.push('  (none)');
    for (const row of rows) out.push(`  ${String(row.count).padStart(6)}  ${label(row as never)}`);
  };
  const loc = (path: string, line: number | null) => (line === null ? path : `${path}:${line}`);

  out.push(
    `Repository: ${s.repo.url}${s.repo.ref ? ` @ ${s.repo.ref}` : ''}${s.repo.commit ? ` (${s.repo.commit.slice(0, 12)})` : ''}`,
  );

  heading('Files by category');
  counts(s.filesByKind, (r: { kind: string }) => r.kind);
  heading('Files by language');
  counts(s.filesByLanguage, (r: { language: string }) => r.language);
  heading('Omitted files by reason');
  counts(s.omittedByReason, (r: { reason: string }) => r.reason);
  heading('Source files by parser and status');
  counts(s.parsing, (r: { parser: string; status: string }) => `${r.parser} / ${r.status}`);

  heading('Imports by class');
  counts(s.importsByClass, (r: { classification: string }) => r.classification);
  heading('Top 10 unknown imports');
  counts(
    s.topUnknownImports,
    (r: { specifier: string; reason: string | null; example: string }) =>
      `${r.specifier}  (e.g. ${r.example}; ${r.reason ?? 'no reason'})`,
  );
  heading('Sample internal imports');
  if (s.sampleInternalImports.length === 0) out.push('  (none)');
  for (const i of s.sampleInternalImports)
    out.push(`  ${loc(i.path, i.line)} -> ${i.target ?? '(unresolved)'}`);

  heading(`Symbols: ${s.symbolCount} (${s.exportedSymbolCount} exported)`);
  for (const sym of s.sampleSymbols) {
    out.push(
      `  ${sym.exported ? 'exported ' : 'internal '} ${sym.kind.padEnd(9)} ${sym.name}  ${sym.path}:${sym.startLine}-${sym.endLine}`,
    );
  }

  heading(
    `API endpoints: ${s.endpoints.length} (detected static relationships, not runtime behaviour)`,
  );
  if (s.endpoints.length === 0) out.push('  (none)');
  for (const e of s.endpoints)
    out.push(`  ${e.method.padEnd(7)} ${e.route}  ${loc(e.path, e.line)}  [${e.framework}]`);

  heading('References');
  out.push(`  import bindings:        ${s.bindingCount}`);
  out.push(`  identifier references:  ${s.identifierReferenceCount}`);
  out.push(
    `  symbol_references rows: ${s.symbolReferenceCount} (${s.resolvedSymbolReferenceCount} resolved to a symbol)`,
  );
  heading('Sample symbol_references');
  if (s.sampleSymbolReferences.length === 0) out.push('  (none)');
  for (const r of s.sampleSymbolReferences) {
    out.push(
      `  ${loc(r.sourceFile, r.sourceLine)} -> ${r.targetFile ?? '(unknown file)'}#${r.targetSymbol ?? '?'}${r.reason ? `  (${r.reason})` : ''}`,
    );
  }

  const kinds = [...new Set(s.runSignals.map((r) => r.kind))];
  heading('Run signals');
  if (kinds.length === 0) out.push('  (none)');
  for (const kind of kinds) {
    out.push(`  ${RUN_SIGNAL_TITLES[kind] ?? kind}:`);
    for (const r of s.runSignals.filter((x) => x.kind === kind)) {
      const label = [r.name, r.value].filter((v) => v !== null).join(' = ');
      out.push(`    ${label}  (${loc(r.path, r.line)})`);
    }
  }
  return `${out.join('\n')}\n`;
}
