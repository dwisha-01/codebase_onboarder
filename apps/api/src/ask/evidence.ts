import type { AskIntent, EvidenceStatus, InvestigationStep } from '@onboarder/shared';
import type { AnalysisReadService } from '../analyses/read-service.js';
import type { Db } from '../db/database.js';
import type { ChunkRow } from '../indexing/index-store.js';
import type { RetrievalHit, Retriever } from '../indexing/retrieval.js';
import type { Mentions } from './intent.js';
import type { EvidenceItem } from './prompt.js';

export interface EvidenceContext {
  db: Db;
  analysisId: string;
  retriever: Retriever;
  read: AnalysisReadService;
  topK: number;
  /** Below this cosine similarity, a chunk with no keyword match counts as unrelated. */
  minSimilarity: number;
  signal?: AbortSignal;
}

export interface GatheredEvidence {
  items: EvidenceItem[];
  steps: InvestigationStep[];
  status: EvidenceStatus;
}

const MAX_LIST = 25;

/** Graph expansion: neighbours of the top this-many matched files, at most this many added. */
const MAX_EXPANSION_SEEDS = 2;
const MAX_EXPANDED_FILES = 3;

function codeItem(chunk: ChunkRow, score: number | null): EvidenceItem {
  return {
    kind: 'code',
    label: `${chunk.path}:${chunk.startLine}-${chunk.endLine}`,
    path: chunk.path,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    symbol: chunk.symbol,
    chunkType: chunk.chunkType,
    language: chunk.language,
    score,
    relatedPaths: [],
    text: chunk.content,
  };
}

function factItem(label: string, lines: string[], relatedPaths: string[]): EvidenceItem {
  return {
    kind: 'analysis',
    label,
    path: null,
    startLine: null,
    endLine: null,
    symbol: null,
    chunkType: null,
    language: null,
    score: null,
    relatedPaths: [...new Set(relatedPaths)].slice(0, 40),
    text: lines.join('\n'),
  };
}

const list = <T>(items: T[], max = MAX_LIST) => ({
  shown: items.slice(0, max),
  more: Math.max(0, items.length - max),
});

/** The chunk that contains `line` of `path`, preferring a symbol chunk. */
function chunkAt(db: Db, analysisId: string, path: string, line: number): ChunkRow | null {
  const row = db
    .prepare(
      `SELECT id, path, start_line, end_line, chunk_type, symbol, language, content, content_hash FROM chunks
       WHERE analysis_id = ? AND path = ? AND start_line <= ? AND end_line >= ?
       ORDER BY (chunk_type = 'symbol') DESC, (end_line - start_line) ASC LIMIT 1`,
    )
    .get(analysisId, path, line, line) as
    | {
        id: number;
        path: string;
        start_line: number;
        end_line: number;
        chunk_type: ChunkRow['chunkType'];
        symbol: string | null;
        language: string | null;
        content: string;
        content_hash: string;
      }
    | undefined;
  return row
    ? {
        id: row.id,
        path: row.path,
        startLine: row.start_line,
        endLine: row.end_line,
        chunkType: row.chunk_type,
        symbol: row.symbol,
        language: row.language,
        content: row.content,
        contentHash: row.content_hash,
      }
    : null;
}

function definitions(ctx: EvidenceContext, identifier: string) {
  return ctx.db
    .prepare(
      `SELECT path, kind, start_line AS line, exported FROM symbols WHERE analysis_id = ? AND name = ?
       ORDER BY exported DESC, path LIMIT 5`,
    )
    .all(ctx.analysisId, identifier) as {
    path: string;
    kind: string;
    line: number;
    exported: number;
  }[];
}

function importersOfSymbol(ctx: EvidenceContext, path: string, symbol: string): string[] {
  return (
    ctx.db
      .prepare(
        `SELECT DISTINCT source_file AS file FROM symbol_references
         WHERE analysis_id = ? AND target_file = ? AND target_symbol = ? ORDER BY source_file LIMIT 50`,
      )
      .all(ctx.analysisId, path, symbol) as { file: string }[]
  ).map((r) => r.file);
}

function edgesFrom(ctx: EvidenceContext, path: string) {
  return ctx.db
    .prepare(
      `SELECT target, line, type_only FROM graph_edges WHERE analysis_id = ? AND source = ? ORDER BY target`,
    )
    .all(ctx.analysisId, path) as { target: string; line: number; type_only: number }[];
}

