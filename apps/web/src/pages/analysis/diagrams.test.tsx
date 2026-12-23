import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import {
  ANALYSIS_ID,
  apiFetch,
  ARCHITECTURE,
  FILES,
  FLOW,
  GRAPH,
  DEPENDENCIES,
  IMPACT,
  LAYERED_ARCHITECTURE,
  MODULES,
} from '@/test/fixtures';
import { FlowTab } from './flow';
import { GraphTab } from './graph';
import { ImpactTab } from './impact';
import { ArchitectureTab } from './architecture';
import { DependenciesTab } from './dependencies';
import { FolderMap } from './folder-map';
import { ReportButton } from './report-button';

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

const routes = {
  '/graph': GRAPH,
  '/files': FILES,
  '/flow': FLOW,
  '/modules': MODULES,
  '/impact': IMPACT,
  '/architecture': ARCHITECTURE,
  '/dependencies': DEPENDENCIES,
  '/symbols': {
    path: 'src/top.ts',
    language: 'TypeScript',
    parser: 'typescript',
    symbolImpact: true,
    symbols: [
      { name: 'top', kind: 'function', startLine: 3, endLine: 5, exported: true, parent: null },
    ],
  },
};

function stub(extra: Record<string, unknown> = {}) {
  const fetchMock = vi.fn(apiFetch({ ...routes, ...extra }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const calls = (mock: ReturnType<typeof stub>, path: string) =>
  mock.mock.calls
    .map(([u]) => new URL(String(u), 'http://localhost'))
    .filter((u) => u.pathname.endsWith(path));

afterEach(() => vi.unstubAllGlobals());

describe('GraphTab', () => {
  it('loads app files by default, marks entry points and cycles, and shows file details', async () => {
    const fetchMock = stub();
    wrap(<GraphTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/graph`);
    const canvas = await screen.findByRole('group', {
      name: 'Dependency graph: files and the files they import',
    });
    expect(within(canvas).getByText('main.ts')).toBeInTheDocument();
    expect(within(canvas).queryByText('lonely.ts')).not.toBeInTheDocument(); // no imports: hidden by default
    expect(screen.getByText(/1 file with no imports hidden/)).toBeInTheDocument();
    expect(calls(fetchMock, '/graph')[0]!.searchParams.get('role')).toBe('app');
    expect(
      screen.getByText('Detected static relationships, not runtime behavior.'),
    ).toBeInTheDocument();

    fireEvent.click(within(canvas).getByText('top.ts'));
    const details = await screen.findByRole('complementary', { name: 'Details for src/top.ts' });
    expect(within(details).getByText('Used by (files that import it)')).toBeInTheDocument();
    // The legend explains only what this graph shows, in plain words.
    const legend = screen.getByRole('list', { name: 'Legend' });
    expect(within(legend).getByText('The file you picked')).toBeInTheDocument();
    expect(within(legend).getByText('Where the app starts')).toBeInTheDocument();
    expect(within(legend).getByText(/Imports only types/)).toBeInTheDocument(); // fixture has one
    expect(await within(details).findByText('top')).toBeInTheDocument();
    expect(within(details).getByRole('link', { name: /Show impact/ })).toHaveAttribute(
      'href',
      `/analysis/${ANALYSIS_ID}/impact?path=src%2Ftop.ts`,
    );
  });

  it('selects a file with the keyboard (Enter on a focused node)', async () => {
    stub();
    wrap(<GraphTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/graph`);
    const canvas = await screen.findByRole('group', {
      name: 'Dependency graph: files and the files they import',
    });
    const node = canvas.querySelector<HTMLElement>('.react-flow__node[data-id="src/left.ts"]')!;
    node.focus();
    fireEvent.keyDown(node, { key: 'Enter' });
    expect(
      await screen.findByRole('complementary', { name: 'Details for src/left.ts' }),
    ).toBeInTheDocument();
  });

  it('focuses a file from the search box with a depth, through the URL', async () => {
    const fetchMock = stub();
    const location = wrap(<GraphTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/graph`);
    const input = await screen.findByLabelText('Find and focus a file');
    await waitFor(() => expect(calls(fetchMock, '/files').length).toBeGreaterThan(0));
    fireEvent.change(input, { target: { value: 'left.ts' } });
    fireEvent.click(screen.getByRole('button', { name: 'Focus' }));
    await waitFor(() =>
      expect(location.history.at(-1)).toBe(
        `/analysis/${ANALYSIS_ID}/graph?focus=src%2Fleft.ts&depth=1`,
      ),
    );
    await waitFor(() =>
      expect(
        calls(fetchMock, '/graph').some((u) => u.searchParams.get('focus') === 'src/left.ts'),
      ).toBe(true),
    );
  });

  it('shows the truncation note', async () => {
    stub({ '/graph': { ...GRAPH, truncated: true, matched: { nodes: 2000, edges: 9 } } });
    wrap(<GraphTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/graph`);
    expect(await screen.findByText(/Showing 11 of 2,000 matching files/)).toBeInTheDocument();
  });

  it('groups more than 400 files by folder and drills into a folder on click', async () => {
    const nodes = Array.from({ length: 450 }, (_, i) => ({
      ...GRAPH.nodes[1]!,
      id: `pkg${i % 5}/f${i}.ts`,
      path: `pkg${i % 5}/f${i}.ts`,
      isEntry: false,
      cycleId: null,
    }));
    const edges = nodes.slice(1).map((n, i) => ({
      source: nodes[i]!.id,
      target: n.id,
      importCount: 1,
      line: 1,
      typeOnly: false,
    }));
    const fetchMock = stub({
      '/graph': {
        ...GRAPH,
        nodes,
        edges,
        matched: { nodes: 450, edges: 449 },
        totals: { nodes: 450, edges: 449 },
      },
    });
    wrap(<GraphTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/graph`);
    const canvas = await screen.findByRole('group', { name: 'Dependency graph grouped by folder' });
    expect(screen.getByText(/450 files are too many to draw smoothly/)).toBeInTheDocument();
    fireEvent.click(within(canvas).getByText('pkg3'));
    await waitFor(() =>
      expect(
        calls(fetchMock, '/graph').some((u) => u.searchParams.get('directory') === 'pkg3'),
      ).toBe(true),
    );
  });
});

describe('FlowTab', () => {
  it('starts from the first detected entry point and labels the flow as static', async () => {
    const fetchMock = stub();
    wrap(<FlowTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/flow`);
    expect(
      screen.getByText(/does not establish runtime order or prove a function calls another/),
    ).toBeInTheDocument();
    const canvas = await screen.findByRole('group', {
      name: 'Static import flow from src/main.ts',
    });
    expect(within(canvas).getByText('bottom.ts')).toBeInTheDocument();
    expect(calls(fetchMock, '/flow')[0]!.searchParams.get('entry')).toBe('src/main.ts');
    expect(screen.getByText(/Some imports were not followed/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Depth'), { target: { value: '5' } });
    await waitFor(() =>
      expect(calls(fetchMock, '/flow').some((u) => u.searchParams.get('depth') === '5')).toBe(true),
    );
  });

  it('explains when no entry point was detected', async () => {
    stub({ '/architecture': { ...ARCHITECTURE, entryPoints: [] } });
    wrap(<FlowTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/flow`);
    expect(await screen.findByText('No entry points were detected')).toBeInTheDocument();
  });
});

describe('FolderMap', () => {
  it('expands a folder and lists the imports behind an edge', async () => {
    stub();
    wrap(<FolderMap id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/architecture?view=folders`);
    const canvas = await screen.findByRole('group', {
      name: 'Folder map: folders and the imports between them',
    });
    expect(within(canvas).queryByText('f00.ts')).not.toBeInTheDocument();
    fireEvent.click(within(canvas).getByText('src'));
    expect(await within(canvas).findByText('f00.ts')).toBeInTheDocument();
    expect(within(canvas).getByText('+6 more files')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    await waitFor(() => expect(within(canvas).queryByText('f00.ts')).not.toBeInTheDocument());

    // Edges are also listed as buttons (keyboard and screen-reader access; jsdom cannot draw edges).
    // (jsdom treats <details> content as hidden, hence hidden: true)
    fireEvent.click(
      screen.getByRole('button', { name: 'List imports from test to src', hidden: true }),
    );
    const panel = await screen.findByRole('complementary', { name: 'Imports from test to src' });
    expect(within(panel).getByRole('link', { name: 'test/a.test.ts:1' })).toBeInTheDocument();
    expect(within(panel).getByText('type only')).toBeInTheDocument();
  });
});

describe('ImpactTab', () => {
  it('shows affected files by distance with their import chains', async () => {
    const fetchMock = stub();
    wrap(
      <ImpactTab id={ANALYSIS_ID} />,
      `/analysis/${ANALYSIS_ID}/impact?path=src%2Fbottom.ts&depth=3`,
    );
    expect(
      await screen.findByRole('group', { name: 'Files that import src/bottom.ts, by distance' }),
    ).toBeInTheDocument();
    expect(calls(fetchMock, '/impact')[0]!.searchParams.get('maxDepth')).toBe('3');
    const list = screen.getByRole('region', { name: 'Affected files by distance' });
    expect(within(list).getByText('Distance 1 (2 files)')).toBeInTheDocument();
    expect(within(list).getByText('Distance 3 (1 file)')).toBeInTheDocument();
    expect(screen.getByText(/does not prove that a change will break/)).toBeInTheDocument();
    expect(screen.getByText(/more are further away/)).toBeInTheDocument();
  });

  it('asks for a file first', () => {
    stub();
    wrap(<ImpactTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/impact`);
    expect(screen.getByText('Pick a file to see which files import it')).toBeInTheDocument();
  });
});

describe('ReportButton', () => {
  it('downloads the server-generated Markdown report', async () => {
    stub({
      '/report': {
        filename: 'acme-app-report.md',
        markdown: '# Report',
        generatedAt: '2026-01-01T00:00:00Z',
      },
    });
    const createObjectURL = vi.fn(() => 'blob:report');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    wrap(<ReportButton id={ANALYSIS_ID} />, '/');
    fireEvent.click(screen.getByRole('button', { name: /Download report/ }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const anchor = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(anchor.download).toBe('acme-app-report.md');
    click.mockRestore();
  });
});

describe('ArchitectureTab', () => {
  it("shows layers as a graph and lists a layer's files when clicked", async () => {
    stub({ '/architecture': LAYERED_ARCHITECTURE });
    wrap(<ArchitectureTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/architecture`);
    const canvas = await screen.findByRole('group', {
      name: 'Layers: kinds of files and the imports between them',
    });
    expect(screen.getByRole('button', { name: 'Layers' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(canvas).getByText('Services'));
    const panel = await screen.findByRole('complementary', { name: 'Services layer' });
    expect(within(panel).getByRole('link', { name: 'src/services/notes.ts' })).toBeInTheDocument();
    expect(within(panel).getByText(/Imported by/)).toHaveTextContent(
      'Imported by Routes (3 times)',
    );
  });

  it('switches to the folder graph, and starts there when no layers were found', async () => {
    stub({ '/architecture': LAYERED_ARCHITECTURE });
    const location = wrap(
      <ArchitectureTab id={ANALYSIS_ID} />,
      `/analysis/${ANALYSIS_ID}/architecture`,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Folders' }));
    expect(
      await screen.findByRole('group', {
        name: 'Folder map: folders and the imports between them',
      }),
    ).toBeInTheDocument();
    expect(location.history.at(-1)).toBe(`/analysis/${ANALYSIS_ID}/architecture?view=folders`);
  });

  it('opens on folders when the repository has no recognizable layers', async () => {
    stub();
    wrap(<ArchitectureTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/architecture`);
    expect(
      await screen.findByRole('group', {
        name: 'Folder map: folders and the imports between them',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Folders' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('DependenciesTab', () => {
  const canvas = () =>
    screen.findByRole('group', {
      name: 'Packages: parts of the code and the packages they import',
    });

  it('draws code groups and the packages they import, built-in modules hidden at first', async () => {
    stub();
    wrap(<DependenciesTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/dependencies`);
    const graph = await canvas();
    expect(within(graph).getByText('src/routes')).toBeInTheDocument();
    expect(within(graph).getByText('express')).toBeInTheDocument();
    expect(within(graph).queryByText('fs')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Built-in (1)' }));
    expect(await within(graph).findByText('fs')).toBeInTheDocument();
  });

  it('shows where a package is declared and who uses it', async () => {
    stub();
    wrap(<DependenciesTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/dependencies`);
    fireEvent.click(within(await canvas()).getByText('express'));
    const panel = await screen.findByRole('complementary', { name: 'Package express' });
    expect(within(panel).getByRole('link', { name: 'package.json' })).toBeInTheDocument();
    expect(within(panel).getByText(/\^4\.18\.0/)).toBeInTheDocument();
    expect(within(panel).getByText('src/routes')).toBeInTheDocument();
  });

  it('finds a package by name', async () => {
    stub();
    wrap(<DependenciesTab id={ANALYSIS_ID} />, `/analysis/${ANALYSIS_ID}/dependencies`);
    const graph = await canvas();
    fireEvent.change(screen.getByLabelText('Find a package'), { target: { value: 'lod' } });
    await waitFor(() => expect(within(graph).queryByText('express')).not.toBeInTheDocument());
    expect(within(graph).getByText('lodash')).toBeInTheDocument();
  });
});
