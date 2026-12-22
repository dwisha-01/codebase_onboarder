import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { useArchitecture } from '@/lib/queries';

const LAYER_LABEL: Record<string, string> = {
  routes: 'Routes',
  controllers: 'Controllers / handlers',
  services: 'Services',
  models: 'Models / data',
  ui: 'UI',
  middleware: 'Middleware',
  config: 'Configuration code',
  utilities: 'Utilities',
  tests: 'Tests',
};

const FILES_PER_LAYER = 12;

export function ArchitectureTab({ id }: { id: string }) {
  const architecture = useArchitecture(id);
  if (architecture.isPending) return <LoadingBlock rows={10} label="Loading architecture" />;
  if (architecture.isError)
    return <ErrorState error={architecture.error} onRetry={() => void architecture.refetch()} />;
  const data = architecture.data;

  return (
    <div className="flex flex-col gap-4">
      <StaticNote />
      <Card>
        <CardHeader>
          <CardTitle>Directory groups</CardTitle>
          <CardDescription>
            Source files grouped by top-level folder (or app/package in a monorepo), with imports
            between groups.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.groups.length === 0 ? (
            <EmptyState title="No source files were grouped" />
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Folder groups table"
              className="overflow-x-auto rounded"
            >
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-left text-xs">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Group</th>
                    <th className="py-1 pr-3 text-right font-medium">Files</th>
                    <th className="py-1 pr-3 font-medium">Languages</th>
                    <th className="py-1 pr-3 text-right font-medium">Internal links</th>
                    <th className="py-1 font-medium">Imports into</th>
                  </tr>
                </thead>
                <tbody>
                  {data.groups.map((group) => (
                    <tr key={group.group} className="border-t align-top">
                      <td className="py-1.5 pr-3 font-mono text-xs">{group.group}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {formatNumber(group.fileCount)}
                      </td>
                      <td className="text-muted-foreground py-1.5 pr-3 text-xs">
                        {group.languages.join(', ') || '—'}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {formatNumber(group.internalEdges)}
                      </td>
                      <td className="py-1.5 text-xs">
                        {group.outgoing.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          group.outgoing.slice(0, 5).map((o) => (
                            <span key={o.group} className="mr-2 inline-block font-mono">
                              {o.group} <span className="text-muted-foreground">×{o.edges}</span>
                            </span>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Layers</CardTitle>
          <CardDescription>
            Inferred from folder and file names and from detected endpoints; each layer shows its
            evidence.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.layers.length === 0 ? (
            <EmptyState title="No layers could be inferred">
              The folder and file names do not follow a recognizable convention.
            </EmptyState>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {data.layers.map((layer) => (
                <section
                  key={layer.layer}
                  aria-label={LAYER_LABEL[layer.layer] ?? layer.layer}
                  className="flex flex-col gap-1.5 rounded-md border p-3"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium">{LAYER_LABEL[layer.layer] ?? layer.layer}</h3>
                    <Badge variant="secondary">{formatNumber(layer.fileCount)} files</Badge>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    Evidence: {layer.evidence.join('; ')}
                  </p>
                  <ul className="flex flex-col">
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
                </section>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Entry points</CardTitle>
          </CardHeader>
          <CardContent>
            {data.entryPoints.length === 0 ? (
              <p className="text-muted-foreground text-sm">No entry points were detected.</p>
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
        <Card>
          <CardHeader>
            <CardTitle>Technology signals</CardTitle>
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
      </div>
    </div>
  );
}
