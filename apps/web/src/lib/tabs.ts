import {
  EMBEDDINGS_STAGE,
  GRAPH_DATA_STAGE,
  stageAtLeast,
  type AnalysisStage,
} from '@onboarder/shared';

export type TabId =
  | 'overview'
  | 'setup'
  | 'interview'
  | 'files'
  | 'dependencies'
  | 'architecture'
  | 'graph'
  | 'flow'
  | 'modules'
  | 'search'
  | 'impact'
  | 'pull-request'
  | 'ask';

export type TabGroup = 'explore' | 'understand' | 'learn';

/** Tabs are shown in these groups, in this order. */
export const TAB_GROUPS: readonly { id: TabGroup; label: string }[] = [
  { id: 'explore', label: 'Explore' },
  { id: 'understand', label: 'How it fits together' },
  { id: 'learn', label: 'Run it and learn' },
];

export interface TabConfig {
  id: TabId;
  label: string;
  /** One plain line saying what the tab is for (shown in the sidebar). */
  hint: string;
  group: TabGroup;
  /** The tab becomes usable once the analysis has reached this stage. */
  availableFrom: AnalysisStage;
  /** Not built yet: shown disabled with a "Coming soon" tooltip. */
  comingSoon?: boolean;
}

/** One place for every tab and the rule that decides when it can be used. */
export const ANALYSIS_TABS: readonly TabConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    hint: 'Start here: what this repo is',
    group: 'explore',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'files',
    label: 'Files',
    hint: 'Browse and read the code',
    group: 'explore',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'search',
    label: 'Search',
    hint: 'Find text in any file',
    group: 'explore',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'dependencies',
    label: 'Dependencies',
    hint: 'Packages and imports it uses',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'architecture',
    label: 'Architecture',
    hint: 'How the folders are organized',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'graph',
    label: 'Graph',
    hint: 'Which files use which',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'flow',
    label: 'Flow',
    hint: 'Follow the code from where it starts',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'modules',
    label: 'Modules',
    hint: 'Folders and how they connect',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'impact',
    label: 'Impact',
    hint: 'What a change would affect',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'pull-request',
    label: 'Pull request',
    hint: 'What a pull request touches',
    group: 'understand',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'ask',
    label: 'Ask',
    hint: 'Ask questions about the code',
    group: 'learn',
    availableFrom: EMBEDDINGS_STAGE,
  },
  {
    id: 'setup',
    label: 'Setup',
    hint: 'How to run it on your computer',
    group: 'learn',
    availableFrom: GRAPH_DATA_STAGE,
  },
  {
    id: 'interview',
    label: 'Interview',
    hint: 'Practice questions about this repo',
    group: 'learn',
    availableFrom: GRAPH_DATA_STAGE,
  },
];

export type TabAvailability =
  | { state: 'available' }
  | { state: 'coming_soon'; reason: string }
  | { state: 'waiting'; reason: string }
  | { state: 'failed'; reason: string };

export function tabAvailability(tab: TabConfig, stage: AnalysisStage): TabAvailability {
  if (tab.comingSoon) return { state: 'coming_soon', reason: 'Coming soon' };
  if (stage === 'failed') return { state: 'failed', reason: 'The analysis failed' };
  if (stageAtLeast(stage, tab.availableFrom)) return { state: 'available' };
  return { state: 'waiting', reason: `Available after the "${tab.availableFrom}" stage` };
}

export function findTab(id: string): TabConfig | undefined {
  return ANALYSIS_TABS.find((tab) => tab.id === id);
}
