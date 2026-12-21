import { Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { useOverview } from '@/lib/queries';
import { cn } from '@/lib/utils';

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border p-3">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{formatNumber(value)}</dd>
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
    <div role="group" aria-label="Files to count" className="bg-muted inline-flex rounded-md p-0.5">
      {(['app', 'all'] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={scope === value}
          onClick={() => onChange(value)}
          className={cn(
            'focus-visible:ring-ring/50 rounded px-3 py-1 text-sm outline-none focus-visible:ring-[3px]',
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

export function OverviewTab({ id }: { id: string }) {
  const [scope, setScope] = useState<'app' | 'all'>('app');
  const overview = useOverview(id, scope);
  const [copied, setCopied] = useState(false);

  if (overview.isPending) return <LoadingBlock rows={8} label="Loading overview" />;
  if (overview.isError)
    return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const data = overview.data;
  const totalLines = data.languages.reduce((sum, l) => sum + l.lines, 0) || 1;

  return (
    <div
      className={cn(
        'flex flex-col gap-4 transition-opacity',
        overview.isPlaceholderData && 'opacity-60',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm leading-relaxed">{data.summary}</p>
        <ScopeToggle scope={scope} onChange={setScope} />
      </div>
      <StaticNote />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label={scope === 'app' ? 'App files' : 'Files'}
          value={data.counts.files}
          hint={`${formatNumber(data.counts.lines)} source lines`}
        />
        <Stat
          label="Symbols"
          value={data.counts.symbols}
          hint={`${formatNumber(data.counts.exportedSymbols)} exported`}
        />
        <Stat label="HTTP endpoints" value={data.counts.endpoints} />
        <Stat
          label="Internal imports"
          value={data.counts.internalImports}
          hint={`${formatNumber(data.counts.internalEdges)} file links`}
        />
        <Stat
          label="Third-party imports"
          value={data.counts.thirdPartyImports}
          hint={`${formatNumber(data.counts.standardLibraryImports)} standard library`}
        />
        <Stat
          label="Unknown imports"
          value={data.counts.unknownImports}
          hint={`${formatNumber(data.counts.cycles)} circular groups`}
        />
      </dl>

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
              <ul className="flex flex-col gap-2.5">
                {data.languages.map((language) => {
                  const share = (language.lines / totalLines) * 100;
                  return (
                    <li key={language.language} className="flex flex-col gap-1">
                      <div className="flex justify-between text-sm">
                        <span>{language.language}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {share < 0.1 ? '<0.1' : share.toFixed(1)}% ·{' '}
                          {formatNumber(language.files)} files
                        </span>
                      </div>
                      <div
                        className="bg-muted h-1.5 overflow-hidden rounded-full"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                          style={{ width: `${Math.max(share, 0.5)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Repository</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">URL</dt>
              <dd className="break-all">
                <a
                  href={data.analysis.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                >
                  {data.analysis.repoUrl} <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </dd>
              <dt className="text-muted-foreground">Branch / tag</dt>
              <dd>{data.analysis.resolvedRef ?? data.analysis.requestedRef ?? 'default branch'}</dd>
              <dt className="text-muted-foreground">Commit</dt>
              <dd className="font-mono text-xs break-all">
                {data.analysis.commitSha ?? 'unknown'}
              </dd>
              <dt className="text-muted-foreground">Analysis id</dt>
              <dd className="flex items-center gap-1">
                <span className="font-mono text-xs break-all">{data.analysis.analysisId}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={copied ? 'Copied' : 'Copy analysis id'}
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(data.analysis.analysisId)
                      .then(() => setCopied(true));
                  }}
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                </Button>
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

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Technology signals</CardTitle>
            <CardDescription>Each signal lists the files that show it.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.technologies.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No known frameworks or tools were detected.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {data.technologies.map((tech) => (
                  <li key={tech.name} className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{tech.name}</span>
                      <Badge variant="secondary">{tech.category}</Badge>
                    </div>
                    <ul className="flex flex-col gap-0.5 pl-1">
                      {tech.evidence.map((e) => (
                        <li key={`${e.path}:${e.reason}`} className="text-muted-foreground text-xs">
                          <FileLink analysisId={id} path={e.path} /> — {e.reason}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Entry points</CardTitle>
            <CardDescription>Where execution likely starts, and why.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.entryPoints.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No entry points were detected{scope === 'app' ? ' in application code' : ''}.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.entryPoints.map((entry) => (
                  <li key={entry.path} className="flex flex-col gap-0.5">
                    <FileLink analysisId={id} path={entry.path} />
                    <span className="text-muted-foreground text-xs">
                      {entry.reasons.join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
