import { useQuery } from '@tanstack/react-query';
import type { HealthResponse } from '@onboarder/shared';
import { CheckCircle2, CircleAlert, CircleDashed, XCircle, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { CopyButton } from '@/components/code-block';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

type State = 'ready' | 'optional' | 'broken';

const STATE: Record<State, { icon: LucideIcon; label: string; className: string }> = {
  ready: { icon: CheckCircle2, label: 'Ready', className: 'text-success' },
  optional: { icon: CircleDashed, label: 'Not installed (optional)', className: 'text-warning' },
  broken: { icon: XCircle, label: 'Needs fixing', className: 'text-destructive' },
};

function Command({ command }: { command: string }) {
  return (
    <span className="bg-code-bg inline-flex items-center gap-1 rounded-md border border-border py-0.5 pr-0.5 pl-2">
      <code className="font-mono text-sm">{command}</code>
      <CopyButton text={command} label={`Copy ${command}`} what="Command" />
    </span>
  );
}

/** One capability, in plain words: what it is for, whether it works, and how to fix it. */
function Capability({
  title,
  state,
  children,
}: {
  title: string;
  state: State;
  children: ReactNode;
}) {
  const { icon: Icon, label, className } = STATE[state];
  return (
    <li className="flex gap-4 py-5 first:pt-0 last:pb-0">
      <Icon className={cn('mt-0.5 size-5 shrink-0', className)} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <h3 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-semibold">
          {title}
          <span className={cn('text-sm font-medium', className)}>{label}</span>
        </h3>
        <div className="text-muted-foreground flex flex-col gap-2 text-sm leading-relaxed">
          {children}
        </div>
      </div>
    </li>
  );
}

function overall(data: HealthResponse): { title: string; text: string; tone: State } {
  if (!data.storage.ok || !data.git.ok)
    return {
      title: 'Something needs fixing before you can analyze',
      text: 'See the item marked “Needs fixing” below.',
      tone: 'broken',
    };
  if (data.status === 'degraded')
    return {
      title: 'You can analyze repositories now',
      text: 'One optional extra is not installed. Everything else works without it.',
      tone: 'optional',
    };
  return { title: 'Everything is set up', text: 'All features are available.', tone: 'ready' };
}

/** Plain-language status for people; the raw server details are folded away at the bottom. */
export function SystemStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.health({ signal }),
    retry: false,
  });

  if (health.isPending)
    return (
      <p className="text-muted-foreground text-sm" role="status">
        Checking the server…
      </p>
    );

  if (health.isError)
    return (
      <div
        role="alert"
        className="bg-card flex flex-col items-start gap-3 rounded-lg border border-border p-5"
      >
        <h2 className="flex items-center gap-2 font-semibold">
          <CircleAlert className="text-destructive size-5" aria-hidden="true" />
          The server is not running
        </h2>
        <p className="text-muted-foreground text-sm">
          Open a terminal in the project folder and start it with <Command command="pnpm dev" />,
          then try again.
        </p>
        <Button variant="outline" size="sm" onClick={() => void health.refetch()}>
          Try again
        </Button>
        <p className="text-muted-foreground text-xs">Details: {health.error.message}</p>
      </div>
    );

  const data = health.data;
  const summary = overall(data);
  const { embedding, generation } = data.models;
  const canAnalyze = data.storage.ok && data.git.ok;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight">{summary.title}</h2>
        <p className="text-muted-foreground">{summary.text}</p>
      </div>

      <ul className="bg-card divide-y divide-border rounded-lg border border-border p-5 sm:p-6">
        <Capability title="Analyze repositories" state={canAnalyze ? 'ready' : 'broken'}>
          {canAnalyze ? (
            <p>Paste a GitHub link on the home page to start.</p>
          ) : !data.git.ok ? (
            <p>
              Git is not installed or not on PATH, so repositories cannot be downloaded. Install Git
              (git-scm.com), restart the terminal, and run <Command command="pnpm dev" /> again.
            </p>
          ) : (
            <p>The app could not open its storage: {data.storage.error}</p>
          )}
        </Capability>

        <Capability
          title="Search the code by meaning"
          state={embedding.present ? 'ready' : 'optional'}
        >
          {embedding.present ? (
            <p>Ask can find relevant code even when your words differ from the code’s.</p>
          ) : (
            <>
              <p>Without it, Ask is not available. Everything else still works.</p>
              {embedding.fixCommand && (
                <p>
                  To install, run <Command command={embedding.fixCommand} /> in the project folder,
                  then restart <code className="font-mono">pnpm dev</code>.
                </p>
              )}
            </>
          )}
        </Capability>

        <Capability
          title="Written answers in Ask"
          state={generation.present ? 'ready' : 'optional'}
        >
          {generation.present ? (
            <>
              <p>Ask writes answers in sentences, with numbered links to the code it used.</p>
              {generation.modelId.includes('0.5B') ? (
                <p>
                  It uses the small, fast model. For better answers, put{' '}
                  <code className="font-mono">ASK_MODEL=large</code> in{' '}
                  <code className="font-mono">.env</code>, run{' '}
                  <Command command="pnpm models:download" /> (about 1.9 GB) and restart.
                </p>
              ) : (
                <p>
                  It uses <span className="font-mono text-xs">{generation.modelId}</span>.
                </p>
              )}
            </>
          ) : (
            <>
              <p>
                Ask still works without it: it shows the most relevant pieces of code instead of a
                written answer.
              </p>
              {generation.fixCommand && (
                <p>
                  To get written answers, run <Command command={generation.fixCommand} /> in the
                  project folder (a one-time download of about 500 MB), then restart{' '}
                  <code className="font-mono">pnpm dev</code>.
                </p>
              )}
            </>
          )}
        </Capability>
      </ul>

      <details className="group rounded-lg border border-border">
        <summary className="text-muted-foreground hover:text-foreground cursor-pointer rounded-lg px-5 py-3 text-sm font-medium">
          Technical details
        </summary>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-border px-5 py-4 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">Where analyses are saved</dt>
          <dd className="font-mono text-xs break-all">{data.storage.dataDir}</dd>
          <dt className="text-muted-foreground">Database</dt>
          <dd>
            {data.storage.ok
              ? `SQLite ${data.storage.sqliteVersion}, full-text search ${data.storage.fts5 ? 'on' : 'off'}`
              : data.storage.error}
          </dd>
          <dt className="text-muted-foreground">Git</dt>
          <dd>{data.git.ok ? data.git.version : 'not found'}</dd>
          <dt className="text-muted-foreground">Search model</dt>
          <dd className="font-mono text-xs break-all">{embedding.modelId}</dd>
          <dt className="text-muted-foreground">Answer model</dt>
          <dd className="font-mono text-xs break-all">{generation.modelId}</dd>
          <dt className="text-muted-foreground">Server version</dt>
          <dd>
            {data.version}
            {data.demoMode ? ' (demo mode)' : ''}
          </dd>
        </dl>
      </details>
    </div>
  );
}
