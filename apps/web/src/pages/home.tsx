import { ArrowRight, GitBranch, Loader2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { DEMO_ANALYSIS_ID, type AnalysisStage } from '@onboarder/shared';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { relativeTime } from '@/lib/format';
import { useAnalysisStatus, useAnalyzeRepository, useRecentAnalyses } from '@/lib/queries';
import {
  EXAMPLE_REPOSITORIES,
  validateAnalyzeForm,
  type AnalyzeFormErrors,
} from '@/lib/validation';

export function StageBadge({ stage }: { stage: AnalysisStage }) {
  if (stage === 'ready') return <Badge variant="success">Ready</Badge>;
  if (stage === 'failed') return <Badge variant="destructive">Failed</Badge>;
  return <Badge variant="warning">{stage === 'queued' ? 'Queued' : `In progress: ${stage}`}</Badge>;
}

export function AnalyzeForm() {
  const [url, setUrl] = useState('');
  const [ref, setRef] = useState('');
  const [errors, setErrors] = useState<AnalyzeFormErrors>({});
  const [touched, setTouched] = useState(false);
  const [, navigate] = useLocation();
  const analyze = useAnalyzeRepository();
  const urlId = useId();
  const refId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    const found = validateAnalyzeForm({ url, ref });
    setErrors(found);
    if (found.url || found.ref) return;
    analyze.mutate(
      { url: url.trim(), ref: ref.trim() || undefined },
      { onSuccess: ({ analysisId }) => navigate(`/analysis/${analysisId}`) },
    );
  };

  // After the first submit, re-validate as the user types so errors clear immediately.
  const update = (next: { url?: string; ref?: string }) => {
    const values = { url: next.url ?? url, ref: next.ref ?? ref };
    if (next.url !== undefined) setUrl(next.url);
    if (next.ref !== undefined) setRef(next.ref);
    if (touched) setErrors(validateAnalyzeForm(values));
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4"
      aria-label="Analyze a repository"
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={urlId}>Public GitHub repository URL</Label>
          <Input
            id={urlId}
            value={url}
            onChange={(e) => update({ url: e.target.value })}
            placeholder="https://github.com/owner/name"
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            aria-invalid={!!errors.url}
            aria-describedby={errors.url ? `${urlId}-error` : undefined}
          />
          {errors.url && (
            <p id={`${urlId}-error`} className="text-destructive text-sm">
              {errors.url}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={refId}>
            Branch or tag <span className="text-muted-foreground font-normal">(optional)</span>
          </Label>
          <Input
            id={refId}
            value={ref}
            onChange={(e) => update({ ref: e.target.value })}
            placeholder="default branch"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!!errors.ref}
            aria-describedby={errors.ref ? `${refId}-error` : undefined}
          />
          {errors.ref && (
            <p id={`${refId}-error`} className="text-destructive text-sm">
              {errors.ref}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={analyze.isPending}>
          {analyze.isPending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight aria-hidden="true" />
          )}
          Analyze repository
        </Button>
        <span className="text-muted-foreground text-sm">Try:</span>
        {EXAMPLE_REPOSITORIES.map((example) => (
          <Button
            key={example.url}
            type="button"
            variant="outline"
            size="sm"
            title={example.description}
            onClick={() => {
              update({ url: example.url, ref: '' });
              setErrors({});
            }}
          >
            {example.label}
          </Button>
        ))}
      </div>
      {analyze.isError && <ErrorState error={analyze.error} />}
    </form>
  );
}

function RecentAnalyses() {
  const recent = useRecentAnalyses(10);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent analyses</CardTitle>
        <CardDescription>
          Every analysis is a separate snapshot. Open one to explore it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {recent.isPending && <LoadingBlock rows={3} label="Loading recent analyses" />}
        {recent.isError && (
          <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />
        )}
        {recent.isSuccess && recent.data.analyses.length === 0 && (
          <EmptyState title="No analyses yet">
            Analyze a repository above, or pick one of the examples.
          </EmptyState>
        )}
        {recent.isSuccess && recent.data.analyses.length > 0 && (
          <ul className="divide-y">
            {recent.data.analyses.map((a) => (
              <li key={a.analysisId}>
                <Link
                  href={`/analysis/${a.analysisId}`}
                  className="hover:bg-accent focus-visible:ring-ring/50 -mx-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2.5 outline-none focus-visible:ring-[3px]"
                >
                  <span className="font-medium">
                    {a.owner}/{a.name}
                  </span>
                  <span className="text-muted-foreground flex items-center gap-1 text-xs">
                    <GitBranch className="size-3" aria-hidden="true" />
                    {a.resolvedRef ?? a.requestedRef ?? 'default branch'}
                  </span>
                  <StageBadge stage={a.stage} />
                  <time
                    className="text-muted-foreground ml-auto text-xs"
                    dateTime={a.createdAt}
                    title={new Date(a.createdAt).toLocaleString()}
                  >
                    {relativeTime(a.createdAt)}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Shown when the server runs in DEMO_MODE: the bundled sample needs no internet or models. */
function DemoCard() {
  const demo = useAnalysisStatus(DEMO_ANALYSIS_ID);
  if (!demo.data) return null;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="font-medium">Try the demo</p>
          <p className="text-muted-foreground text-sm">
            A small bundled notes API, analyzed on this server without internet access.
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link href={`/analysis/${DEMO_ANALYSIS_ID}/overview`}>Open the demo</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function HomePage() {
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Understand a codebase before you touch it
        </h1>
        <p className="text-muted-foreground max-w-2xl">
          Paste a public GitHub repository to see its structure and detected static relationships.
          Analyzed code is read, never executed.
        </p>
      </section>
      <Card>
        <CardContent>
          <AnalyzeForm />
        </CardContent>
      </Card>
      <DemoCard />
      <RecentAnalyses />
    </div>
  );
}
