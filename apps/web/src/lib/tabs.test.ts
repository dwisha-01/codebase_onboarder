import { ANALYSIS_STAGES } from '@onboarder/shared';
import { describe, expect, it } from 'vitest';
import { ANALYSIS_TABS, findTab, tabAvailability } from './tabs';

const tab = (id: string) => findTab(id)!;

describe('tab availability rules', () => {
  it('lists the tabs in order with coming-soon tabs marked', () => {
    expect(ANALYSIS_TABS.map((t) => t.id)).toEqual([
      'overview',
      'files',
      'dependencies',
      'architecture',
      'graph',
      'flow',
      'modules',
      'search',
      'impact',
      'ask',
    ]);
    expect(ANALYSIS_TABS.filter((t) => t.comingSoon).map((t) => t.id)).toEqual([
      'graph',
      'flow',
      'modules',
      'impact',
      'ask',
    ]);
  });

  it('scan/graph tabs wait until graph data is stored, then stay available', () => {
    for (const stage of ['queued', 'cloning', 'scanning', 'analyzing', 'graphing'] as const) {
      expect(tabAvailability(tab('overview'), stage).state).toBe('waiting');
    }
    for (const stage of ['chunking', 'embedding', 'ready'] as const) {
      for (const id of ['overview', 'files', 'dependencies', 'architecture', 'search']) {
        expect(tabAvailability(tab(id), stage)).toEqual({ state: 'available' });
      }
    }
  });

  it('coming-soon tabs are never available and say so', () => {
    for (const stage of ANALYSIS_STAGES) {
      expect(tabAvailability(tab('graph'), stage)).toEqual({
        state: 'coming_soon',
        reason: 'Coming soon',
      });
    }
  });

  it('Ask waits for embeddings (rule lives in the config)', () => {
    const ask = { ...tab('ask'), comingSoon: false };
    expect(tabAvailability(ask, 'chunking').state).toBe('waiting');
    expect(tabAvailability(ask, 'embedding').state).toBe('waiting');
    expect(tabAvailability(ask, 'ready').state).toBe('available');
  });

  it('a failed analysis disables every tab', () => {
    expect(tabAvailability(tab('files'), 'failed').state).toBe('failed');
    expect(findTab('nope')).toBeUndefined();
  });
});
