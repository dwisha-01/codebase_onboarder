import { ANALYSIS_STAGES } from '@onboarder/shared';
import { describe, expect, it } from 'vitest';
import { ANALYSIS_TABS, findTab, tabAvailability } from './tabs';

const tab = (id: string) => findTab(id)!;

describe('tab availability rules', () => {
  it('lists the tabs in order with coming-soon tabs marked', () => {
    expect(ANALYSIS_TABS.map((t) => t.id)).toEqual([
      'overview',
      'files',
      'search',
      'dependencies',
      'architecture',
      'graph',
      'flow',
      'modules',
      'impact',
      'pull-request',
      'ask',
      'setup',
      'interview',
    ]);
    expect(ANALYSIS_TABS.map((t) => t.group)).toEqual([
      'explore',
      'explore',
      'explore',
      'understand',
      'understand',
      'understand',
      'understand',
      'understand',
      'understand',
      'understand',
      'learn',
      'learn',
      'learn',
    ]);
    expect(ANALYSIS_TABS.filter((t) => t.comingSoon)).toEqual([]);
  });

  it('scan/graph tabs wait until graph data is stored, then stay available', () => {
    for (const stage of ['queued', 'cloning', 'scanning', 'analyzing', 'graphing'] as const) {
      expect(tabAvailability(tab('overview'), stage).state).toBe('waiting');
    }
    for (const stage of ['chunking', 'embedding', 'ready'] as const) {
      for (const id of [
        'overview',
        'setup',
        'interview',
        'files',
        'dependencies',
        'architecture',
        'search',
        'graph',
        'flow',
        'modules',
        'impact',
      ]) {
        expect(tabAvailability(tab(id), stage)).toEqual({ state: 'available' });
      }
    }
  });

  it('a tab marked coming soon is never available and says so', () => {
    for (const stage of ANALYSIS_STAGES) {
      expect(tabAvailability({ ...tab('graph'), comingSoon: true }, stage)).toEqual({
        state: 'coming_soon',
        reason: 'Coming soon',
      });
    }
  });

  it('Ask waits for embeddings (rule lives in the config)', () => {
    const ask = tab('ask');
    expect(tabAvailability(ask, 'chunking').state).toBe('waiting');
    expect(tabAvailability(ask, 'embedding').state).toBe('waiting');
    expect(tabAvailability(ask, 'ready').state).toBe('available');
  });

  it('a failed analysis disables every tab', () => {
    expect(tabAvailability(tab('files'), 'failed').state).toBe('failed');
    expect(findTab('nope')).toBeUndefined();
  });
});
