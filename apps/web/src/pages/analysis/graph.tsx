import { FILE_ROLES, type FileRole, type GraphResponse } from '@onboarder/shared';
import { Crosshair, FileText, Target, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { DiagramCanvas, DiagramExportBar, DiagramLegend } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { DetailsPanel, FilterPanel } from '@/components/details-panel';
import { FilePicker } from '@/components/file-picker';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  buildClusterDiagram,
  buildGraphDiagram,
  CLUSTER_THRESHOLD,
  clusterGraph,
  directoryOptions,
  neighbours,
  truncationText,
  withoutIsolated,
} from '@/lib/diagram-views';
import { fileHref } from '@/lib/deep-link';
import { formatNumber, plural } from '@/lib/format';
import { useFiles, useFileSymbols, useGraph, useRepoName } from '@/lib/queries';
import { cn } from '@/lib/utils';

const NODE_LIMITS = [150, 300, 600, 1000];

/** Legend entries in plain words, only for what this graph actually shows. */
function legendItems(graph: GraphResponse, highlighting: boolean) {
  const items: Parameters<typeof DiagramLegend>[0]['items'] = [];
  if (graph.nodes.some((n) => n.isEntry))
    items.push({ tone: 'entry', label: 'Where the app starts' });
  const loops = graph.nodes.some((n) => n.cycleId !== null);
  if (loops)
    items.push({ tone: 'cycle', label: 'Part of an import loop (files importing each other)' });
  if (highlighting) {
    items.push({ tone: 'focus', label: 'The file you picked' });
    items.push({ tone: 'related', label: 'Files it uses, or that use it' });
  }
  if (loops) items.push({ tone: 'cycleEdge', label: 'Import that closes a loop' });
  if (graph.edges.some((e) => e.typeOnly))
    items.push({ tone: 'typeEdge', label: 'Imports only types (TypeScript), not code' });
  return items;
}
const DEFAULT_MAX_NODES = 300;

