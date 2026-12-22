import { ExternalLink, GitBranch } from 'lucide-react';
import { graphDataAvailable } from '@onboarder/shared';
import { lazy, Suspense, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { ErrorState, LoadingBlock } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isApiError } from '@/lib/errors';
import { useAnalysisStatus, useOverview } from '@/lib/queries';
import { ANALYSIS_TABS, findTab, tabAvailability, type TabId } from '@/lib/tabs';
import { cn } from '@/lib/utils';
import { StageBadge } from '../home';
import { ReportButton } from './report-button';
import { OverviewTab } from './overview';
import { ProgressScreenContainer } from './progress-container';

// Overview is the landing tab and stays in the main bundle; every other tab (React Flow, the
// diagram exporters, the Ask chat) loads on first visit, which keeps the first load small.
const tab = <K extends string>(
  load: () => Promise<Record<K, (props: { id: string }) => ReactNode>>,
  name: K,
) => lazy(() => load().then((m) => ({ default: m[name] })));
const FilesTab = tab(() => import('./files'), 'FilesTab');
const DependenciesTab = tab(() => import('./dependencies'), 'DependenciesTab');
const ArchitectureTab = tab(() => import('./architecture'), 'ArchitectureTab');
const SearchTab = tab(() => import('./search'), 'SearchTab');
const AskTab = tab(() => import('./ask'), 'AskTab');
const GraphTab = tab(() => import('./graph'), 'GraphTab');
const FlowTab = tab(() => import('./flow'), 'FlowTab');
const ModulesTab = tab(() => import('./modules'), 'ModulesTab');
const ImpactTab = tab(() => import('./impact'), 'ImpactTab');
const SetupTab = tab(() => import('./setup'), 'SetupTab');
const InterviewTab = tab(() => import('./interview'), 'InterviewTab');

const TAB_CONTENT: Partial<Record<TabId, (props: { id: string }) => ReactNode>> = {
  overview: OverviewTab,
  setup: SetupTab,
  interview: InterviewTab,
  files: FilesTab,
  dependencies: DependenciesTab,
  architecture: ArchitectureTab,
  search: SearchTab,
  ask: AskTab,
  graph: GraphTab,
  flow: FlowTab,
  modules: ModulesTab,
  impact: ImpactTab,
};

function RepoHeader({ id }: { id: string }) {
  // The overview is cached and shared with the Overview tab, so this costs no extra request there.
  const overview = useOverview(id, 'app');
  const analysis = overview.data?.analysis;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h1 className="text-xl font-semibold tracking-tight">
        {analysis ? `${analysis.owner}/${analysis.name}` : 'Analysis'}
      </h1>
      {analysis && (
        <>
          <span className="text-muted-foreground flex items-center gap-1 text-sm">
            <GitBranch className="size-3.5" aria-hidden="true" />
            {analysis.resolvedRef ?? analysis.requestedRef ?? 'default branch'}
            {analysis.commitSha && (
              <span className="font-mono text-xs">@{analysis.commitSha.slice(0, 7)}</span>
            )}
          </span>
          <a
            href={analysis.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm"
          >
            GitHub <ExternalLink className="size-3" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <StageBadge stage={analysis.stage} />
          <ReportButton id={id} />
        </>
      )}
    </div>
  );
}

function TabNav({
  id,
  active,
  stage,
}: {
  id: string;
  active: TabId;
  stage: Parameters<typeof tabAvailability>[1];
}) {
  return (
    <nav aria-label="Analysis sections" className="-mx-4 overflow-x-auto px-4">
      <ul className="flex min-w-max gap-1 border-b">
        {ANALYSIS_TABS.map((tab) => {
          const availability = tabAvailability(tab, stage);
          const base =
            'inline-flex h-9 items-center border-b-2 px-3 text-sm whitespace-nowrap outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px] rounded-t-md';
          if (availability.state !== 'available') {
            return (
              <li key={tab.id}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      tabIndex={0}
                      aria-disabled="true"
                      className={cn(
                        base,
                        'text-muted-foreground/70 cursor-not-allowed border-transparent',
                      )}
                    >
                      {tab.label}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{availability.reason}</TooltipContent>
                </Tooltip>
              </li>
            );
          }
          const isActive = tab.id === active;
          return (
            <li key={tab.id}>
              <Link
                href={`/analysis/${id}/${tab.id}`}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  base,
                  isActive
                    ? 'border-primary font-medium'
                    : 'text-muted-foreground hover:text-foreground border-transparent',
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AnalysisLayout({ id, tab }: { id: string; tab: string }) {
  const status = useAnalysisStatus(id);

  if (status.isPending) return <LoadingBlock rows={6} label="Loading analysis" />;
  if (status.isError && !status.data) {
    return (
      <div className="flex max-w-2xl flex-col gap-4">
        <ErrorState
          error={status.error}
          onRetry={
            isApiError(status.error, 'analysis_not_found') ? undefined : () => void status.refetch()
          }
        />
        <Button asChild variant="outline" className="self-start">
          <Link href="/">Back to home</Link>
        </Button>
      </div>
    );
  }
  const data = status.data!;
  if (!graphDataAvailable(data.stage)) return <ProgressScreenContainer status={data} />;

  const config = findTab(tab);
  const availability = config ? tabAvailability(config, data.stage) : null;
  const Content = config ? TAB_CONTENT[config.id] : undefined;

  return (
    <div className="flex flex-col gap-4">
      <RepoHeader id={id} />
      <TabNav id={id} active={(config?.id ?? 'overview') as TabId} stage={data.stage} />
      <ErrorBoundary resetKey={tab}>
        {!config && (
          <ErrorState
            error={new Error(`There is no "${tab}" section. Pick one of the tabs above.`)}
          />
        )}
        {config && availability?.state !== 'available' && (
          <ErrorState
            error={
              new Error(
                `${config.label}: ${availability && 'reason' in availability ? availability.reason : 'not available'}.`,
              )
            }
          />
        )}
        {config && availability?.state === 'available' && Content && (
          <Suspense fallback={<LoadingBlock label={`Loading ${config.label}…`} />}>
            <Content id={id} />
          </Suspense>
        )}
      </ErrorBoundary>
    </div>
  );
}