function edgesTo(ctx: EvidenceContext, path: string) {
  return (
    ctx.db
      .prepare(
        `SELECT source FROM graph_edges WHERE analysis_id = ? AND target = ? ORDER BY source`,
      )
      .all(ctx.analysisId, path) as { source: string }[]
  ).map((r) => r.source);
}

function architectureFact(ctx: EvidenceContext): EvidenceItem | null {
  const arch = ctx.read.architecture(ctx.analysisId);
  const lines: string[] = [];
  const related: string[] = [];
  if (arch.layers.length > 0) {
    lines.push('Layers inferred from folder/file names and detected endpoints:');
    for (const layer of arch.layers) {
      const files = list(layer.files, 6);
      related.push(...files.shown);
      lines.push(
        `- ${layer.layer} (${layer.fileCount} files): ${files.shown.join(', ')}${files.more ? `, and ${files.more} more` : ''}`,
      );
    }
  }
  if (arch.groups.length > 0) {
    lines.push('Directory groups (files; imports into other groups):');
    for (const group of arch.groups.slice(0, 12)) {
      const out = group.outgoing.slice(0, 4).map((o) => `${o.group} x${o.edges}`);
      lines.push(
        `- ${group.group}: ${group.fileCount} files${out.length ? `; imports ${out.join(', ')}` : ''}`,
      );
    }
  }
  if (arch.entryPoints.length > 0) {
    lines.push('Entry points:');
    for (const entry of arch.entryPoints.slice(0, 8)) {
      related.push(entry.path);
      lines.push(`- ${entry.path}: ${entry.reasons.join('; ')}`);
    }
  }
  if (arch.technologies.length > 0) {
    lines.push('Technologies (with evidence files):');
    for (const tech of arch.technologies.slice(0, 12)) {
      const files = tech.evidence.slice(0, 3).map((e) => e.path);
      related.push(...files);
      lines.push(`- ${tech.name} (${tech.category}): ${files.join(', ')}`);
    }
  }
  return lines.length > 0 ? factItem('architecture signals', lines, related) : null;
}

function dependencyFact(ctx: EvidenceContext, files: string[]): EvidenceItem | null {
  const lines: string[] = [];
  const related: string[] = [];
  if (files.length > 0) {
    for (const file of files.slice(0, 2)) {
      related.push(file);
      const internal = edgesFrom(ctx, file);
      const external = ctx.db
        .prepare(
          `SELECT specifier, line, classification FROM imports WHERE analysis_id = ? AND path = ? AND classification != 'internal' ORDER BY line`,
        )
        .all(ctx.analysisId, file) as { specifier: string; line: number; classification: string }[];
      const importers = edgesTo(ctx, file);
      related.push(...internal.map((e) => e.target), ...importers);
      lines.push(
        `${file} imports (internal): ${internal.map((e) => `${e.target} (line ${e.line})`).join(', ') || 'none'}`,
      );
      lines.push(
        `${file} imports (external): ${external.map((e) => `${e.specifier} [${e.classification}] (line ${e.line})`).join(', ') || 'none'}`,
      );
      const shown = list(importers);
      lines.push(
        `Files that import ${file}: ${shown.shown.join(', ') || 'none'}${shown.more ? `, and ${shown.more} more` : ''}`,
      );
    }
  } else {
    const deps = ctx.read.dependencies(ctx.analysisId);
    for (const manifest of deps.declared.slice(0, 4)) {
      related.push(manifest.manifest);
      const declared = list(manifest.dependencies, 30);
      lines.push(
        `${manifest.manifest} declares: ${declared.shown.map((d) => `${d.name} ${d.version ?? ''}${d.scope !== 'runtime' ? ` (${d.scope})` : ''}`.trim()).join(', ') || 'nothing'}${declared.more ? `, and ${declared.more} more` : ''}`,
      );
    }
    const used = deps.external.filter((e) => e.classification === 'third_party').slice(0, 15);
    if (used.length > 0) {
      lines.push(
        `Most imported third-party packages: ${used.map((e) => `${e.packageName} (${e.importCount} imports in ${e.fileCount} files)`).join(', ')}`,
      );
      related.push(...used.flatMap((e) => e.sampleFiles.slice(0, 1)));
    }
    if (deps.totals.unknown)
      lines.push(`Imports that could not be classified: ${deps.totals.unknown}`);
  }
  return lines.length > 0 ? factItem('import and package relationships', lines, related) : null;
}

