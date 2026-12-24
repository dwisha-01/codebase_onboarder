/** The same sections and groups as the web app's sidebar. */
export const TAB_GROUPS = [
  { id: 'explore', label: 'Explore' },
  { id: 'understand', label: 'How it fits together' },
  { id: 'learn', label: 'Run it and learn' },
] as const;

export type TabGroup = (typeof TAB_GROUPS)[number]['id'];

export const ANALYSIS_TABS = [
  { id: 'overview', label: 'Overview', group: 'explore' },
  { id: 'files', label: 'Files', group: 'explore' },
] as const satisfies readonly { id: string; label: string; group: TabGroup }[];

export type AnalysisTabId = (typeof ANALYSIS_TABS)[number]['id'];

export function tabsInGroup(group: TabGroup) {
  return ANALYSIS_TABS.filter((tab) => tab.group === group);
}
