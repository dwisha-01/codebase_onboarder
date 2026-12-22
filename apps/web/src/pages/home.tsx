import { ArrowRight, GitBranch, Loader2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { DEMO_ANALYSIS_ID, type AnalysisStage } from '@onboarder/shared';
import { RepoMapIllustration } from '@/components/repo-map-illustration';
import { ErrorState, LoadingBlock } from '@/components/states';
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
        <span className="text-muted-foreground text-sm">No link handy? Try one:</span>
        {EXAMPLE_REPOSITORIES.map((example) => (
          <button
            key={example.url}
            type="button"
            title={example.description}
            onClick={() => {
              update({ url: example.url, ref: '' });
              setErrors({});
            }}
            className="text-foreground hover:border-primary hover:text-primary inline-flex h-8 items-center rounded-md border border-border bg-transparent px-2.5 font-mono text-[0.8125rem] transition-colors duration-(--duration-fast)"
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
  const recent = useRecentAnalyses(8);
  return (
    <section aria-labelledby="recent-title" className="flex flex-col gap-3">
      <h2 id="recent-title" className="text-xl font-semibold tracking-tight">
        Your recent analyses
      </h2>
      {recent.isPending && <LoadingBlock rows={3} label="Loading recent analyses" />}
      {recent.isError && <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />}
      {recent.isSuccess && recent.data.analyses.length === 0 && (
        <p className="text-muted-foreground rounded-lg border border-dashed border-border px-4 py-6 text-sm">
          Nothing analyzed yet. Paste a repository link above, and it will show up here so you can
          come back to it.
        </p>
      )}
      {recent.isSuccess && recent.data.analyses.length > 0 && (
        <ul className="bg-card divide-y divide-border overflow-hidden rounded-lg border border-border">
          {recent.data.analyses.map((a) => (
            <li key={a.analysisId}>
              <Link
                href={`/analysis/${a.analysisId}`}
                className="hover:bg-muted/60 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3"
              >
                <span className="min-w-0 flex-1 font-medium break-words">
                  <span className="text-muted-foreground font-normal">{a.owner}/</span>
                  {a.name}
                </span>
                <span className="text-muted-foreground flex items-center gap-1 text-sm">
                  <GitBranch className="size-3.5" aria-hidden="true" />
                  {a.resolvedRef ?? a.requestedRef ?? 'default branch'}
                </span>
                <StageBadge stage={a.stage} />
                <time
                  className="text-muted-foreground w-24 text-right text-sm"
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
    </section>
  );
}

/** Shown when the server runs in DEMO_MODE: the bundled sample needs no internet or models. */
function DemoCard() {
  const demo = useAnalysisStatus(DEMO_ANALYSIS_ID);
  if (!demo.data) return null;
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <span>
        <span className="text-foreground font-medium">Try the demo:</span> a small notes API,
        already analyzed on this computer.
      </span>
      <Button asChild variant="outline" size="sm">
        <Link href={`/analysis/${DEMO_ANALYSIS_ID}/overview`}>Open the demo</Link>
      </Button>
    </p>
  );
}

const STEPS = [
  {
    title: 'Paste a link',
    text: 'Any public GitHub repository. Add a branch or tag if you want something other than the default.',
  },
  {
    title: 'It reads the code',
    text: 'The repository is downloaded and read file by file. Nothing in it is run. Small projects take under a minute.',
  },
  {
    title: 'Find your way around',
    text: 'See where the app starts, how files depend on each other, how to run it, and ask questions about the code.',
  },
];

export function HomePage() {
  useDocumentTitle(null);
  return (
    <div className="flex flex-col gap-14 pb-8">
      <section className="grid items-center gap-10 pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:pt-10">
        <div className="flex flex-col gap-5">
          <h1 className="text-display max-w-[15ch] font-semibold tracking-[-0.025em]">
            Understand a codebase before you touch it
          </h1>
          <p className="text-muted-foreground max-w-[58ch] text-lg leading-relaxed">
            Paste a link to a public GitHub repository. You get a map of the code: where it starts,
            how the files connect, and how to get it running.
          </p>
        </div>
        <RepoMapIllustration className="hidden w-full lg:block" />
      </section>

      <section aria-label="Analyze a repository" className="-mt-6 flex flex-col gap-4">
        <div className="bg-card rounded-xl border border-border p-4 shadow-md sm:p-6">
          <AnalyzeForm />
        </div>
        <DemoCard />
      </section>

      <section aria-labelledby="how-title" className="flex flex-col gap-5">
        <h2 id="how-title" className="text-xl font-semibold tracking-tight">
          How it works
        </h2>
        <ol className="grid gap-6 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span
                aria-hidden="true"
                className="border-primary text-primary grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold"
              >
                {i + 1}
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold">{step.title}</h3>
                <p className="text-muted-foreground text-sm leading-relaxed">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <RecentAnalyses />
    </div>
  );
}