function flowFact(ctx: EvidenceContext): EvidenceItem | null {
  const arch = ctx.read.architecture(ctx.analysisId);
  const entries = arch.entryPoints.slice(0, 4).map((e) => e.path);
  if (entries.length === 0) return null;
  const lines = [
    `Entry points: ${arch.entryPoints
      .slice(0, 4)
      .map((e) => `${e.path} (${e.reasons.join('; ')})`)
      .join(', ')}`,
  ];
  lines.push('Static import flow from the entry points (who imports whom, not runtime order):');
  const related = [...entries];
  const seen = new Set(entries);
  let frontier = entries;
  let count = 0;
  for (let depth = 1; depth <= 2 && frontier.length > 0 && count < MAX_LIST; depth++) {
    const next: string[] = [];
    for (const file of frontier) {
      for (const edge of edgesFrom(ctx, file)) {
        if (edge.type_only || count >= MAX_LIST) continue;
        lines.push(`- ${file} imports ${edge.target} (line ${edge.line})`);
        related.push(edge.target);
        count++;
        if (!seen.has(edge.target)) {
          seen.add(edge.target);
          next.push(edge.target);
        }
      }
    }
    frontier = next;
  }
  return factItem('static import flow from entry points', lines, related);
}

function impactFact(ctx: EvidenceContext, target: string): EvidenceItem | null {
  let impact;
  try {
    impact = ctx.read.impact(ctx.analysisId, target, 3);
  } catch {
    return null; // not in the graph (e.g. a config file)
  }
  const lines = [`Files that import ${target} directly or indirectly (up to 3 steps):`];
  const shown = list(impact.affected);
  for (const file of shown.shown)
    lines.push(`- distance ${file.distance}: ${file.chain.join(' -> ')}`);
  if (impact.affected.length === 0) lines.push('- none: no other file imports it.');
  if (shown.more) lines.push(`- and ${shown.more} more`);
  if (impact.moreBeyondMaxDepth) lines.push('More files are affected beyond 3 steps.');
  return factItem(`impact of changing ${target}`, lines, [
    target,
    ...shown.shown.map((f) => f.path),
  ]);
}

/**
 * Collects evidence for one question: hybrid retrieval, definitions of named symbols, and the
 * static-analysis facts its intent calls for. Every step is recorded for the UI.
 */
