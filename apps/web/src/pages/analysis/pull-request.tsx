import { useMutation } from '@tanstack/react-query';
import type { PullRequestFile, PullRequestResponse } from '@onboarder/shared';
import {
  AlertTriangle,
  ExternalLink,
  FlaskConical,
  GitPullRequest,
  Globe,
  Info,
  Loader2,
  PlayCircle,
  Search,
} from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useLocation, useSearch } from 'wouter';
import { FileLink } from '@/components/file-link';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { useOverview } from '@/lib/queries';
import { cn } from '@/lib/utils';

const STATUS_LABEL: Record<PullRequestFile['status'], string> = {
  added: 'Added',
  modified: 'Modified',
  removed: 'Removed',
  renamed: 'Renamed',
  other: 'Changed',
};
const STATUS_VARIANT: Record<
  PullRequestFile['status'],
  'success' | 'info' | 'danger' | 'warning' | 'outline'
> = {
  added: 'success',
  modified: 'info',
  removed: 'danger',
  renamed: 'warning',
  other: 'outline',
};

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warn' }) {
  return (
    <div className="bg-card flex flex-col gap-1 rounded-xl border border-border p-4">
      <dt className="text-muted-foreground text-xs font-medium">{label}</dt>
      <dd
        className={cn(
          'text-2xl font-semibold tabular-nums',
          tone === 'warn' && value > 0 && 'text-warning',
        )}
      >
        {formatNumber(value)}
      </dd>
    </div>
  );
}

function Panel({
  icon: Icon,
  title,
  hint,
  tone,
  children,
}: {
  icon: typeof Info;
  title: string;
  hint: string;
  tone?: 'danger';
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        'bg-card flex min-w-0 flex-col gap-2 rounded-xl border p-4',
        tone === 'danger' ? 'border-danger/40' : 'border-border',
      )}
    >
      <h3
        className={cn(
          'flex items-center gap-1.5 text-sm font-semibold',
          tone === 'danger' && 'text-danger',
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
        {title}
      </h3>
      <p className="text-muted-foreground text-xs">{hint}</p>
      {children}
    </section>
  );
}

function PathList({ id, paths, empty }: { id: string; paths: string[]; empty: string }) {
  if (paths.length === 0) return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {paths.map((p) => (
        <li key={p} className="min-w-0">
          <FileLink analysisId={id} path={p} />
        </li>
      ))}
    </ul>
  );
}

