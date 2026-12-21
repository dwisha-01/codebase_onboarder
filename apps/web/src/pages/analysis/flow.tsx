import { EXECUTION_FLOW_NOTE } from '@onboarder/shared';
import { AlertTriangle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DiagramCanvas, DiagramExportBar, DiagramLegend } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { FilePicker } from '@/components/file-picker';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { buildFlowDiagram } from '@/lib/diagram-views';
import { formatNumber } from '@/lib/format';
import { useArchitecture, useFiles, useFlow, useRepoName } from '@/lib/queries';

export function FlowTab({ id }: { id: string }) {
  const architecture = useArchitecture(id);
  const files = useFiles(id);
  const repo = useRepoName(id);
  const entryPoints = architecture.data?.entryPoints ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const [depth, setDepth] = useState(3);
  const entry = chosen ?? entryPoints[0]?.path ?? null;
  const flow = useFlow(id, entry, depth);
  const sourcePaths = useMemo(
    () => (files.data?.files ?? []).filter((f) => f.kind === 'source').map((f) => f.path),
    [files.data],
  );
  const title = `${repo ?? 'Repository'}: static import flow from ${entry ?? ''}`;
  const diagram = useMemo(
    () => (flow.data ? buildFlowDiagram(flow.data, title) : null),
    [flow.data, title],
  );
  const [selected, setSelected] = useState<string | null>(null);

  const byDepth = useMemo(() => {
    const counts = new Map<number, number>();
    for (const n of flow.data?.nodes ?? []) counts.set(n.depth, (counts.get(n.depth) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0] - b[0]);
  }, [flow.data]);

  return (
    <div className="flex flex-col gap-3">
      <div
        role="note"
        className="flex items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm font-medium"
      >
        <AlertTriangle
          className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <p>{EXECUTION_FLOW_NOTE}</p>
      </div>
      <StaticNote />

      {architecture.isPending && <LoadingBlock rows={3} label="Loading entry points" />}
      {architecture.isError && (
        <ErrorState error={architecture.error} onRetry={() => void architecture.refetch()} />
      )}
      {architecture.data && (
        <div className="flex flex-wrap items-end gap-3">
          {entryPoints.length > 0 && (
            <div className="flex min-w-60 flex-col gap-1.5">
              <Label htmlFor="flow-entry">Start from entry point</Label>
              <Select
                id="flow-entry"
                value={entry ?? ''}
                onChange={(e) => setChosen(e.target.value)}
              >
                {entryPoints.map((e) => (
                  <option key={e.path} value={e.path}>
                    {e.path}
                  </option>
                ))}
                {chosen && !entryPoints.some((e) => e.path === chosen) && (
                  <option value={chosen}>{chosen}</option>
                )}
              </Select>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="flow-depth">Depth</Label>
            <Select
              id="flow-depth"
              value={String(depth)}
              onChange={(e) => setDepth(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((d) => (
                <option key={d} value={d}>
                  {d} import step{d > 1 ? 's' : ''}
                </option>
              ))}
            </Select>
          </div>
          <FilePicker
            label={entryPoints.length ? 'Or start from any file' : 'Start from a file'}
            files={sourcePaths}
            action="Start"
            onPick={setChosen}
          />
        </div>
      )}

      {architecture.data && !entry && (
        <EmptyState title="No entry points were detected">
          Pick any source file above to see what it imports.
        </EmptyState>
      )}
      {entry && flow.isPending && <LoadingBlock rows={8} label="Following imports" />}
      {entry && flow.isError && (
        <ErrorState error={flow.error} onRetry={() => void flow.refetch()} />
      )}
      {flow.data && diagram && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-xs" aria-live="polite">
              {formatNumber(flow.data.nodes.length)} files reached from {flow.data.entry}:{' '}
              {byDepth.map(([d, n]) => `${n} at step ${d}`).join(', ')}.
              {flow.data.truncated &&
                ' Some imports were not followed (depth limit or 200-file cap).'}
            </p>
            <DiagramExportBar
              diagram={diagram}
              repository={repo}
              name="execution-flow"
              data={{
                diagram: 'execution-flow',
                analysisId: id,
                repository: repo,
                note: `${flow.data.note} ${flow.data.flowNote}`,
                settings: {
                  entry: flow.data.entry,
                  depth: flow.data.depth,
                  truncated: flow.data.truncated,
                },
                nodes: flow.data.nodes,
                edges: flow.data.edges,
              }}
            />
          </div>
          {flow.data.nodes.length === 1 && (
            <EmptyState title={`${flow.data.entry} imports no other repository file`}>
              Only third-party, standard library or type-only imports were found.
            </EmptyState>
          )}
          {flow.data.nodes.length > 1 && (
            <DiagramCanvas
              diagram={diagram}
              ariaLabel={`Static import flow from ${flow.data.entry}`}
              selectedNodeId={selected}
              onNodeSelect={(node) => setSelected(node ? node.id : null)}
            />
          )}
          {selected && (
            <p className="text-xs">
              Selected: <FileLink analysisId={id} path={selected} />
            </p>
          )}
          <DiagramLegend
            items={[
              { tone: 'entry', label: 'Starting file' },
              { tone: 'default', label: 'Imported file (columns = import steps)' },
              { tone: 'crossEdge', label: 'Also imported from another branch' },
              { tone: 'cycleEdge', label: 'Imports a file earlier on the path (cycle)' },
            ]}
          />
        </>
      )}
    </div>
  );
}