function NodeDetails({
  id,
  graph,
  path,
  onFocus,
  onClose,
}: {
  id: string;
  graph: GraphResponse;
  path: string;
  onFocus: () => void;
  onClose: () => void;
}) {
  const node = graph.nodes.find((n) => n.id === path);
  const symbols = useFileSymbols(id, path);
  const near = neighbours(graph.edges, path);
  if (!node) return null;
  return (
    <DetailsPanel
      label={`Details for ${path}`}
      title={<span className="font-mono text-xs">{node.path}</span>}
      onClose={onClose}
    >
      <div className="flex flex-wrap gap-1">
        {node.language && <Badge variant="secondary">{node.language}</Badge>}
        <Badge variant="outline">{node.role}</Badge>
        {node.isEntry && <Badge variant="success">entry point</Badge>}
        {node.cycleId !== null && <Badge variant="destructive">cycle {node.cycleId}</Badge>}
        {node.layer && <Badge variant="outline">{node.layer}</Badge>}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground">Used by (files that import it)</dt>
          <dd className="text-base font-semibold tabular-nums">{node.fanIn}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Uses (files it imports)</dt>
          <dd className="text-base font-semibold tabular-nums">{node.fanOut}</dd>
        </div>
      </dl>
      {node.isEntry && (
        <p className="text-muted-foreground text-xs">Entry point: {node.entryReasons.join('; ')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href={fileHref(id, node.path)}>
            <FileText aria-hidden="true" /> Open file
          </Link>
        </Button>
        <Button size="sm" variant="outline" onClick={onFocus}>
          <Crosshair aria-hidden="true" /> Focus here
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/analysis/${id}/impact?path=${encodeURIComponent(node.path)}`}>
            <Target aria-hidden="true" /> Show impact
          </Link>
        </Button>
      </div>
      {(['dependencies', 'dependents'] as const).map((kind) => (
        <section
          key={kind}
          aria-label={
            kind === 'dependencies' ? 'Imports (shown files)' : 'Imported by (shown files)'
          }
        >
          <h4 className="text-muted-foreground mb-1.5 text-sm font-medium">
            {kind === 'dependencies' ? 'Imports' : 'Imported by'} ({near[kind].length} shown)
          </h4>
          <ul className="flex max-h-32 flex-col gap-0.5 overflow-auto">
            {near[kind].length === 0 && (
              <li className="text-muted-foreground text-xs">None among the shown files.</li>
            )}
            {near[kind].map((p) => (
              <li key={p}>
                <FileLink analysisId={id} path={p} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section aria-label="Symbols">
        <h4 className="text-muted-foreground mb-1.5 text-sm font-medium">Symbols</h4>
        {symbols.isPending && <p className="text-muted-foreground text-xs">Loading…</p>}
        {symbols.isError && (
          <p className="text-destructive text-xs">Symbols could not be loaded.</p>
        )}
        {symbols.data && (
          <ul className="flex max-h-40 flex-col gap-0.5 overflow-auto text-xs">
            {symbols.data.symbols.length === 0 && (
              <li className="text-muted-foreground">No symbols detected.</li>
            )}
            {symbols.data.symbols.slice(0, 100).map((s) => (
              <li key={`${s.name}:${s.startLine}`} className="flex gap-2">
                <FileLink analysisId={id} path={node.path} line={s.startLine}>
                  {s.parent ? `${s.parent}.` : ''}
                  {s.name}
                </FileLink>
                <span className="text-muted-foreground">
                  {s.kind}
                  {s.exported ? ', exported' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </DetailsPanel>
  );
}

export function GraphTab({ id }: { id: string }) {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const focus = params.get('focus');
  const depth = Math.min(5, Math.max(1, Number(params.get('depth')) || 1));
  const [role, setRole] = useState<FileRole | ''>('app');
  const [directory, setDirectory] = useState('');
  const [language, setLanguage] = useState('');
  const [minFanIn, setMinFanIn] = useState('');
  const [maxNodes, setMaxNodes] = useState(DEFAULT_MAX_NODES);
  const [selected, setSelected] = useState<string | null>(null);
  const [hideIsolated, setHideIsolated] = useState(true);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const repo = useRepoName(id);

  const files = useFiles(id);
  const sourcePaths = useMemo(
    () => (files.data?.files ?? []).filter((f) => f.kind === 'source').map((f) => f.path),
    [files.data],
  );
  const languages = useMemo(
    () =>
      [
        ...new Set(
          (files.data?.files ?? [])
            .filter((f) => f.kind === 'source' && f.language)
            .map((f) => f.language!),
        ),
      ].sort(),
    [files.data],
  );
  const directories = useMemo(() => directoryOptions(sourcePaths), [sourcePaths]);

  const setFocus = (path: string | null, nextDepth = depth) => {
    setSelected(path);
    navigate(
      path
        ? `/analysis/${id}/graph?focus=${encodeURIComponent(path)}&depth=${nextDepth}`
        : `/analysis/${id}/graph`,
      { replace: true },
    );
  };

  const filters = {
    role: role || undefined,
    directory: directory || undefined,
    language: language || undefined,
    minFanIn: minFanIn ? Number(minFanIn) : undefined,
    focus: focus ?? undefined,
    depth: focus ? depth : undefined,
    maxNodes,
  };
  const graph = useGraph(id, filters);
  const activeFilters = [
    role !== 'app',
    !!directory,
    !!language,
    !!minFanIn && minFanIn !== '0',
    maxNodes !== DEFAULT_MAX_NODES,
    !!focus,
    !hideIsolated,
  ].filter(Boolean).length;
  const title = `${repo ?? 'Repository'}: dependency graph`;
  const shown = useMemo(
    () =>
      graph.data
        ? hideIsolated
          ? withoutIsolated(graph.data, focus)
          : { graph: graph.data, hidden: 0 }
        : null,
    [graph.data, hideIsolated, focus],
  );
  const clustered = useMemo(
    () =>
      shown && shown.graph.nodes.length > CLUSTER_THRESHOLD && !showAllFiles
        ? clusterGraph(shown.graph)
        : null,
    [shown, showAllFiles],
  );
  const diagram = useMemo(() => {
    if (!shown) return null;
    if (clustered) return buildClusterDiagram(clustered, `${title} (grouped by folder)`);
    return buildGraphDiagram(shown.graph, { focus, selected, title });
  }, [shown, clustered, focus, selected, title]);
  const note = graph.data ? truncationText(graph.data) : null;

  return (
    <div className="flex flex-col gap-3">
      <StaticNote />
      <FilterPanel active={activeFilters}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="graph-role">Role</Label>
            <Select
              id="graph-role"
              value={role}
              onChange={(e) => setRole(e.target.value as FileRole | '')}
            >
              <option value="">All files</option>
              {FILE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r === 'app' ? 'App only' : r}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="graph-directory">Directory</Label>
            <Select
              id="graph-directory"
              value={directory}
              onChange={(e) => setDirectory(e.target.value)}
            >
              <option value="">Any</option>
              {(directory && !directories.includes(directory)
                ? [directory, ...directories]
                : directories
              ).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="graph-language">Language</Label>
            <Select
              id="graph-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="">Any</option>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="graph-fanin">Min. imported by</Label>
            <Input
              id="graph-fanin"
              type="number"
              min={0}
              inputMode="numeric"
              value={minFanIn}
              onChange={(e) => setMinFanIn(e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="graph-max">Max. files</Label>
            <Select
              id="graph-max"
              value={String(maxNodes)}
              onChange={(e) => setMaxNodes(Number(e.target.value))}
            >
              {NODE_LIMITS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="graph-depth">Focus depth: {depth}</Label>
            <input
              id="graph-depth"
              type="range"
              min={1}
              max={5}
              value={depth}
              disabled={!focus}
              onChange={(e) => focus && setFocus(focus, Number(e.target.value))}
              className="accent-primary h-9"
              aria-describedby="graph-depth-help"
            />
            <span id="graph-depth-help" className="sr-only">
              Import steps around the focused file, in both directions. Focus a file to enable.
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <FilePicker
            key={focus ?? 'none'}
            label="Find and focus a file"
            files={sourcePaths}
            initial={focus ?? ''}
            action="Focus"
            onPick={(p) => setFocus(p)}
          />
          {focus && (
            <Button variant="outline" onClick={() => setFocus(null)}>
              <X aria-hidden="true" /> Clear focus
            </Button>
          )}
          <label className="flex h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={hideIsolated}
              onChange={(e) => setHideIsolated(e.target.checked)}
              className="accent-primary size-4"
            />
            Hide files with no imports
          </label>
        </div>
      </FilterPanel>

      {graph.isPending && (
        <LoadingBlock rows={8} label="Loading the dependency graph" shape="diagram" />
      )}
      {graph.isError && <ErrorState error={graph.error} onRetry={() => void graph.refetch()} />}
      {graph.data && shown && diagram && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-xs" aria-live="polite">
              {formatNumber(shown.graph.nodes.length)} files and{' '}
              {formatNumber(graph.data.edges.length)} imports shown
              {focus ? ` around ${focus} (${depth} step${depth > 1 ? 's' : ''})` : ''}
              {shown.hidden ? `; ${plural(shown.hidden, 'file')} with no imports hidden` : ''}.
            </p>
            <DiagramExportBar
              diagram={diagram}
              repository={repo}
              name="dependency-graph"
              data={{
                diagram: 'dependency-graph',
                analysisId: id,
                repository: repo,
                note: graph.data.note,
                settings: {
                  ...filters,
                  hideIsolated,
                  clusteredByFolderLevel: clustered ? clustered.level : null,
                  truncated: graph.data.truncated,
                  matched: graph.data.matched,
                  totals: graph.data.totals,
                },
                nodes: clustered ? clustered.clusters : shown.graph.nodes,
                edges: clustered ? clustered.edges : graph.data.edges,
              }}
            />
          </div>
          {clustered && (
            <p
              role="note"
              className="rounded-md border border-info/40 bg-info-soft text-info-strong p-2 text-xs"
            >
              {formatNumber(shown.graph.nodes.length)} files are too many to draw smoothly, so they
              are grouped into {clustered.clusters.length} folders (edge labels count imports).
              Click a folder to see its files, or{' '}
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                onClick={() => setShowAllFiles(true)}
              >
                show individual files anyway
              </Button>
              .
            </p>
          )}
          {note && (
            <p
              role="note"
              className="rounded-md border border-note-border bg-note text-note-foreground p-2 text-xs"
            >
              {note} For the whole repository at once, use the Module Map.
            </p>
          )}
          <p className="text-muted-foreground text-sm">
            Each box is a file, and an arrow from one file to another means the first one imports
            the second. Click a file to highlight what it uses and what uses it; click empty space
            to clear. Scroll or use + and − to zoom.
          </p>
          {shown.graph.nodes.length === 0 ? (
            <EmptyState title="No files match these filters">
              {shown.hidden
                ? 'Every matching file has no imports. Untick "Hide files with no imports" to see them. '
                : ''}
              Try "All files" as the role, another directory, or a lower minimum.
            </EmptyState>
          ) : (
            <div
              className={cn(
                'grid gap-3',
                selected && !clustered && 'xl:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]',
              )}
            >
              <DiagramCanvas
                diagram={diagram}
                ariaLabel={
                  clustered
                    ? 'Dependency graph grouped by folder'
                    : 'Dependency graph: files and the files they import'
                }
                selectedNodeId={selected}
                onNodeSelect={(node) => {
                  // A folder cluster drills down: show the files of that folder.
                  if (node && typeof node.data?.cluster === 'string') {
                    setDirectory(node.data.cluster === '(root)' ? '' : node.data.cluster);
                    return;
                  }
                  setSelected(node ? String(node.data?.path ?? node.id) : null);
                }}
              />
              {selected && !clustered && (
                <NodeDetails
                  id={id}
                  graph={shown.graph}
                  path={selected}
                  onFocus={() => setFocus(selected)}
                  onClose={() => setSelected(null)}
                />
              )}
            </div>
          )}
          <DiagramLegend
            languages={
              clustered
                ? undefined
                : [
                    ...new Set(
                      shown.graph.nodes.map((n) => n.language).filter((l): l is string => !!l),
                    ),
                  ].sort()
            }
            items={legendItems(shown.graph, !!selected || !!focus)}
          />
        </>
      )}
    </div>
  );
}