export async function gatherEvidence(
  ctx: EvidenceContext,
  retrievalQuery: string,
  intent: AskIntent,
  mentions: Mentions,
): Promise<GatheredEvidence> {
  const steps: InvestigationStep[] = [];
  const named = [...mentions.paths, ...mentions.identifiers.map((i) => `\`${i}\``)];
  steps.push({
    label: 'Understood the question',
    detail: `Intent: ${intent.replace('_', ' ')}${named.length ? `; mentions ${named.join(', ')}` : ''}.`,
  });

  const hits: RetrievalHit[] = await ctx.retriever.retrieve(ctx.analysisId, retrievalQuery, {
    limit: ctx.topK,
    signal: ctx.signal,
  });
  const relevant = hits.filter(
    (h) => h.keywordRank !== null || (h.similarity ?? 0) >= ctx.minSimilarity,
  );
  steps.push({
    label: 'Searched the code',
    detail: `Hybrid search (embeddings + keywords) returned ${hits.length} chunks; ${relevant.length} look related.`,
  });

  // Cross-file questions need the other side of an import too: add the files the best matches
  // import (code, not type-only) or are imported by. Symbol and impact questions get this already.
  const connected: EvidenceItem[] = [];
  if (intent !== 'symbol_lookup' && intent !== 'change_impact') {
    const shown = new Set(relevant.map((h) => h.chunk.path));
    const picked: string[] = [];
    for (const seed of [...shown].slice(0, MAX_EXPANSION_SEEDS)) {
      const neighbours = [
        ...edgesFrom(ctx, seed)
          .filter((e) => !e.type_only)
          .map((e) => e.target),
        ...edgesTo(ctx, seed),
      ];
      for (const neighbour of neighbours) {
        if (picked.length >= MAX_EXPANDED_FILES) break;
        if (!shown.has(neighbour) && !picked.includes(neighbour)) picked.push(neighbour);
      }
    }
    for (const path of picked) {
      const chunk = chunkAt(ctx.db, ctx.analysisId, path, 1);
      if (chunk) connected.push(codeItem(chunk, null));
    }
    if (connected.length > 0)
      steps.push({
        label: 'Followed imports from the best matches',
        detail: `Added ${connected.map((c) => (c.kind === 'code' ? c.path : c.label)).join(', ')}, connected to them by imports.`,
      });
  }

  const defined: EvidenceItem[] = [];
  const definitionLines: string[] = [];
  const definitionPaths: string[] = [];
  for (const identifier of mentions.identifiers.slice(0, 3)) {
    const defs = definitions(ctx, identifier);
    for (const def of defs.slice(0, 2)) {
      const chunk = chunkAt(ctx.db, ctx.analysisId, def.path, def.line);
      if (chunk) defined.push(codeItem(chunk, null));
    }
    if (defs.length > 0) {
      const users = defs[0] ? importersOfSymbol(ctx, defs[0].path, identifier) : [];
      definitionPaths.push(...defs.map((d) => d.path), ...users);
      definitionLines.push(
        `${identifier} is declared in ${defs.map((d) => `${d.path} line ${d.line} (${d.kind}${d.exported ? ', exported' : ''})`).join('; ')}.`,
        `Files that import and use it: ${users.slice(0, MAX_LIST).join(', ') || 'none found'}.`,
      );
    }
  }
  if (mentions.identifiers.length > 0) {
    steps.push({
      label: 'Looked up symbols',
      detail: definitionLines.length
        ? `Found declarations of ${mentions.identifiers.join(', ')}.`
        : `No declaration found for ${mentions.identifiers.join(', ')}.`,
    });
  }

  const fileChunks: EvidenceItem[] = [];
  for (const path of mentions.paths.slice(0, 2)) {
    const first = chunkAt(ctx.db, ctx.analysisId, path, 1);
    if (first) fileChunks.push(codeItem(first, null));
  }

  const facts: EvidenceItem[] = [];
  if (definitionLines.length > 0)
    facts.push(factItem('symbol declarations and uses', definitionLines, definitionPaths));
  const impactTarget = mentions.paths[0] ?? (definitionPaths[0] || null);
  switch (intent) {
    case 'architecture': {
      const fact = architectureFact(ctx);
      if (fact) facts.push(fact);
      steps.push({
        label: 'Read architecture signals',
        detail: fact
          ? 'Layers, directory groups, entry points and technologies.'
          : 'No architecture signals were detected.',
      });
      break;
    }
    case 'dependency': {
      const fact = dependencyFact(ctx, mentions.paths);
      if (fact) facts.push(fact);
      steps.push({
        label: 'Read import relationships',
        detail: mentions.paths.length
          ? `Imports and importers of ${mentions.paths.slice(0, 2).join(', ')}.`
          : 'Declared packages and the most imported ones.',
      });
      break;
    }
    case 'execution_flow': {
      const fact = flowFact(ctx);
      if (fact) facts.push(fact);
      steps.push({
        label: 'Followed imports from entry points',
        detail: fact
          ? 'Static import flow up to two steps from each entry point.'
          : 'No entry points were detected.',
      });
      break;
    }
    case 'change_impact': {
      const fact = impactTarget ? impactFact(ctx, impactTarget) : null;
      if (fact) facts.push(fact);
      steps.push({
        label: 'Computed change impact',
        detail: impactTarget
          ? fact
            ? `Reverse import search from ${impactTarget}, up to 3 steps.`
            : `${impactTarget} is not in the dependency graph.`
          : 'Name a file (for example src/app.ts) to see which files import it.',
      });
      break;
    }
    default:
      break;
  }

  // Order: what the question names, then facts its intent asked for, then retrieved chunks.
  const ordered =
    intent === 'code_explanation' || intent === 'symbol_lookup'
      ? [
          ...defined,
          ...fileChunks,
          ...relevant.map((h) => codeItem(h.chunk, h.score)),
          ...connected,
          ...facts,
        ]
      : [
          ...facts,
          ...defined,
          ...fileChunks,
          ...relevant.map((h) => codeItem(h.chunk, h.score)),
          ...connected,
        ];
  const items: EvidenceItem[] = [];
  const seen = new Set<string>();
  for (const item of ordered) {
    const key = item.kind === 'code' ? `${item.path}:${item.startLine}` : `fact:${item.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }

  const strong = defined.length + fileChunks.length + facts.length + relevant.length;
  const status: EvidenceStatus =
    strong === 0
      ? 'insufficient'
      : facts.length > 0 || defined.length > 0 || relevant.length >= 2
        ? 'sufficient'
        : 'limited';
  return { items, steps, status };
}
