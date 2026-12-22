import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { STATIC_REFERENCES_NOTE } from '@onboarder/shared';
import { Link, useLocation, useSearch } from 'wouter';
import { DiagramCanvas, DiagramExportBar, DiagramLegend } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { FilePicker } from '@/components/file-picker';
import { StaticNote } from '@/components/static-note';
import { DepthSelect, SymbolImpactDetails } from '@/components/symbol-impact';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { parseDepth, symbolImpactHref } from '@/lib/deep-link';
import { buildImpactDiagram, buildSymbolImpactDiagram, impactLayers } from '@/lib/diagram-views';
import { formatNumber } from '@/lib/format';
import { useFiles, useImpact, useRepoName, useSymbolImpact } from '@/lib/queries';

export const IMPACT_NOTE =
  'A static import relationship does not prove that a change will break the importing file: it depends on what changed and how it is used.';

function SymbolImpactGraph({
  id,
  path,
  symbol,
  depth,
}: {
  id: string;
  path: string;
  symbol: string;
  depth: number;
}) {
  const [, navigate] = useLocation();
  const repo = useRepoName(id);
  const impact = useSymbolImpact(id, path, symbol, depth);
  const title = `${repo ?? 'Repository'}: impact of changing ${symbol} (${path})`;
  const diagram = useMemo(
    () =>
      impact.data && impact.data.support === 'symbol'
        ? buildSymbolImpactDiagram(impact.data, title)
        : null,
    [impact.data, title],
  );
  const data = impact.data;

  return (
    <div className="flex flex-col gap-3">
      <StaticNote text={STATIC_REFERENCES_NOTE} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-muted-foreground text-xs">Symbol you plan to change</span>
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <code className="font-mono font-medium">{symbol}</code>
            <FileLink
              analysisId={id}
              path={path}
              line={data ? { start: data.target.startLine, end: data.target.endLine } : null}
            />
          </span>
        </div>
        <DepthSelect
          id="symbol-impact-depth"
          value={depth}
          onChange={(d) => navigate(symbolImpactHref(id, path, symbol, d), { replace: true })}
        />
        <Link
          href={`/analysis/${encodeURIComponent(id)}/impact?path=${path.split('/').map(encodeURIComponent).join('/')}&depth=${depth}`}
          className="text-xs text-link underline-offset-2 hover:underline"
        >
          File-level impact of this file
        </Link>
      </div>

      {impact.isPending && <LoadingBlock rows={6} label="Finding references" shape="diagram" />}
      {impact.isError && <ErrorState error={impact.error} onRetry={() => void impact.refetch()} />}
      {data && data.support === 'file_only' && <SymbolImpactDetails id={id} impact={data} />}
      {data && diagram && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm" aria-live="polite">
              <span className="font-semibold">{formatNumber(data.dependents.length)}</span>{' '}
              dependent{data.dependents.length === 1 ? '' : 's'} within {data.maxDepth} step
              {data.maxDepth > 1 ? 's' : ''}
              {data.moreBeyondMaxDepth ? '; more are further away (increase the distance)' : ''}.
            </p>
            <DiagramExportBar
              diagram={diagram}
              repository={repo}
              name={`symbol-impact-${symbol}`}
              data={{
                diagram: 'symbol-impact',
                analysisId: id,
                repository: repo,
                note: data.note,
                settings: {
                  path: data.target.path,
                  symbol: data.target.symbol,
                  maxDepth: data.maxDepth,
                  moreBeyondMaxDepth: data.moreBeyondMaxDepth,
                  truncated: data.truncated,
                },
                nodes: [
                  { ...data.target, distance: 0 },
                  ...data.dependents,
                  ...data.reexportedBy.map((r) => ({ ...r, reexports: true })),
                ],
                edges: data.edges,
              }}
            />
          </div>
          {data.dependents.length === 0 && data.reexportedBy.length === 0 ? (
            <EmptyState title="Nothing depends on this symbol">
              No detected static references within {data.maxDepth} step
              {data.maxDepth > 1 ? 's' : ''}.
            </EmptyState>
          ) : (
            <>
              <DiagramCanvas
                diagram={diagram}
                ariaLabel={`Symbols that use ${data.target.symbol}, by distance`}
              />
              <DiagramLegend
                items={[
                  { tone: 'target', label: 'Symbol you change' },
                  {
                    tone: 'default',
                    label:
                      'Dependent symbol (each column to the left is one step further; arrows point to what it uses)',
                  },
                  { tone: 'entry', label: 'In an entry file' },
                  { tone: 'related', label: 'Re-exports it (right)' },
                  { tone: 'crossEdge', label: 'Use between dependents at the same distance' },
                  { tone: 'cycleEdge', label: 'Use that closes a cycle' },
                ]}
              />
            </>
          )}
          <SymbolImpactDetails id={id} impact={data} />
        </>
      )}
    </div>
  );
}

export function ImpactTab({ id }: { id: string }) {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const path = params.get('path');
  const symbol = params.get('symbol');
  if (path && symbol)
    return (
      <SymbolImpactGraph
        id={id}
        path={path}
        symbol={symbol}
        depth={parseDepth(params.get('depth'))}
      />
    );
  return <FileImpact id={id} path={path} params={params} navigate={navigate} />;
}

