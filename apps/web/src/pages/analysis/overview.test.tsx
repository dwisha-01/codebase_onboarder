import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { STATIC_RELATIONSHIPS_NOTE, type OverviewResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { ANALYSIS_ID, apiFetch } from '@/test/fixtures';
import { LanguageBar, OverviewTab } from './overview';

const OVERVIEW: OverviewResponse = {
  note: STATIC_RELATIONSHIPS_NOTE,
  analysis: {
    analysisId: ANALYSIS_ID,
    repoUrl: 'https://github.com/acme/shop',
    owner: 'acme',
    name: 'shop',
    requestedRef: null,
    resolvedRef: 'main',
    commitSha: 'abcdef1234567',
    stage: 'ready',
    createdAt: '2026-01-01T00:00:00.000Z',
  } as OverviewResponse['analysis'],
  scope: 'app',
  summary: 'acme/shop is mainly TypeScript.',
  counts: {
    files: 12,
    sourceFiles: 10,
    omittedFiles: 0,
    lines: 900,
    symbols: 40,
    exportedSymbols: 20,
    endpoints: 7,
    imports: 30,
    internalImports: 18,
    thirdPartyImports: 9,
    standardLibraryImports: 3,
    unknownImports: 0,
    internalEdges: 15,
    cycles: 1,
    entryPoints: 1,
  },
  filesByKind: [{ kind: 'source', count: 10 }],
  filesByRole: [{ role: 'app', count: 12 }],
  languages: [
    { language: 'TypeScript', files: 8, lines: 800 },
    { language: 'JavaScript', files: 2, lines: 100 },
  ],
  technologies: [
    {
      name: 'Express',
      category: 'framework',
      evidence: [{ path: 'package.json', reason: 'dependency "express"' }],
    },
  ] as OverviewResponse['technologies'],
  entryPoints: [{ path: 'src/main.ts', reasons: ['package.json "main"'] }],
  startHere: {
    mostConnected: [
      { path: 'src/db.ts', fanIn: 6, fanOut: 1 },
      { path: 'src/util.ts', fanIn: 1, fanOut: 0 },
    ],
    endpoints: [{ method: 'GET', route: '/notes', path: 'src/routes.ts', line: 12 }],
  },
  runSignals: [],
  scan: { truncatedBy: null, omittedByReason: {} },
};

function renderTab(overview: OverviewResponse = OVERVIEW) {
  vi.stubGlobal('fetch', vi.fn(apiFetch({ '/overview': overview })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Router hook={memoryLocation({ path: `/analysis/${ANALYSIS_ID}/overview` }).hook}>
        <OverviewTab id={ANALYSIS_ID} />
      </Router>
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

describe('OverviewTab', () => {
  it('shows stat cards and a start-here panel with entry points, hubs and endpoints', async () => {
    renderTab();
    expect(await screen.findByText('acme/shop is mainly TypeScript.')).toBeInTheDocument();
    expect(screen.getByText('HTTP endpoints').closest('div')).toHaveTextContent('7');

    const entries = screen.getByRole('region', { name: 'Entry points' });
    expect(within(entries).getByRole('link', { name: 'src/main.ts' })).toHaveAttribute(
      'href',
      expect.stringContaining('main.ts'),
    );
    const hubs = screen.getByRole('region', { name: 'Most connected files' });
    expect(within(hubs).getByText(/Imported by 6 files/)).toBeInTheDocument();
    expect(within(hubs).getByText(/Imported by 1 file ·/)).toBeInTheDocument();
    const endpoints = screen.getByRole('region', { name: 'Top endpoints' });
    expect(within(endpoints).getByText('GET')).toBeInTheDocument();
    expect(within(endpoints).getByText('/notes')).toBeInTheDocument();
    expect(within(endpoints).getByText('and 6 more')).toBeInTheDocument();
  });

  it('says so when there is nothing to start from', async () => {
    renderTab({
      ...OVERVIEW,
      entryPoints: [],
      counts: { ...OVERVIEW.counts, endpoints: 0 },
      startHere: { mostConnected: [], endpoints: [] },
    });
    expect(await screen.findByText('None detected in this view.')).toBeInTheDocument();
    expect(screen.getByText('No internal imports in this view.')).toBeInTheDocument();
    expect(screen.getByText('No HTTP endpoints detected.')).toBeInTheDocument();
  });

  it('lists technology evidence behind a disclosure', async () => {
    renderTab();
    const summary = await screen.findByText('Express');
    const details = summary.closest('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(within(details).getByText(/dependency "express"/)).toBeInTheDocument();
  });
});

describe('LanguageBar', () => {
  it('labels every share in text, not only by color', () => {
    render(<LanguageBar languages={OVERVIEW.languages} />);
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Source lines by language: TypeScript 88.9%, JavaScript 11.1%',
    );
    expect(screen.getByText('TypeScript')).toBeInTheDocument();
    expect(screen.getByText('88.9% · 8 files')).toBeInTheDocument();
  });

  it('folds languages past the seventh into Other', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      language: `L${i}`,
      files: 1,
      lines: 100 - i,
    }));
    render(<LanguageBar languages={many} />);
    expect(screen.getByText('Other (2)')).toBeInTheDocument();
    expect(screen.queryByText('L8')).not.toBeInTheDocument();
  });
});
