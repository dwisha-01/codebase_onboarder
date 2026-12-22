import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { STATIC_REFERENCES_NOTE, type SymbolImpactResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { buildSymbolImpactDiagram } from '@/lib/diagram-views';
import { ANALYSIS_ID, apiFetch, FILES, SYMBOL_IMPACT } from '@/test/fixtures';
import { FilesTab } from './files';
import { ImpactTab } from './impact';

function wrap(ui: React.ReactNode, path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook}>{ui}</Router>
    </QueryClientProvider>,
  );
  return location;
}

const SYMBOLS = {
  path: 'src/bottom.ts',
  language: 'TypeScript',
  parser: 'typescript',
  symbolImpact: true,
  symbols: [
    { name: 'bottom', kind: 'function', startLine: 2, endLine: 4, exported: true, parent: null },
    { name: 'helper', kind: 'function', startLine: 6, endLine: 7, exported: false, parent: null },
  ],
};
const CONTENT = {
  path: 'src/bottom.ts',
  language: 'TypeScript',
  source: 'full',
  text: 'import x from "y";\nexport function bottom() {\n  return 1;\n}\n\nfunction helper() {}\n',
  truncated: false,
  maxBytes: 1_000_000,
  textOmittedReason: null,
};

function stub(extra: Record<string, unknown> = {}, omit: string[] = []) {
  const routes: Record<string, unknown> = {
    '/files': FILES,
    '/files/content': CONTENT,
    '/symbols': SYMBOLS,
    '/symbol-impact': SYMBOL_IMPACT,
    ...extra,
  };
  for (const key of omit) delete routes[key];
  const mock = vi.fn(apiFetch(routes));
  vi.stubGlobal('fetch', mock);
  return mock;
}
afterEach(() => vi.unstubAllGlobals());

const filesPath = (query: string) => `/analysis/${ANALYSIS_ID}/files?${query}`;