function FileImpact({
  id,
  path,
  params,
  navigate,
}: {
  id: string;
  path: string | null;
  params: URLSearchParams;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}) {
  const depth = Math.min(10, Math.max(1, Number(params.get('depth')) || 3));
  const files = useFiles(id);
  const repo = useRepoName(id);
  const sourcePaths = useMemo(
    () => (files.data?.files ?? []).filter((f) => f.kind === 'source').map((f) => f.path),
    [files.data],
  );
  const impact = useImpact(id, path, depth);
  const layers = useMemo(() => (impact.data ? impactLayers(impact.data) : []), [impact.data]);
  const title = `${repo ?? 'Repository'}: impact of changing ${path ?? ''}`;
  const diagram = useMemo(
    () => (impact.data ? buildImpactDiagram(impact.data, title) : null),
    [impact.data, title],
  );

  const go = (nextPath: string, nextDepth = depth) =>
    navigate(`/analysis/${id}/impact?path=${encodeURIComponent(nextPath)}&depth=${nextDepth}`, {
      replace: true,
    });

  return (
    <div className="flex flex-col gap-3">
      <StaticNote />
      <p
        role="note"
        className="rounded-md border border-note-border bg-note text-note-foreground p-2 text-xs"
      >
        {IMPACT_NOTE}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <FilePicker
          key={path ?? 'none'}
          label="File you plan to change"
          files={sourcePaths}
          initial={path ?? ''}
          action="Show impact"
          onPick={(p) => go(p)}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="impact-depth">Max. distance</Label>
          <Select
            id="impact-depth"
            value={String(depth)}
            onChange={(e) => path && go(path, Number(e.target.value))}
            disabled={!path}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((d) => (
              <option key={d} value={d}>
                {d} step{d > 1 ? 's' : ''}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {!path && (
        <EmptyState title="Pick a file to see which files import it">
          Or use "Show impact" on a file in the Dependency Graph.
        </EmptyState>
      )}
      {path && impact.isPending && (
        <LoadingBlock rows={6} label="Computing impact" shape="diagram" />
      )}
      {path && impact.isError && (
        <ErrorState error={impact.error} onRetry={() => void impact.refetch()} />
      )}
      {impact.data && diagram && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm" aria-live="polite">
              <span className="font-semibold">{formatNumber(impact.data.affected.length)}</span>{' '}
              file
              {impact.data.affected.length === 1 ? '' : 's'} import{' '}
              <span className="font-mono text-xs">{impact.data.target}</span> directly or indirectly
              within {impact.data.maxDepth} step{impact.data.maxDepth > 1 ? 's' : ''}
              {impact.data.moreBeyondMaxDepth
                ? '; more are further away (increase the distance)'
                : ''}
              .
            </p>
            <DiagramExportBar
              diagram={diagram}
              repository={repo}
              name="impact"
              data={{
                diagram: 'impact',
                analysisId: id,
                repository: repo,
                note: `${impact.data.note} ${IMPACT_NOTE}`,
                settings: {
                  path: impact.data.target,
                  maxDepth: impact.data.maxDepth,
                  moreBeyondMaxDepth: impact.data.moreBeyondMaxDepth,
                },
                nodes: [
                  { path: impact.data.target, distance: 0, chain: [impact.data.target] },
                  ...impact.data.affected,
                ],
                edges: diagram.edges.map((e) => ({ source: e.source, target: e.target })),
              }}
            />
          </div>
          {impact.data.affected.length === 0 ? (
            <EmptyState title="No other file imports this one">
              Changing it does not affect other files through static imports.
            </EmptyState>
          ) : (
            <>
              <DiagramCanvas
                diagram={diagram}
                ariaLabel={`Files that import ${impact.data.target}, by distance`}
              />
              <DiagramLegend
                items={[
                  { tone: 'target', label: 'File you change' },
                  {
                    tone: 'default',
                    label: 'Affected file (columns = distance; arrows point to what it imports)',
                  },
                ]}
              />
              <section aria-label="Affected files by distance" className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold">By distance</h3>
                <ul className="flex flex-wrap gap-2 text-xs">
                  {layers.map((layer) => (
                    <li key={layer.distance} className="rounded-full border px-2.5 py-1">
                      Distance {layer.distance}:{' '}
                      <span className="font-semibold">{layer.files.length}</span>
                    </li>
                  ))}
                </ul>
                {layers.map((layer) => (
                  <details
                    key={layer.distance}
                    open={layer.distance <= 2}
                    className="rounded-md border p-2"
                  >
                    <summary className="cursor-pointer text-sm font-medium">
                      Distance {layer.distance} ({layer.files.length} file
                      {layer.files.length === 1 ? '' : 's'})
                    </summary>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {layer.files.map((file) => (
                        <li
                          key={file.path}
                          className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs"
                        >
                          {file.chain.map((step, i) => (
                            <span key={`${step}:${i}`} className="flex items-center gap-1.5">
                              {i > 0 && (
                                <ArrowRight
                                  className="text-muted-foreground size-3"
                                  aria-label="imports"
                                />
                              )}
                              <FileLink
                                analysisId={id}
                                path={step}
                                className={i === 0 ? 'font-semibold' : undefined}
                              />
                            </span>
                          ))}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
