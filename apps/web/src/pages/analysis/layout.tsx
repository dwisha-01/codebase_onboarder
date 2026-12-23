import {
  Boxes,
  ExternalLink,
  FolderTree,
  GitBranch,
  GitPullRequest,
  GraduationCap,
  Layers,
  LayoutDashboard,
  MessageSquareText,
  Network,
  Package,
  Route,
  Search as SearchIcon,
  Target,
  Terminal,
  type LucideIcon,
} from 'lucide-react';
import { graphDataAvailable } from '@onboarder/shared';
import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { ErrorState, LoadingBlock, type LoadingShape } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isApiError } from '@/lib/errors';
import { useAnalysisStatus, useOverview } from '@/lib/queries';
import { useDocumentTitle } from '@/lib/document-title';
import { ANALYSIS_TABS, findTab, TAB_GROUPS, tabAvailability, type TabId } from '@/lib/tabs';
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
const PullRequestTab = tab(() => import('./pull-request'), 'PullRequestTab');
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
  'pull-request': PullRequestTab,
};

function RepoHeader({ id }: { id: string }) {
  // The overview is cached and shared with the Overview tab, so this costs no extra request there.
  const overview = useOverview(id, 'app');
  const analysis = overview.data?.analysis;
  return (
    <div className="flex min-w-0 items-center gap-3 py-2.5 lg:flex-col lg:items-stretch lg:gap-3 lg:py-0">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="min-w-0 truncate text-lg leading-tight font-semibold tracking-tight lg:text-xl lg:break-words lg:whitespace-normal">
          {analysis ? (
            <>
              <span className="text-muted-foreground font-normal">{analysis.owner}/</span>
              <wbr />
              {analysis.name}
            </>
          ) : (
            'Analysis'
          )}
        </h1>
        {analysis && (
          <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <StageBadge stage={analysis.stage} />
            <span className="hidden items-center gap-1 sm:flex">
              <GitBranch className="size-3.5" aria-hidden="true" />
              <span className="sr-only">Branch or tag:</span>
              {analysis.resolvedRef ?? analysis.requestedRef ?? 'default branch'}
            </span>
            <a
              href={analysis.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground hidden items-center gap-1 rounded sm:flex"
            >
              GitHub <ExternalLink className="size-3" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </div>
        )}
      </div>
      {analysis && <ReportButton id={id} />}
    </div>
  );
}

const TAB_ICON: Record<TabId, LucideIcon> = {
  overview: LayoutDashboard,
  files: FolderTree,
  search: SearchIcon,
  dependencies: Package,
  architecture: Layers,
  graph: Network,
  flow: Route,
  modules: Boxes,
  impact: Target,
  'pull-request': GitPullRequest,
  ask: MessageSquareText,
  setup: Terminal,
  interview: GraduationCap,
};

/**
 * One navigation for every screen size: a scrolling bar under the repo name on phones and tablets,
 * a sidebar with a line of explanation per section on wide screens.
 */
function TabNav({
  id,
  active,
  stage,
}: {
  id: string;
  active: TabId;
  stage: Parameters<typeof tabAvailability>[1];
}) {
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    // Keep the current tab visible in the scrolling bar on phones.
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  const item =
    'group flex items-center gap-2.5 rounded-lg px-2.5 text-sm whitespace-nowrap transition-colors duration-(--duration-fast) h-10 lg:h-auto lg:items-start lg:py-2 lg:whitespace-normal';
  return (
    <nav
      aria-label="Analysis sections"
      className="-mx-4 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] lg:mx-0 lg:overflow-visible lg:px-0 lg:pb-0"
    >
      <ul className="flex min-w-max items-center gap-1 lg:min-w-0 lg:flex-col lg:items-stretch lg:gap-5">
        {TAB_GROUPS.map((group, gi) => (
          <li
            key={group.id}
            className="flex items-center gap-1 lg:flex-col lg:items-stretch lg:gap-1"
          >
            {gi > 0 && <span aria-hidden="true" className="bg-border mx-2 h-5 w-px lg:hidden" />}
            <span className="text-muted-foreground px-1 text-xs font-medium lg:px-2.5 lg:pb-1 lg:text-[0.8125rem]">
              {group.label}
            </span>
            <ul
              aria-label={group.label}
              className="flex items-center gap-1 lg:flex-col lg:items-stretch lg:gap-0.5"
            >
              {ANALYSIS_TABS.filter((t) => t.group === group.id).map((tab) => {
                const Icon = TAB_ICON[tab.id];
                const availability = tabAvailability(tab, stage);
                const hintId = `tab-hint-${tab.id}`;
                const body = (
                  <>
                    <Icon className="size-4 shrink-0 lg:mt-0.5" aria-hidden="true" />
                    <span className="flex min-w-0 flex-col">
                      <span>{tab.label}</span>
                      <span
                        id={hintId}
                        className="text-muted-foreground hidden text-xs leading-snug font-normal lg:block"
                      >
                        {tab.hint}
                      </span>
                    </span>
                  </>
                );
                if (availability.state !== 'available') {
                  return (
                    <li key={tab.id}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            tabIndex={0}
                            aria-disabled="true"
                            aria-describedby={hintId}
                            className={cn(
                              item,
                              'text-muted-foreground cursor-not-allowed opacity-60',
                            )}
                          >
                            {body}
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
                      ref={isActive ? activeRef : undefined}
                      href={`/analysis/${id}/${tab.id}`}
                      aria-current={isActive ? 'page' : undefined}
                      aria-describedby={hintId}
                      className={cn(
                        item,
                        isActive
                          ? 'bg-accent text-accent-foreground lg:bg-card lg:text-foreground font-semibold lg:rounded-l-none lg:shadow-[inset_3px_0_0_var(--primary),0_1px_2px_rgb(0_0_0/0.04)]'
                          : 'text-foreground/80 hover:bg-muted lg:hover:bg-card hover:text-foreground',
                      )}
                    >
                      {body}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const FALLBACK_SHAPE: Partial<Record<TabId, LoadingShape>> = {
  overview: 'dashboard',
  graph: 'diagram',
  flow: 'diagram',
  modules: 'diagram',
  impact: 'diagram',
  'pull-request': 'document',
  architecture: 'document',
  ask: 'chat',
  setup: 'document',
  interview: 'document',
};

function TabTitle({ id, label }: { id: string; label: string }) {
  const analysis = useOverview(id, 'app').data?.analysis;
  useDocumentTitle(label, analysis ? `${analysis.owner}/${analysis.name}` : null);
  return null;
}

export function AnalysisLayout({ id, tab }: { id: string; tab: string }) {
  const status = useAnalysisStatus(id);

  if (status.isPending) return <LoadingBlock rows={6} label="Loading analysis" shape="page" />;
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
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:items-start lg:gap-10">
      <TabTitle id={id} label={config?.label ?? 'Analysis'} />
      <aside
        aria-label="Repository and sections"
        className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-30 -mx-4 -mt-6 border-b border-border px-4 backdrop-blur sm:-mt-8 lg:top-6 lg:mx-0 lg:mt-0 lg:flex lg:max-h-[calc(100dvh-3rem)] lg:flex-col lg:gap-6 lg:overflow-y-auto lg:rounded-xl lg:border lg:border-border lg:bg-muted lg:p-4 lg:backdrop-blur-none"
      >
        <RepoHeader id={id} />
        <TabNav id={id} active={(config?.id ?? 'overview') as TabId} stage={data.stage} />
      </aside>
      <div className="flex min-w-0 flex-col gap-5">
        <h2 className="text-2xl font-semibold tracking-tight">{config?.label ?? 'Analysis'}</h2>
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
            <Suspense
              fallback={
                <LoadingBlock
                  label={`Loading ${config.label}…`}
                  shape={FALLBACK_SHAPE[config.id]}
                />
              }
            >
              <Content id={id} />
            </Suspense>
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