function Report({ id, data }: { id: string; data: PullRequestResponse }) {
  const { pr, summary } = data;
  const short = (sha: string | null) => (sha ? sha.slice(0, 7) : 'unknown');
  return (
    <div className="flex flex-col gap-5">
      <div className="bg-card flex flex-col gap-2 rounded-xl border border-border p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={pr.state === 'merged' ? 'info' : pr.state === 'open' ? 'success' : 'secondary'}
          >
            {pr.draft
              ? 'Draft'
              : pr.state === 'merged'
                ? 'Merged'
                : pr.state === 'open'
                  ? 'Open'
                  : 'Closed'}
          </Badge>
          <h2 className="min-w-0 text-lg font-semibold">
            <span className="text-muted-foreground font-normal">#{pr.number}</span> {pr.title}
          </h2>
        </div>
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {pr.author && <span>by @{pr.author}</span>}
          <span className="font-mono text-xs">
            {pr.headRef} → {pr.baseRef}
          </span>
          <span>
            <span className="text-success">+{formatNumber(pr.additions)}</span>{' '}
            <span className="text-danger">−{formatNumber(pr.deletions)}</span> in{' '}
            {formatNumber(pr.changedFiles)} {pr.changedFiles === 1 ? 'file' : 'files'}
          </span>
          <a
            href={pr.url}
            target="_blank"
            rel="noreferrer"
            className="text-link inline-flex items-center gap-1 rounded underline-offset-2 hover:underline"
          >
            Open on GitHub <ExternalLink className="size-3" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </p>
      </div>

      {!data.baseMatches && (
        <p
          role="note"
          className="border-note-border bg-note text-note-foreground flex gap-2 rounded-lg border p-3 text-sm"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            This analysis is of commit{' '}
            <code className="font-mono">{short(data.analysisCommit)}</code>, but the pull request
            starts from <code className="font-mono">{short(pr.baseSha)}</code>. Files changed in
            between may have different imports; analyze the{' '}
            <span className="font-medium">{pr.baseRef}</span> branch again for exact results.
          </span>
        </p>
      )}
      {data.truncated && (
        <p role="note" className="text-muted-foreground text-sm">
          GitHub lists only the first {data.files.length} changed files, so this report covers
          those.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Files changed" value={data.files.length} />
        <Stat label="Other files affected" value={summary.affectedCount} />
        <Stat label="Endpoints affected" value={summary.endpoints.length} />
        <Stat label="Tests to run" value={summary.tests.length} />
        <Stat label="Changes without tests" value={summary.untested.length} tone="warn" />
      </dl>

      {summary.brokenImports.length > 0 && (
        <Panel
          icon={AlertTriangle}
          tone="danger"
          title="May break"
          hint="These files aren’t changed by the pull request but still import a file it deletes or renames."
        >
          <ul className="flex flex-col gap-1 text-sm">
            {summary.brokenImports.map((b) => (
              <li key={`${b.path}>${b.imports}`}>
                <FileLink analysisId={id} path={b.path} />{' '}
                <span className="text-muted-foreground">imports</span>{' '}
                <span className="font-mono text-xs">{b.imports}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
        <Panel
          icon={Search}
          title="Review first"
          hint="Changed files with the widest reach: entry points, many dependents or endpoints."
        >
          <PathList
            id={id}
            paths={summary.reviewFirst}
            empty="No changed file is used by other files."
          />
        </Panel>
        <Panel
          icon={FlaskConical}
          title="Tests to run"
          hint="Tests that import the changed files, or are named after them."
        >
          <PathList id={id} paths={summary.tests} empty="No tests found for these changes." />
          {summary.untested.length > 0 && (
            <p className="text-warning-strong bg-warning-soft rounded-md px-2.5 py-1.5 text-xs">
              No test found for: {summary.untested.join(', ')}
            </p>
          )}
        </Panel>
        <Panel
          icon={Globe}
          title="Endpoints affected"
          hint="HTTP routes in changed files, or in files that depend on them."
        >
          {summary.endpoints.length === 0 ? (
            <p className="text-muted-foreground text-sm">No HTTP endpoints are affected.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {summary.endpoints.map((e) => (
                <li
                  key={`${e.path}:${e.line}`}
                  className="flex min-w-0 flex-wrap items-center gap-2"
                >
                  <Badge variant="info" className="font-mono">
                    {e.method}
                  </Badge>
                  <span className="font-mono text-xs">{e.route}</span>
                  <FileLink analysisId={id} path={e.path} line={e.line} />
                  <span className="text-muted-foreground text-xs">
                    {e.changedDirectly ? 'changed' : 'depends on a change'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          icon={PlayCircle}
          title="Entry points touched"
          hint="Where the app starts, changed or depending on a change."
        >
          <PathList id={id} paths={summary.entryPointsTouched} empty="No entry point is touched." />
        </Panel>
      </div>

      <section aria-label="Changed files" className="flex flex-col gap-2">
        <h3 className="font-semibold">Changed files</h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="Changed files table"
          className="overflow-x-auto rounded-lg border border-border"
        >
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted text-muted-foreground text-left text-xs">
              <tr>
                <th className="px-3 py-2 font-medium">File</th>
                <th className="px-3 py-2 font-medium">Change</th>
                <th className="px-3 py-2 text-right font-medium">Lines</th>
                <th className="px-3 py-2 text-right font-medium">Used by</th>
                <th className="px-3 py-2 text-right font-medium">Affects</th>
                <th className="px-3 py-2 text-right font-medium">Tests</th>
              </tr>
            </thead>
            <tbody>
              {data.files.map((f) => (
                <tr key={f.path} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    {f.inAnalysis && f.status !== 'removed' && f.status !== 'renamed' ? (
                      <FileLink analysisId={id} path={f.path} />
                    ) : (
                      <span className="font-mono text-xs break-all">{f.path}</span>
                    )}
                    {f.previousPath && (
                      <span className="text-muted-foreground block text-xs">
                        from {f.previousPath}
                      </span>
                    )}
                    {f.isEntry && (
                      <span className="text-muted-foreground block text-xs">entry point</span>
                    )}
                    {!f.inAnalysis && f.status !== 'removed' && (
                      <span className="text-muted-foreground block text-xs">
                        new, not in this analysis
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={STATUS_VARIANT[f.status]}>{STATUS_LABEL[f.status]}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className="text-success">+{f.additions}</span>{' '}
                    <span className="text-danger">−{f.deletions}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{f.usedBy}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{f.affected}</td>
                  <td
                    className="px-3 py-2 text-right tabular-nums"
                    title={f.tests.join('\n') || undefined}
                  >
                    {f.tests.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground text-xs">{data.note}</p>
      </section>
    </div>
  );
}

/** Paste a pull request of this repository and see what it touches, from the analysis. */
export function PullRequestTab({ id }: { id: string }) {
  const analysis = useOverview(id, 'app').data?.analysis;
  const search = useSearch();
  const [, navigate] = useLocation();
  const fromUrl = new URLSearchParams(search).get('pr') ?? '';
  const [url, setUrl] = useState(fromUrl);
  const inputId = useId();
  const check = useMutation({
    mutationFn: (value: string) => api.pullRequest({ params: { id }, body: { url: value } }),
  });
  const { mutate } = check;
  // ?pr=<link> makes a report shareable and survives reloads.
  useEffect(() => {
    if (fromUrl) mutate(fromUrl);
  }, [fromUrl, mutate]);

  const example = analysis
    ? `https://github.com/${analysis.owner}/${analysis.name}/pull/123`
    : 'https://github.com/owner/repo/pull/123';
  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground max-w-3xl text-sm">
        Paste a pull request of this repository to see which files it changes, what depends on them,
        which endpoints and entry points are involved, and which tests to run.
      </p>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const value = url.trim();
          if (!value) return;
          if (value === fromUrl) mutate(value);
          else
            navigate(`/analysis/${id}/pull-request?pr=${encodeURIComponent(value)}`, {
              replace: true,
            });
        }}
      >
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={inputId}>Pull request link</Label>
          <div className="relative">
            <GitPullRequest
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              id={inputId}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={example}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              data-shortcut="search"
              className="h-11 pl-9"
            />
          </div>
        </div>
        <Button type="submit" size="lg" disabled={check.isPending || !url.trim()}>
          {check.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Check pull request
        </Button>
      </form>
      {check.isError && <ErrorState error={check.error} />}
      {check.isPending && (
        <p role="status" className="text-muted-foreground text-sm">
          Reading the pull request from GitHub…
        </p>
      )}
      {check.data && <Report id={id} data={check.data} />}
    </div>
  );
}
