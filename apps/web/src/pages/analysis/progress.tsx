import { Check, Loader2, RotateCw, X } from 'lucide-react';
import { failedStageIndex, STAGE_ORDER, STAGE_TEXT, type AnalysisStatus } from '@onboarder/shared';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useRetryAnalysis } from '@/lib/queries';
import { cn } from '@/lib/utils';

export function ProgressScreen({ status }: { status: AnalysisStatus }) {
  const retry = useRetryAnalysis(status.analysisId);
  const failed = status.stage === 'failed';
  const currentIndex = failed
    ? failedStageIndex(status.progress)
    : STAGE_ORDER.indexOf(status.stage);
  const percent = Math.round(status.progress * 100);

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>{failed ? 'The analysis failed' : 'Analyzing the repository'}</CardTitle>
        <CardDescription>
          {failed
            ? 'Nothing was kept from the failed attempt. You can retry it as a new attempt.'
            : 'This page updates by itself. You can leave and come back; the analysis keeps running.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {!failed && (
          <div className="flex flex-col gap-1.5">
            <Progress value={percent} label="Analysis progress" />
            <p className="text-muted-foreground text-xs" aria-live="polite">
              {percent}% · {STAGE_TEXT[status.stage]}
            </p>
          </div>
        )}

        <ol className="flex flex-col gap-1" aria-label="Analysis stages">
          {STAGE_ORDER.map((stage, index) => {
            const done = index < currentIndex || status.stage === 'ready';
            const current = index === currentIndex && status.stage !== 'ready';
            return (
              <li
                key={stage}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-md px-2 py-1.5 text-sm',
                  current && !failed && 'bg-accent font-medium',
                  current && failed && 'bg-destructive/10 font-medium',
                  !done && !current && 'text-muted-foreground',
                )}
              >
                <span className="flex size-5 items-center justify-center" aria-hidden="true">
                  {done ? (
                    <Check className="size-4 text-success" />
                  ) : current && failed ? (
                    <X className="text-destructive size-4" />
                  ) : current ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <span className="bg-muted-foreground/40 size-1.5 rounded-full" />
                  )}
                </span>
                <span className="capitalize">{stage}</span>
                <span className="text-muted-foreground hidden text-xs sm:inline">
                  {STAGE_TEXT[stage]}
                </span>
                <span className="sr-only">
                  {done
                    ? '(done)'
                    : current
                      ? failed
                        ? '(failed here)'
                        : '(in progress)'
                      : '(waiting)'}
                </span>
              </li>
            );
          })}
        </ol>

        {failed && (
          <div className="flex flex-col items-start gap-3" role="alert">
            <div className="border-destructive/30 bg-destructive/5 w-full rounded-lg border p-3 text-sm">
              <p className="font-medium">
                {status.error?.message ?? 'The analysis stopped with an unknown error.'}
              </p>
              {status.error?.code && (
                <p className="text-muted-foreground mt-1 font-mono text-xs">{status.error.code}</p>
              )}
            </div>
            {status.canRetry && (
              <Button onClick={() => retry.mutate()} disabled={retry.isPending}>
                {retry.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCw aria-hidden="true" />
                )}
                Retry analysis
              </Button>
            )}
            {retry.isError && <ErrorState error={retry.error} />}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
