/** Sections of an analysis on the phone, in the order of the tab list. */
export const ANALYSIS_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'files', label: 'Files' },
] as const;

export type AnalysisTabId = (typeof ANALYSIS_TABS)[number]['id'];
