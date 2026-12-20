import { useQuery } from '@tanstack/react-query';
import type { HealthResponse, ModelStatus } from '@onboarder/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

const STATUS_LABEL: Record<
  HealthResponse['status'],
  { text: string; variant: 'success' | 'warning' | 'destructive' }
> = {
  ok: { text: 'All systems ready', variant: 'success' },
  degraded: { text: 'Partially ready', variant: 'warning' },
  error: { text: 'Storage unavailable', variant: 'destructive' },
};

function ModelRow({ model }: { model: ModelStatus }) {
  return (
    <li className="flex flex-col gap-1 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium capitalize">{model.role}</span>
        <code className="text-muted-foreground text-xs break-all">{model.modelId}</code>
        <Badge variant={model.present ? 'success' : 'warning'}>
          {model.present ? 'present' : 'missing'}
        </Badge>
      </div>
      {!model.present && model.fixCommand && (
        <p className="text-muted-foreground text-sm">
          Fix:{' '}
          <code className="bg-muted rounded px-1.5 py-0.5 text-foreground">{model.fixCommand}</code>
        </p>
      )}
    </li>
  );
}

/** Live view of GET /healthz: storage, git and local model availability. */
export function SystemStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.health({ signal }),
    retry: false,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>System status</CardTitle>
        <CardDescription>
          What the API server reports about storage, git and local models.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {health.isPending && (
          <p className="text-muted-foreground text-sm" role="status">
            Checking the API server…
          </p>
        )}

        {health.isError && (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p className="text-sm">
              Could not reach the API server. Start it with{' '}
              <code className="bg-muted rounded px-1.5 py-0.5">pnpm dev</code> from the repository
              root.
            </p>
            <p className="text-muted-foreground text-xs">{health.error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void health.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {health.isSuccess && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_LABEL[health.data.status].variant}>
                {STATUS_LABEL[health.data.status].text}
              </Badge>
              {health.data.demoMode && <Badge variant="secondary">Demo mode</Badge>}
              <span className="text-muted-foreground text-xs">API v{health.data.version}</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Storage</dt>
              <dd>
                {health.data.storage.ok
                  ? `SQLite ${health.data.storage.sqliteVersion}, FTS5 ${health.data.storage.fts5 ? 'on' : 'off'}`
                  : health.data.storage.error}
              </dd>
              <dt className="text-muted-foreground">Data folder</dt>
              <dd className="break-all">
                <code className="text-xs">{health.data.storage.dataDir}</code>
              </dd>
              <dt className="text-muted-foreground">Git</dt>
              <dd>{health.data.git.ok ? `git ${health.data.git.version}` : 'not found on PATH'}</dd>
            </dl>
            <ul className="divide-y">
              <ModelRow model={health.data.models.embedding} />
              <ModelRow model={health.data.models.generation} />
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
