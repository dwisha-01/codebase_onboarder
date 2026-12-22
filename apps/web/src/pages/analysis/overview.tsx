import {
  ArrowRight,
  Boxes,
  ExternalLink,
  FileCode2,
  GitFork,
  Globe,
  Link2,
  Network,
  PlayCircle,
  Package,
  type LucideIcon,
} from 'lucide-react';
import type { OverviewResponse } from '@onboarder/shared';
import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { CopyButton } from '@/components/code-block';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { languageColor } from '@/lib/language-colors';
import { useOverview } from '@/lib/queries';
import { cn } from '@/lib/utils';

/** Languages past this many are folded into "Other" in the bar. */
const MAX_BAR_LANGUAGES = 7;

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  hint?: string;
}) {
  return (
    <div className="bg-card flex flex-col gap-1 rounded-xl border border-border p-4 shadow-sm">
      <dt className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{formatNumber(value)}</dd>
      {hint && <dd className="text-muted-foreground text-xs">{hint}</dd>}
    </div>
  );
}

function ScopeToggle({
  scope,
  onChange,
}: {
  scope: 'app' | 'all';
  onChange: (scope: 'app' | 'all') => void;
}) {
  return (
    <div
      role="group"
      aria-label="Files to count"
      className="bg-muted inline-flex shrink-0 rounded-lg p-0.5"
    >
      {(['app', 'all'] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={scope === value}
          onClick={() => onChange(value)}
          className={cn(
            'rounded-md px-3 py-1 text-sm transition-colors duration-(--duration-fast)',
            scope === value
              ? 'bg-background font-medium shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {value === 'app' ? 'App only' : 'All files'}
        </button>
      ))}
    </div>
  );
}

function share(lines: number, total: number): string {
  const pct = (lines / total) * 100;
  return pct < 0.1 ? '<0.1' : pct.toFixed(1);
}

/** One stacked bar plus a labelled legend, so the split never depends on color alone. */
export function LanguageBar({ languages }: { languages: OverviewResponse['languages'] }) {
  const total = languages.reduce((sum, l) => sum + l.lines, 0) || 1;
  const shown = languages.slice(0, MAX_BAR_LANGUAGES);
  const rest = languages.slice(MAX_BAR_LANGUAGES);
  const segments = [
    ...shown.map((l) => ({ ...l, color: languageColor(l.language) })),
    ...(rest.length > 0
      ? [
          {
            language: `Other (${rest.length})`,
            files: rest.reduce((n, l) => n + l.files, 0),
            lines: rest.reduce((n, l) => n + l.lines, 0),
            color: 'var(--muted-foreground)',
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <div
        className="bg-muted flex h-3 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={`Source lines by language: ${segments
          .map((s) => `${s.language} ${share(s.lines, total)}%`)
          .join(', ')}`}
      >
        {segments.map((s) => (
          <div
            key={s.language}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${Math.max((s.lines / total) * 100, 0.8)}%`, background: s.color }}
          />
        ))}
      </div>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {segments.map((s) => (
          <li key={s.language} className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: s.color }}
            />
            <span className="min-w-0 truncate">{s.language}</span>
            <span className="text-muted-foreground ml-auto shrink-0 text-xs tabular-nums">
              {share(s.lines, total)}% · {formatNumber(s.files)} file{s.files === 1 ? '' : 's'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StartColumn({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <Icon className="text-primary size-4" aria-hidden="true" />
        {title}
      </h3>
      <p className="text-muted-foreground text-xs">{hint}</p>
      {children}
    </section>
  );
}

const ITEM =
  'bg-background flex min-w-0 flex-col gap-0.5 rounded-lg border border-border px-3 py-2';

/** The first files a newcomer should open, all from static evidence. */
function StartHere({ id, data }: { id: string; data: OverviewResponse }) {
  const { entryPoints } = data;
  const { mostConnected, endpoints } = data.startHere;
  return (
    <Card className="border-primary/30">
      <CardHeader>
        <CardTitle>Start here</CardTitle>
        <CardDescription>
          New to this code? Open these first: where it starts, what everything depends on, and what
          it serves.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        <StartColumn icon={PlayCircle} title="Entry points" hint="Where execution likely starts.">
          {entryPoints.length === 0 ? (
            <p className="text-muted-foreground text-sm">None detected in this view.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {entryPoints.slice(0, 4).map((entry) => (
                <li key={entry.path} className={ITEM}>
                  <FileLink analysisId={id} path={entry.path} />
                  <span className="text-muted-foreground text-xs">{entry.reasons[0]}</span>
                </li>
              ))}
            </ul>
          )}
        </StartColumn>
        <StartColumn
          icon={Network}
          title="Most connected files"
          hint="Imported by the most other files, so changes here spread."
        >
          {mostConnected.length === 0 ? (
            <p className="text-muted-foreground text-sm">No internal imports in this view.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {mostConnected.map((file) => (
                <li key={file.path} className={ITEM}>
                  <FileLink analysisId={id} path={file.path} />
                  <span className="text-muted-foreground text-xs">
                    Imported by {formatNumber(file.fanIn)} file{file.fanIn === 1 ? '' : 's'} ·
                    imports {formatNumber(file.fanOut)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </StartColumn>
        <StartColumn icon={Globe} title="Top endpoints" hint="HTTP routes found in the code.">
          {endpoints.length === 0 ? (
            <p className="text-muted-foreground text-sm">No HTTP endpoints detected.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {endpoints.map((endpoint) => (
                <li key={`${endpoint.path}:${endpoint.line}`} className={ITEM}>
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <Badge variant="info" className="font-mono">
                      {endpoint.method}
                    </Badge>
                    <span className="min-w-0 truncate font-mono text-xs">{endpoint.route}</span>
                  </span>
                  <FileLink analysisId={id} path={endpoint.path} line={endpoint.line} />
                </li>
              ))}
              {data.counts.endpoints > endpoints.length && (
                <li className="text-muted-foreground text-xs">
                  and {formatNumber(data.counts.endpoints - endpoints.length)} more
                </li>
              )}
            </ul>
          )}
        </StartColumn>
      </CardContent>
      <CardContent className="flex flex-wrap gap-2 border-t border-border pt-4">
        {[
          { tab: 'graph', label: 'See the dependency graph' },
          { tab: 'setup', label: 'Get it running' },
          { tab: 'ask', label: 'Ask a question' },
        ].map((link) => (
          <Link
            key={link.tab}
            href={`/analysis/${id}/${link.tab}`}
            className="text-link inline-flex items-center gap-1 rounded text-sm font-medium underline-offset-2 hover:underline"
          >
            {link.label} <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

function TechnologyChips({ id, data }: { id: string; data: OverviewResponse }) {
  if (data.technologies.length === 0)
    return (
      <p className="text-muted-foreground text-sm">No known frameworks or tools were detected.</p>
    );
  return (
    <ul className="flex flex-col gap-2">
      {data.technologies.map((tech) => (
        <li key={tech.name}>
          <details className="group rounded-lg border border-border">
            <summary className="hover:bg-muted flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
              <span className="font-medium">{tech.name}</span>
              <Badge variant="secondary">{tech.category}</Badge>
              <span className="text-muted-foreground ml-auto text-xs">
                {tech.evidence.length} file{tech.evidence.length === 1 ? '' : 's'}
                <span className="sr-only">, show evidence</span>
              </span>
            </summary>
            <ul className="flex flex-col gap-0.5 border-t border-border px-3 py-2">
              {tech.evidence.map((e) => (
                <li key={`${e.path}:${e.reason}`} className="text-muted-foreground text-xs">
                  <FileLink analysisId={id} path={e.path} /> — {e.reason}
                </li>
              ))}
            </ul>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function OverviewTab({ id }: { id: string }) {
  const [scope, setScope] = useState<'app' | 'all'>('app');
  const overview = useOverview(id, scope);

  if (overview.isPending)
    return <LoadingBlock rows={8} label="Loading overview" shape="dashboard" />;
  if (overview.isError)
    return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const data = overview.data;
  const { counts } = data;

  return (
    <div
      className={cn(
        'flex flex-col gap-5 transition-opacity duration-(--duration-base)',
        overview.isPlaceholderData && 'opacity-60',
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-3xl text-sm leading-relaxed text-pretty">{data.summary}</p>
        <ScopeToggle scope={scope} onChange={setScope} />
      </div>
      <StaticNote />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          icon={FileCode2}
          label={scope === 'app' ? 'App files' : 'Files'}
          value={counts.files}
          hint={`${formatNumber(counts.lines)} source lines`}
        />
        <StatCard
          icon={Boxes}
          label="Symbols"
          value={counts.symbols}
          hint={`${formatNumber(counts.exportedSymbols)} exported`}
        />
        <StatCard icon={Globe} label="HTTP endpoints" value={counts.endpoints} />
        <StatCard
          icon={Link2}
          label="Internal imports"
          value={counts.internalImports}
          hint={`${formatNumber(counts.internalEdges)} file links`}
        />
        <StatCard
          icon={Package}
          label="Third-party imports"
          value={counts.thirdPartyImports}
          hint={`${formatNumber(counts.standardLibraryImports)} standard library`}
        />
        <StatCard
          icon={GitFork}
          label="Unknown imports"
          value={counts.unknownImports}
          hint={`${formatNumber(counts.cycles)} circular group${counts.cycles === 1 ? '' : 's'}`}
        />
      </dl>

      <StartHere id={id} data={data} />

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Languages</CardTitle>
            <CardDescription>
              Share of source lines{scope === 'app' ? ' in application code' : ''}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.languages.length === 0 ? (
              <p className="text-muted-foreground text-sm">No source files in this view.</p>
            ) : (
              <LanguageBar languages={data.languages} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Technology signals</CardTitle>
            <CardDescription>Open a technology to see the files that show it.</CardDescription>
          </CardHeader>
          <CardContent>
            <TechnologyChips id={id} data={data} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Repository</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm md:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
            <dt className="text-muted-foreground">URL</dt>
            <dd className="break-all">
              <a
                href={data.analysis.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="text-link inline-flex items-center gap-1 rounded underline-offset-2 hover:underline"
              >
                {data.analysis.repoUrl} <ExternalLink className="size-3" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </dd>
            <dt className="text-muted-foreground">Branch / tag</dt>
            <dd>{data.analysis.resolvedRef ?? data.analysis.requestedRef ?? 'default branch'}</dd>
            <dt className="text-muted-foreground">Commit</dt>
            <dd className="font-mono text-xs break-all">{data.analysis.commitSha ?? 'unknown'}</dd>
            <dt className="text-muted-foreground">Analysis id</dt>
            <dd className="flex items-center gap-1">
              <span className="font-mono text-xs break-all">{data.analysis.analysisId}</span>
              <CopyButton
                text={data.analysis.analysisId}
                label="Copy analysis id"
                what="Analysis id"
              />
            </dd>
            <dt className="text-muted-foreground">Analyzed</dt>
            <dd>
              <time dateTime={data.analysis.createdAt}>
                {new Date(data.analysis.createdAt).toLocaleString()}
              </time>
            </dd>
            <dt className="text-muted-foreground">Files by role</dt>
            <dd className="flex flex-wrap gap-1">
              {data.filesByRole.map((r) => (
                <Badge key={r.role} variant="outline">
                  {r.role} {formatNumber(r.count)}
                </Badge>
              ))}
            </dd>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
