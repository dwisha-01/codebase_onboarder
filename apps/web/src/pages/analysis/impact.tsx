import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { useLocation, useSearch } from 'wouter';
import { DiagramCanvas, DiagramExportBar, DiagramLegend } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { FilePicker } from '@/components/file-picker';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { buildImpactDiagram, impactLayers } from '@/lib/diagram-views';
import { formatNumber } from '@/lib/format';
import { useFiles, useImpact, useRepoName } from '@/lib/queries';

export const IMPACT_NOTE =
  'A static import relationship does not prove that a change will break the importing file: it depends on what changed and how it is used.';

export function ImpactTab({ id }: { id: string }) {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const path = params.get('path');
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
      <p role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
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
      {path && impact.isPending && <LoadingBlock rows={6} label="Computing impact" />}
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
