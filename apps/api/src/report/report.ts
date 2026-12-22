import {
  setupGuideMarkdown,
  STATIC_RELATIONSHIPS_NOTE,
  type ArchitectureResponse,
  type SetupGuideResponse,
  type DependenciesResponse,
  type EndpointsResponse,
  type OverviewResponse,
} from '@onboarder/shared';

export interface ReportData {
  overview: OverviewResponse;
  appOverview: OverviewResponse;
  architecture: ArchitectureResponse;
  dependencies: DependenciesResponse;
  endpoints: EndpointsResponse;
  topFanIn: { path: string; fanIn: number; fanOut: number }[];
  cycles: { id: number; size: number; files: string[] }[];
  parseFailures: { path: string; status: string }[];
  generatedAt: string;
  /** Setup guide section; omitted when not given. */
  setup?: SetupGuideResponse;
}

/** Text safe inside a Markdown table cell. */
export function cell(text: string | number | null | undefined): string {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/** Inline code that survives backticks in the content. */
export function code(text: string): string {
  const fence = '`'.repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function table(headers: string[], rows: (string | number | null)[][]): string[] {
  if (rows.length === 0) return ['_None detected._'];
  return [
    `| ${headers.map(cell).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map((v) => cell(v)).join(' | ')} |`),
  ];
}

const more = (total: number, shown: number) =>
  total > shown ? [``, `_...and ${total - shown} more._`] : [];

export function reportFilename(owner: string, name: string): string {
  return `${`${owner}-${name}`.replace(/[^A-Za-z0-9._-]+/g, '-')}-report.md`;
}

/** Builds the Markdown report from stored analysis data only (nothing is re-analyzed). */
export function buildReport(data: ReportData): string {
  const { overview, appOverview, architecture, dependencies } = data;
  const a = overview.analysis;
  const c = overview.counts;
  const lines: string[] = [];
  const push = (...more: string[]) => lines.push(...more);

  push(`# ${a.owner}/${a.name}: codebase report`, '');
  push(`> ${STATIC_RELATIONSHIPS_NOTE}`, '');
  push(
    `- Repository: ${a.repoUrl}`,
    `- Branch or tag: ${a.resolvedRef ?? a.requestedRef ?? 'default branch'}`,
    `- Commit: ${a.commitSha ? code(a.commitSha) : 'unknown'}`,
    `- Analysis: ${code(a.analysisId)}, created ${a.createdAt}`,
    `- Report generated: ${data.generatedAt} by Codebase Onboarder`,
    '',
  );

  push('## Overview', '', appOverview.summary, '');
  push(
    ...table(
      ['', 'Application code', 'All files'],
      [
        ['Files', appOverview.counts.files, c.files],
        ['Source lines', appOverview.counts.lines, c.lines],
        ['Symbols', appOverview.counts.symbols, c.symbols],
        ['HTTP endpoints', appOverview.counts.endpoints, c.endpoints],
        ['Internal imports', appOverview.counts.internalImports, c.internalImports],
        ['Third-party imports', appOverview.counts.thirdPartyImports, c.thirdPartyImports],
        [
          'Standard library imports',
          appOverview.counts.standardLibraryImports,
          c.standardLibraryImports,
        ],
        ['Unclassified imports', appOverview.counts.unknownImports, c.unknownImports],
        ['Import cycles', appOverview.counts.cycles, c.cycles],
      ],
    ),
    '',
    `Files by role: ${overview.filesByRole.map((r) => `${r.role} ${r.count}`).join(', ') || 'none'}.`,
    '',
  );

  const totalLines = overview.languages.reduce((sum, l) => sum + l.lines, 0) || 1;
  push('## Languages', '');
  push(
    ...table(
      ['Language', 'Files', 'Lines', 'Share of lines'],
      overview.languages.map((l) => [
        l.language,
        l.files,
        l.lines,
        `${((l.lines / totalLines) * 100).toFixed(1)}%`,
      ]),
    ),
    '',
  );

  push('## Technologies', '');
  if (overview.technologies.length === 0) push('_None detected._');
  for (const tech of overview.technologies) {
    push(
      `- **${tech.name}** (${tech.category}): ${tech.evidence.map((e) => `${code(e.path)} (${e.reason})`).join('; ')}`,
    );
  }
  push('');

  push('## Architecture', '', '### Layers', '');
  if (architecture.layers.length === 0)
    push('_No layers could be inferred from folder and file names._');
  for (const layer of architecture.layers) {
    const shown = layer.files.slice(0, 8);
    push(
      `- **${layer.layer}** (${layer.fileCount} files; evidence: ${layer.evidence.join('; ')}): ${shown.map(code).join(', ')}${layer.fileCount > shown.length ? `, and ${layer.fileCount - shown.length} more` : ''}`,
    );
  }
  push('', '### Directory groups', '');
  push(
    ...table(
      ['Group', 'Files', 'Languages', 'Internal links', 'Imports into'],
      architecture.groups.map((g) => [
        g.group,
        g.fileCount,
        g.languages.join(', '),
        g.internalEdges,
        g.outgoing
          .slice(0, 5)
          .map((o) => `${o.group} (${o.edges})`)
          .join(', '),
      ]),
    ),
    '',
  );

  push('## Entry points', '');
  if (architecture.entryPoints.length === 0) push('_None detected._');
  for (const entry of architecture.entryPoints)
    push(`- ${code(entry.path)}: ${entry.reasons.join('; ')}`);
  push('');

  push('## HTTP endpoints', '');
  const endpoints = data.endpoints.endpoints.slice(0, 100);
  push(
    ...table(
      ['Method', 'Route', 'File', 'Line', 'Framework'],
      endpoints.map((e) => [e.method, e.route, e.path, e.line, e.framework]),
    ),
    ...more(data.endpoints.endpoints.length, endpoints.length),
    '',
  );

  push('## Dependencies', '', '### Declared in manifests', '');
  if (dependencies.declared.length === 0) push('_No manifest files were found._');
  for (const manifest of dependencies.declared) {
    const deps = manifest.dependencies.slice(0, 40);
    push(
      `- ${code(manifest.manifest)} (${manifest.ecosystem}${manifest.error ? `, could not be parsed: ${manifest.error}` : ''}): ${deps.map((d) => `${d.name}${d.version ? ` ${d.version}` : ''}${d.scope !== 'runtime' ? ` (${d.scope})` : ''}`).join(', ') || 'none'}${manifest.dependencies.length > deps.length ? `, and ${manifest.dependencies.length - deps.length} more` : ''}`,
    );
  }
  const thirdParty = dependencies.external
    .filter((e) => e.classification === 'third_party')
    .slice(0, 20);
  push('', '### Most imported third-party packages', '');
  push(
    ...table(
      ['Package', 'Imports', 'Files'],
      thirdParty.map((e) => [e.packageName, e.importCount, e.fileCount]),
    ),
    '',
  );
  push(
    `Imports by class: ${Object.entries(dependencies.totals)
      .map(([k, v]) => `${k.replace('_', ' ')} ${v}`)
      .join(', ')}.`,
    '',
  );

  push('## Most depended-on files (fan-in)', '');
  push(
    ...table(
      ['File', 'Imported by', 'Imports'],
      data.topFanIn.map((f) => [f.path, f.fanIn, f.fanOut]),
    ),
    '',
  );

  push('## Import cycles', '');
  if (data.cycles.length === 0)
    push('_No runtime import cycles detected (type-only imports are ignored)._');
  for (const cycle of data.cycles.slice(0, 20)) {
    push(`- Cycle ${cycle.id} (${cycle.size} files): ${cycle.files.map(code).join(' -> ')}`);
  }
  push(...more(data.cycles.length, Math.min(20, data.cycles.length)), '');

  if (data.setup) {
    // The guide's own title becomes "## Setup guide: ..." inside the report.
    push(setupGuideMarkdown(data.setup, { level: 2 }).trimEnd(), '');
  }

  push('## Setup and run signals', '');
  const signals = overview.runSignals;
  const byKind = (kind: string) => signals.filter((s) => s.kind === kind);
  const describe = (s: (typeof signals)[number]) =>
    `${s.name ? `${code(s.name)}${s.value ? ': ' : ''}` : ''}${s.value ? code(s.value) : ''} (${code(s.path)}${s.line ? ` line ${s.line}` : ''})`;
  const sections: [string, string][] = [
    ['runtime_version', 'Runtime versions'],
    ['script', 'Scripts'],
    ['readme_command', 'Commands in the README'],
    ['docker_base_image', 'Docker base images'],
    ['docker_command', 'Docker commands'],
    ['compose_command', 'Compose commands'],
    ['port', 'Ports'],
    ['env_key', 'Environment variables (names only)'],
  ];
  let anySignal = false;
  for (const [kind, title] of sections) {
    const list = byKind(kind);
    if (list.length === 0) continue;
    anySignal = true;
    const shown = list.slice(0, 25);
    push(
      `**${title}**`,
      '',
      ...shown.map((s) => `- ${describe(s)}`),
      ...more(list.length, shown.length),
      '',
    );
  }
  if (!anySignal) push('_No setup signals detected._', '');

  push('## Limitations', '');
  push(
    '- Static analysis only: the repository code was never run. Imports, symbols and endpoints come from parsing source files; dynamic imports, reflection, dependency injection and generated code are not followed.',
    '- Relationships are file-level imports, not function calls, and say nothing about runtime order.',
    '- Layers and technologies are inferred from names, manifests and configuration files; each claim lists its evidence.',
  );
  const omitted = Object.entries(overview.scan.omittedByReason);
  if (omitted.length > 0) {
    push(
      `- Files not analyzed: ${omitted.map(([reason, n]) => `${n} (${reason.replace(/_/g, ' ')})`).join(', ')}.`,
    );
  }
  if (overview.scan.truncatedBy)
    push(`- The scan stopped early: ${overview.scan.truncatedBy.replace(/_/g, ' ')}.`);
  if (data.parseFailures.length > 0) {
    const shown = data.parseFailures.slice(0, 10);
    push(
      `- ${data.parseFailures.length} files could not be fully parsed: ${shown.map((f) => `${code(f.path)} (${f.status})`).join(', ')}${data.parseFailures.length > shown.length ? ', ...' : ''}.`,
    );
  }
  if (c.unknownImports > 0)
    push(
      `- ${c.unknownImports} imports could not be classified as internal, third-party or standard library.`,
    );
  push('');
  return lines.join('\n');
}
