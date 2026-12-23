import type { ArchitectureResponse } from '@onboarder/shared';
import { useMemo, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { DetailsPanel } from '@/components/details-panel';
import { DiagramCanvas, DiagramExportBar } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buildLayerDiagram, LAYER_LABEL } from '@/lib/diagram-views';
import { formatNumber, plural } from '@/lib/format';
import { useArchitecture, useRepoName } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { FolderMap } from './folder-map';

type View = 'layers' | 'folders';
const FILES_PER_LAYER = 12;

/** Two buttons that switch between the layer graph and the folder graph. */
function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const options: { id: View; label: string }[] = [
    { id: 'layers', label: 'Layers' },
    { id: 'folders', label: 'Folders' },
  ];
  return (
    <div role="group" aria-label="Show" className="bg-muted inline-flex rounded-lg border p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={view === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'rounded-md px-3 py-1 text-sm',
            view === o.id
              ? 'bg-background text-foreground font-medium shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LayerDetails({
  id,
  layer,
  data,
  onClose,
}: {
  id: string;
  layer: ArchitectureResponse['layers'][number];
  data: ArchitectureResponse;
  onClose: () => void;
}) {
  const label = LAYER_LABEL[layer.layer] ?? layer.layer;
  const uses = data.layerEdges.filter((e) => e.source === layer.layer);
  const usedBy = data.layerEdges.filter((e) => e.target === layer.layer);
  const name = (l: string) => LAYER_LABEL[l] ?? l;
  return (
    <DetailsPanel label={`${label} layer`} title={label} onClose={onClose}>
      <p className="text-muted-foreground text-xs">
        {plural(layer.fileCount, 'file')}. Why these files: {layer.evidence.join('; ')}.
      </p>
      {(uses.length > 0 || usedBy.length > 0) && (
        <ul className="flex flex-col gap-0.5 text-xs">
          {uses.map((e) => (
            <li key={`u:${e.target}`}>
              Imports <strong>{name(e.target)}</strong> ({plural(e.count, 'time')})
            </li>
          ))}
          {usedBy.map((e) => (
            <li key={`b:${e.source}`}>
              Imported by <strong>{name(e.source)}</strong> ({plural(e.count, 'time')})
            </li>
          ))}
        </ul>
      )}
      <ul className="flex flex-col text-xs">
        {layer.files.slice(0, FILES_PER_LAYER).map((file) => (
          <li key={file}>
            <FileLink analysisId={id} path={file} />
          </li>
        ))}
      </ul>
      {layer.fileCount > FILES_PER_LAYER && (
        <p className="text-muted-foreground text-xs">
          and {formatNumber(layer.fileCount - FILES_PER_LAYER)} more
        </p>
      )}
    </DetailsPanel>
  );
}

function LayerGraph({
  id,
  data,
  onShowFolders,
}: {
  id: string;
  data: ArchitectureResponse;
  onShowFolders: () => void;
}) {
  const repo = useRepoName(id);
  const [selected, setSelected] = useState<string | null>(null);
  const title = `${repo ?? 'Repository'}: layers`;
  const diagram = useMemo(() => buildLayerDiagram(data, title, selected), [data, title, selected]);
  const layer = data.layers.find((l) => l.layer === selected) ?? null;

  if (data.layers.length === 0)
    return (
      <EmptyState title="No layers could be found">
        The folder and file names don't follow a common pattern like routes, services and models.{' '}
        <Button variant="link" className="h-auto p-0" onClick={onShowFolders}>
          Show the folder graph instead
        </Button>
      </EmptyState>
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">
          Files grouped by the job they do, from their folder and file names. An arrow means files
          in one layer import files in the other; the number counts those imports.
        </p>
        <DiagramExportBar
          diagram={diagram}
          repository={repo}
          name="layers"
          data={{
            diagram: 'layers',
            analysisId: id,
            repository: repo,
            note: data.note,
            settings: {},
            nodes: data.layers,
            edges: data.layerEdges,
          }}
        />
      </div>
      <div className={layer ? 'grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]' : ''}>
        <DiagramCanvas
          diagram={diagram}
          ariaLabel="Layers: kinds of files and the imports between them"
          selectedNodeId={selected}
          onNodeSelect={(node) => {
            const value = typeof node?.data?.layer === 'string' ? node.data.layer : null;
            setSelected((current) => (current === value ? null : value));
          }}
        />
        {layer && (
          <LayerDetails id={id} layer={layer} data={data} onClose={() => setSelected(null)} />
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        Click a layer to highlight what it imports and what imports it, and to list its files.
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs font-medium">Layers as a list</summary>
        <ul className="mt-2 flex flex-col gap-1 text-xs" aria-label="Layers">
          {data.layers.map((l) => (
            <li key={l.layer} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{LAYER_LABEL[l.layer] ?? l.layer}</span>
              <span className="text-muted-foreground">
                {plural(l.fileCount, 'file')}; {l.evidence.join('; ')}
              </span>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                aria-label={`Show the ${LAYER_LABEL[l.layer] ?? l.layer} layer`}
                onClick={() => setSelected(l.layer)}
              >
                Show
              </Button>
            </li>
          ))}
          {data.layerEdges.map((e) => (
            <li key={`${e.source}->${e.target}`} className="text-muted-foreground">
              {LAYER_LABEL[e.source] ?? e.source} → {LAYER_LABEL[e.target] ?? e.target}:{' '}
              {plural(e.count, 'import')}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export function ArchitectureTab({ id }: { id: string }) {
  const architecture = useArchitecture(id);
  const search = useSearch();
  const [location, navigate] = useLocation();
  const fromUrl = new URLSearchParams(search).get('view');
  const data = architecture.data;
  // Layers are the clearer picture when the repo has them; otherwise start with folders.
  const view: View =
    fromUrl === 'folders' || fromUrl === 'layers'
      ? fromUrl
      : data && data.layers.length < 2
        ? 'folders'
        : 'layers';
  const setView = (next: View) => navigate(`${location}?view=${next}`, { replace: true });

  if (architecture.isPending) return <LoadingBlock rows={10} label="Loading architecture" />;
  if (architecture.isError)
    return <ErrorState error={architecture.error} onRetry={() => void architecture.refetch()} />;

  return (
    <div className="flex flex-col gap-4">
      <StaticNote />
      <ViewSwitch view={view} onChange={setView} />
      {view === 'layers' ? (
        <LayerGraph id={id} data={data!} onShowFolders={() => setView('folders')} />
      ) : (
        <FolderMap id={id} />
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Entry points</CardTitle>
          </CardHeader>
          <CardContent>
            {data!.entryPoints.length === 0 ? (
              <p className="text-muted-foreground text-sm">No entry points were detected.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data!.entryPoints.map((entry) => (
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
        <Card>
          <CardHeader>
            <CardTitle>Technology signals</CardTitle>
          </CardHeader>
          <CardContent>
            {data!.technologies.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No known frameworks or tools were detected.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {data!.technologies.map((tech) => (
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
      </div>
    </div>
  );
}
