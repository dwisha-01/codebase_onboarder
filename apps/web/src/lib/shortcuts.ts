import type { TabId } from './tabs';

/** `g` then a key jumps to a tab. Shown in the help dialog in this order. */
export const GO_TO_TAB: { key: string; tab: TabId; label: string }[] = [
  { key: 'o', tab: 'overview', label: 'Overview' },
  { key: 'f', tab: 'files', label: 'Files' },
  { key: 's', tab: 'search', label: 'Search' },
  { key: 'd', tab: 'dependencies', label: 'Dependencies' },
  { key: 'r', tab: 'graph', label: 'Graph' },
  { key: 'p', tab: 'pull-request', label: 'Pull request' },
  { key: 'a', tab: 'ask', label: 'Ask' },
  { key: 'u', tab: 'setup', label: 'Setup' },
  { key: 'i', tab: 'interview', label: 'Interview' },
];

/** True when a key press should go to the focused control instead of a shortcut. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'range', 'reset'].includes(type);
}

/** The analysis id in the current path, if any. */
export function analysisIdFromPath(path: string): string | null {
  return /^\/analysis\/([^/]+)/.exec(path)?.[1] ?? null;
}
