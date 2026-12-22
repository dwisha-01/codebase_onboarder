import {
  ArrowRight,
  Eye,
  GitBranch,
  Loader2,
  MessageSquareText,
  Network,
  PlayCircle,
} from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { DEMO_ANALYSIS_ID, type AnalysisStage } from '@onboarder/shared';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDocumentTitle } from '@/lib/document-title';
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
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-start">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={urlId}>Public GitHub repository URL</Label>
          <div className="relative">
            <GitBranch
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              id={urlId}
              value={url}
              onChange={(e) => update({ url: e.target.value })}
              placeholder="https://github.com/owner/name"
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
              autoFocus
              data-shortcut="search"
              className="h-11 pl-9 text-base"
              aria-invalid={!!errors.url}
              aria-describedby={errors.url ? `${urlId}-error` : undefined}
            />
          </div>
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
            className="h-11"
            aria-invalid={!!errors.ref}
            aria-describedby={errors.ref ? `${refId}-error` : undefined}
          />
          {errors.ref && (
            <p id={`${refId}-error`} className="text-destructive text-sm">
              {errors.ref}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span aria-hidden="true" className="hidden text-sm leading-none select-none sm:block">
            &nbsp;
          </span>
          <Button type="submit" size="lg" disabled={analyze.isPending} className="w-full sm:w-auto">
            {analyze.isPending ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRight aria-hidden="true" />
            )}
            Analyze repository
          </Button>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Example repositories"
      >
        <span className="text-muted-foreground text-sm">Try an example:</span>
        {EXAMPLE_REPOSITORIES.map((example) => (
          <button
            key={example.url}
            type="button"
            title={example.description}
            onClick={() => {
              update({ url: example.url, ref: '' });
              setErrors({});
            }}
            className="bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 font-mono text-xs transition-colors duration-(--duration-fast)"
          >
            {example.label}
          </button>
        ))}
      </div>
      {analyze.isError && <ErrorState error={analyze.error} />}
    </form>
  );
}

function RecentAnalyses() {
  const recent = useRecentAnalyses(9);
  return (
    <section aria-labelledby="recent-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id="recent-title" className="text-lg font-semibold tracking-tight">
          Recent analyses
        </h2>
        <p className="text-muted-foreground text-sm">
          Every analysis is a separate snapshot. Open one to explore it.
        </p>
      </div>
      {recent.isPending && <LoadingBlock rows={3} label="Loading recent analyses" shape="cards" />}
      {recent.isError && <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />}
      {recent.isSuccess && recent.data.analyses.length === 0 && (
        <EmptyState title="No analyses yet">
          Analyze a repository above, or pick one of the examples.
        </EmptyState>
      )}
      {recent.isSuccess && recent.data.analyses.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {recent.data.analyses.map((a) => (
            <li key={a.analysisId}>
              <Link
                href={`/analysis/${a.analysisId}`}
                className="bg-card hover:border-primary/50 group flex h-full flex-col gap-3 rounded-xl border border-border p-4 shadow-sm transition-colors duration-(--duration-fast)"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 font-medium break-words">
                    <span className="text-muted-foreground font-normal">{a.owner}/</span>
                    {a.name}
                  </span>
                  <StageBadge stage={a.stage} />
                </div>
                <div className="text-muted-foreground mt-auto flex items-center gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-1">
                    <GitBranch className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {a.resolvedRef ?? a.requestedRef ?? 'default branch'}
                    </span>
                  </span>
                  <time
                    className="ml-auto shrink-0"
                    dateTime={a.createdAt}
                    title={new Date(a.createdAt).toLocaleString()}
                  >
                    {relativeTime(a.createdAt)}
                  </time>
                  <ArrowRight
                    className="size-3.5 shrink-0 transition-transform duration-(--duration-fast) group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Shown when the server runs in DEMO_MODE: the bundled sample needs no internet or models. */
function DemoCard() {
  const demo = useAnalysisStatus(DEMO_ANALYSIS_ID);
  if (!demo.data) return null;
  return (
    <div className="border-primary/30 bg-accent/40 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="bg-primary text-primary-foreground grid size-9 shrink-0 place-items-center rounded-lg">
          <PlayCircle className="size-5" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-0.5">
          <p className="font-medium">Try the demo</p>
          <p className="text-muted-foreground text-sm">
            A small bundled notes API, analyzed on this server without internet access.
          </p>
        </div>
      </div>
      <Button asChild variant="outline">
        <Link href={`/analysis/${DEMO_ANALYSIS_ID}/overview`}>
          Open the demo <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}

const PROMISES = [
  { icon: Eye, text: 'Read, never executed' },
  { icon: Network, text: 'Dependencies, architecture and flow' },
  { icon: MessageSquareText, text: 'Answers that cite the code' },
];

export function HomePage() {
  useDocumentTitle(null);
  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-6 pt-2 sm:pt-6">
        <div className="flex max-w-3xl flex-col gap-3">
          <h1 className="text-display font-semibold tracking-tight text-balance">
            Understand a codebase before you touch it
          </h1>
          <p className="text-muted-foreground text-lg text-pretty">
            Paste a public GitHub repository to see its structure and detected static relationships.
            Analyzed code is read, never executed.
          </p>
          <ul className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {PROMISES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-1.5">
                <Icon className="text-primary size-4" aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 shadow-md sm:p-6">
          <AnalyzeForm />
        </div>
        <DemoCard />
      </section>
      <RecentAnalyses />
    </div>
  );
}
