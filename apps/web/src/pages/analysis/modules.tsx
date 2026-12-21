import { FILE_ROLES, type FileRole, type ModuleEdge } from '@onboarder/shared';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DiagramCanvas, DiagramExportBar } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { buildModuleDiagram } from '@/lib/diagram-views';
import { formatNumber } from '@/lib/format';
import { useModules, useRepoName } from '@/lib/queries';

function EdgeImports({ id, edge, onClose }: { id: string; edge: ModuleEdge; onClose: () => void }) {
  return (
    <aside
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
      aria-label={`Imports from ${edge.source} to ${edge.target}`}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">
          <span className="font-mono">{edge.source}</span> imports{' '}
          <span className="font-mono">{edge.target}</span>
        </h3>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="Close import list"
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {formatNumber(edge.count)} file-to-file import{edge.count === 1 ? '' : 's'}
        {edge.importsTruncated ? `; the first ${edge.imports.length} are listed` : ''}.
      </p>
      <ul className="flex max-h-80 flex-col gap-1 overflow-auto text-xs">
        {edge.imports.map((imp) => (
          <li
            key={`${imp.source}:${imp.line}:${imp.target}`}
            className="flex flex-wrap items-center gap-x-1.5"
          >
            <FileLink analysisId={id} path={imp.source} line={imp.line} />
            <span className="text-muted-foreground">→</span>
            <FileLink analysisId={id} path={imp.target} />
            {imp.typeOnly && <Badge variant="outline">type only</Badge>}
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function ModulesTab({ id }: { id: string }) {
  const [level, setLevel] = useState(1);
  const [role, setRole] = useState<FileRole | 'all'>('app');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const repo = useRepoName(id);
  const modules = useModules(id, level, role);
  const title = `${repo ?? 'Repository'}: module map (directory level ${level})`;
  const diagram = useMemo(
    () => (modules.data ? buildModuleDiagram(modules.data, expanded, title) : null),
    [modules.data, expanded, title],
  );
  const edge = modules.data?.edges.find((e) => `${e.source}->${e.target}` === edgeId) ?? null;

  const toggle = (moduleId: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });

  return (
    <div className="flex flex-col gap-3">
      <StaticNote />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="modules-level">Group by</Label>
          <Select
            id="modules-level"
            value={String(level)}
            onChange={(e) => {
              setLevel(Number(e.target.value));
              setExpanded(new Set());
              setEdgeId(null);
            }}
          >
            <option value="1">Top-level folders</option>
            <option value="2">Folders, 2 levels</option>
            <option value="3">Folders, 3 levels</option>
            <option value="4">Folders, 4 levels</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="modules-role">Files</Label>
          <Select
            id="modules-role"
            value={role}
            onChange={(e) => setRole(e.target.value as FileRole | 'all')}
          >
            <option value="all">All files</option>
            {FILE_ROLES.map((r) => (
              <option key={r} value={r}>
                {r === 'app' ? 'App only' : r}
              </option>
            ))}
          </Select>
        </div>
        {modules.data && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExpanded(new Set(modules.data.groups.map((g) => g.id)))}
            >
              Expand all
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExpanded(new Set())}
              disabled={expanded.size === 0}
            >
              Collapse all
            </Button>
          </div>
        )}
      </div>

      {modules.isPending && <LoadingBlock rows={8} label="Loading the module map" />}
      {modules.isError && (
        <ErrorState error={modules.error} onRetry={() => void modules.refetch()} />
      )}
      {modules.data && diagram && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-xs" aria-live="polite">
              {formatNumber(modules.data.groups.length)} modules,{' '}
              {formatNumber(modules.data.totals.files)} files and{' '}
              {formatNumber(modules.data.totals.edges)} imports. Edge labels count file-to-file
              imports between modules.
            </p>
            <DiagramExportBar
              diagram={diagram}
              repository={repo}
              name="module-map"
              data={{
                diagram: 'module-map',
                analysisId: id,
                repository: repo,
                note: modules.data.note,
                settings: { level, role, expanded: [...expanded] },
                nodes: modules.data.groups,
                edges: modules.data.edges,
              }}
            />
          </div>
          {modules.data.groups.length === 0 ? (
            <EmptyState title="No files match">Try "All files".</EmptyState>
          ) : (
            <div className={edge ? 'grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]' : ''}>
              <DiagramCanvas
                diagram={diagram}
                ariaLabel="Module map: folders and the imports between them"
                onNodeSelect={(node) => {
                  // Clicking a module expands or collapses it; files inside an expanded module do nothing.
                  const moduleId =
                    !node?.parentId && typeof node?.data?.module === 'string'
                      ? node.data.module
                      : null;
                  if (moduleId) toggle(moduleId);
                }}
                onEdgeSelect={setEdgeId}
              />
              {edge && <EdgeImports id={id} edge={edge} onClose={() => setEdgeId(null)} />}
            </div>
          )}
          <p className="text-muted-foreground text-xs">
            Click a module to expand or collapse it. Click an edge (or Tab to it and press Enter) to
            list the imports behind it.
          </p>
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium">
              Modules and connections as a list
            </summary>
            <div className="mt-2 grid gap-4 sm:grid-cols-2">
              <ul className="flex flex-col gap-1 text-xs" aria-label="Modules">
                {modules.data.groups.map((g) => (
                  <li key={g.id}>
                    <span className="font-mono">{g.id}</span>: {g.fileCount} files,{' '}
                    {g.internalEdges} internal imports
                  </li>
                ))}
              </ul>
              <ul className="flex flex-col gap-1 text-xs" aria-label="Connections between modules">
                {modules.data.edges.length === 0 && (
                  <li className="text-muted-foreground">No imports between modules.</li>
                )}
                {modules.data.edges.map((e) => (
                  <li
                    key={`${e.source}->${e.target}`}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="font-mono">
                      {e.source} → {e.target}
                    </span>
                    <span className="text-muted-foreground">{formatNumber(e.count)} imports</span>
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      aria-label={`List imports from ${e.source} to ${e.target}`}
                      onClick={() => setEdgeId(`${e.source}->${e.target}`)}
                    >
                      List imports
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
