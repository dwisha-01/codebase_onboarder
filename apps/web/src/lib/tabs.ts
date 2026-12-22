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
  | 'ask';

export interface TabConfig {
  id: TabId;
  label: string;
  /** The tab becomes usable once the analysis has reached this stage. */
  availableFrom: AnalysisStage;
  /** Not built yet: shown disabled with a "Coming soon" tooltip. */
  comingSoon?: boolean;
}

/** One place for every tab and the rule that decides when it can be used. */
export const ANALYSIS_TABS: readonly TabConfig[] = [
  { id: 'overview', label: 'Overview', availableFrom: GRAPH_DATA_STAGE },
  { id: 'setup', label: 'Setup', availableFrom: GRAPH_DATA_STAGE },
  { id: 'interview', label: 'Interview', availableFrom: GRAPH_DATA_STAGE },
  { id: 'files', label: 'Files', availableFrom: GRAPH_DATA_STAGE },
  { id: 'dependencies', label: 'Dependencies', availableFrom: GRAPH_DATA_STAGE },
  { id: 'architecture', label: 'Architecture', availableFrom: GRAPH_DATA_STAGE },
  { id: 'graph', label: 'Dependency Graph', availableFrom: GRAPH_DATA_STAGE },
  { id: 'flow', label: 'Execution Flow', availableFrom: GRAPH_DATA_STAGE },
  { id: 'modules', label: 'Module Map', availableFrom: GRAPH_DATA_STAGE },
  { id: 'search', label: 'Search', availableFrom: GRAPH_DATA_STAGE },
  { id: 'impact', label: 'Impact', availableFrom: GRAPH_DATA_STAGE },
  { id: 'ask', label: 'Ask', availableFrom: EMBEDDINGS_STAGE },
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