describe('Files tab: symbol impact', () => {
  it('lists only exported symbols and opens the impact panel when one is selected', async () => {
    const mock = stub();
    const location = wrap(<FilesTab id={ANALYSIS_ID} />, filesPath('path=src/bottom.ts'));
    const button = await screen.findByRole('button', { name: 'bottom' });
    expect(screen.queryByRole('button', { name: 'helper' })).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(location.history.at(-1)).toContain('symbol=bottom'));
    expect(location.history.at(-1)).toContain('line=2-4');

    const panel = await screen.findByLabelText('Impact of changing bottom');
    expect(within(panel).getByText(STATIC_REFERENCES_NOTE)).toBeInTheDocument();
    expect(await within(panel).findByText('Medium risk')).toBeInTheDocument();
    expect(
      within(panel).getByText(/No test references it: consider adding one/),
    ).toBeInTheDocument();
    expect(within(panel).getByText('References (2)')).toBeInTheDocument();
    expect(within(panel).getByText(/as down/)).toBeInTheDocument(); // renamed import
    expect(within(panel).getByText('Direct (2)')).toBeInTheDocument();
    expect(within(panel).getByText('Transitive, distance 2 (1)')).toBeInTheDocument();
    expect(
      within(panel).getByText('Known blind spots of detected static references'),
    ).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Open impact graph/ })).toHaveAttribute(
      'href',
      `/analysis/${ANALYSIS_ID}/impact?path=src/bottom.ts&symbol=bottom&depth=3`,
    );
    const call = mock.mock.calls
      .map(([u]) => new URL(String(u), 'http://localhost'))
      .find((u) => u.pathname.endsWith('/symbol-impact'))!;
    expect(Object.fromEntries(call.searchParams)).toEqual({
      path: 'src/bottom.ts',
      symbol: 'bottom',
      maxDepth: '3',
    });
  });

  it('changes the depth through the URL and closes the panel', async () => {
    const mock = stub();
    const location = wrap(
      <FilesTab id={ANALYSIS_ID} />,
      filesPath('path=src/bottom.ts&symbol=bottom'),
    );
    const panel = await screen.findByLabelText('Impact of changing bottom');
    fireEvent.change(within(panel).getByLabelText('Max. distance'), { target: { value: '5' } });
    await waitFor(() => expect(location.history.at(-1)).toContain('depth=5'));
    await waitFor(() =>
      expect(
        mock.mock.calls.some(
          ([u]) => String(u).includes('/symbol-impact') && String(u).includes('maxDepth=5'),
        ),
      ).toBe(true),
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Close symbol impact' }));
    await waitFor(() => expect(location.history.at(-1)).not.toContain('symbol='));
  });

  it('shows an error with retry when impact cannot be loaded', async () => {
    stub({}, ['/symbol-impact']); // the API answers 404
    wrap(<FilesTab id={ANALYSIS_ID} />, filesPath('path=src/bottom.ts&symbol=bottom'));
    const panel = await screen.findByLabelText('Impact of changing bottom');
    expect(await within(panel).findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('explains that lexical-only languages get file-level impact only', async () => {
    stub({
      '/symbols': {
        ...SYMBOLS,
        path: 'lib/tool.rb',
        language: 'Ruby',
        parser: 'lexical',
        symbolImpact: false,
      },
      '/files': {
        files: [{ ...FILES.files[0]!, path: 'lib/tool.rb', language: 'Ruby', parser: 'lexical' }],
        omitted: [],
      },
    });
    wrap(<FilesTab id={ANALYSIS_ID} />, filesPath('path=lib/tool.rb'));
    expect(
      await screen.findByText(
        /Symbol-level impact is not available for Ruby.*File-level impact is/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Show file-level impact of lib/tool.rb' }),
    ).toHaveAttribute('href', `/analysis/${ANALYSIS_ID}/impact?path=lib/tool.rb`);
    expect(screen.queryByRole('button', { name: 'bottom' })).toBeNull();
  });
});

describe('Impact tab: symbol graph', () => {
  it('draws the symbol with its dependents and offers the exports', async () => {
    stub();
    wrap(
      <ImpactTab id={ANALYSIS_ID} />,
      `/analysis/${ANALYSIS_ID}/impact?path=src/bottom.ts&symbol=bottom&depth=3`,
    );
    expect(
      await screen.findByLabelText('Symbols that use bottom, by distance'),
    ).toBeInTheDocument();
    for (const name of ['JSON', 'SVG', 'PNG'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.getByText(STATIC_REFERENCES_NOTE)).toBeInTheDocument();
    expect(screen.getByText('Re-exported by')).toBeInTheDocument();
  });

  it('shows an empty state when nothing depends on the symbol', async () => {
    stub({
      '/symbol-impact': {
        ...SYMBOL_IMPACT,
        references: [],
        dependents: [],
        edges: [],
        reexportedBy: [],
      } satisfies SymbolImpactResponse,
    });
    wrap(
      <ImpactTab id={ANALYSIS_ID} />,
      `/analysis/${ANALYSIS_ID}/impact?path=src/bottom.ts&symbol=bottom`,
    );
    expect(await screen.findByText('Nothing depends on this symbol')).toBeInTheDocument();
  });
});

describe('buildSymbolImpactDiagram', () => {
  it('puts dependents left of the symbol by distance and re-exports right', () => {
    const d = buildSymbolImpactDiagram(SYMBOL_IMPACT, 'title');
    const x = (id: string) => d.nodes.find((n) => n.id === id)!.x;
    expect(x('src/top.ts#top')).toBeLessThan(x('src/left.ts#left'));
    expect(x('src/left.ts#left')).toBeLessThan(x('src/bottom.ts#bottom'));
    expect(x('src/bottom.ts#bottom')).toBeLessThan(x('reexport:src/index.ts'));
    expect(d.note).toBe(STATIC_REFERENCES_NOTE);
    // bottom -> top points back towards a farther dependent: it closes a cycle.
    expect(d.edges.find((e) => e.id === 'src/bottom.ts#bottom->src/top.ts#top')?.tone).toBe('back');
    expect(d.edges.find((e) => e.id === 'src/left.ts#left->src/bottom.ts#bottom')?.tone).toBe(
      'default',
    );
    expect(
      buildSymbolImpactDiagram(
        {
          ...SYMBOL_IMPACT,
          edges: [{ source: 'src/left.ts#left', target: 'src/right.ts#right', line: 9 }],
        },
        't',
      ).edges[0]?.tone,
    ).toBe('cross');
  });
});
