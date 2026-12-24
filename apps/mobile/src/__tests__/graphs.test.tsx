import { buildLayerDiagram } from '@onboarder/diagrams';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ArchitectureScreen from '@/app/analysis/[id]/(tabs)/architecture';
import DependenciesScreen from '@/app/analysis/[id]/(tabs)/dependencies';
import FlowScreen from '@/app/analysis/[id]/(tabs)/flow';
import GraphScreen from '@/app/analysis/[id]/(tabs)/graph';
import { DiagramCanvas } from '@/components/diagram-canvas';
import { fitLabel, fitZoom, MIN_ZOOM } from '@/lib/diagram-palette';
import { ANALYSIS_ID as ID, renderScreen } from '@/test-utils/render';
import { OVERVIEW } from '@/test-utils/fixtures';
import { fakeServer } from '@/test-utils/server';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '0de30000-0000-4000-8000-000000000000' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));

const base = `/api/repositories/${ID}`;
const NOTE = 'Detected static relationships, not runtime behavior.';

const LAYERS = {
  note: NOTE,
  layers: [
    {
      layer: 'routes',
      fileCount: 2,
      files: ['src/routes/a.ts', 'src/routes/b.ts'],
      evidence: ['in a "routes" folder'],
    },
    {
      layer: 'services',
      fileCount: 1,
      files: ['src/services/notes.ts'],
      evidence: ['in a "services" folder'],
    },
  ],
  groups: [],
  technologies: [
    {
      name: 'Express',
      category: 'web framework',
      evidence: [{ path: 'package.json', reason: 'dependency' }],
    },
  ],
  entryPoints: [{ path: 'src/main.ts', reasons: ['package.json main'] }],
  layerEdges: [{ source: 'routes', target: 'services', count: 3 }],
};

describe('diagram helpers', () => {
  it('fits the diagram width on screen, never above 100% or below the minimum', () => {
    expect(fitZoom(400, 360)).toBeCloseTo(0.9);
    expect(fitZoom(200, 360)).toBe(1);
    expect(fitZoom(100_000, 360)).toBe(MIN_ZOOM);
    expect(fitLabel('a-very-long-file-name-that-does-not-fit.ts', 130)).toMatch(/…$/);
    expect(fitLabel('main.ts', 130)).toBe('main.ts');
  });
});

describe('DiagramCanvas', () => {
  it('draws every box with its label, and reports taps on a box', async () => {
    const diagram = buildLayerDiagram(LAYERS, 'layers');
    const onPress = jest.fn();
    await render(<DiagramCanvas diagram={diagram} ariaLabel="Layers" onNodePress={onPress} />);
    expect(screen.getByLabelText(/Layers: 2 boxes, 1 arrows/)).toBeTruthy();
    expect(screen.getByTestId('node-routes')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('node-services'));
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ id: 'services' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText(/% · scroll to move around/)).toBeTruthy();
  });
});

describe('Architecture screen', () => {
  it('opens on the layer graph and shows a layer’s files when tapped', async () => {
    fakeServer({
      [`GET ${base}/architecture`]: () => LAYERS,
      [`GET ${base}/overview`]: () => OVERVIEW,
    });
    await renderScreen(<ArchitectureScreen />);
    await fireEvent.press(await screen.findByTestId('node-services'));
    expect(await screen.findByText(/Imported by/)).toBeTruthy();
    expect(screen.getByText('src/services/notes.ts')).toBeTruthy();
    expect(screen.getByText('Express')).toBeTruthy();
  });
});

describe('Dependencies screen', () => {
  it('draws code groups and packages, hides built-in modules at first, and keeps the lists', async () => {
    fakeServer({
      [`GET ${base}/overview`]: () => OVERVIEW,
      [`GET ${base}/dependencies`]: () => ({
        note: NOTE,
        totals: {},
        declared: [
          {
            manifest: 'package.json',
            ecosystem: 'npm',
            packageName: 'notes',
            error: null,
            dependencies: [{ name: 'express', version: '^4.18.0', scope: 'runtime' }],
          },
        ],
        external: [
          {
            packageName: 'express',
            classification: 'third_party',
            importCount: 2,
            fileCount: 2,
            sampleFiles: ['src/main.ts'],
          },
          {
            packageName: 'fs',
            classification: 'standard_library',
            importCount: 1,
            fileCount: 1,
            sampleFiles: ['src/main.ts'],
          },
        ],
        internal: { imports: 0, edges: 0, filesWithImports: 0 },
        internalImports: [],
        internalImportsTruncated: false,
        unknown: [],
        unknownTruncated: false,
        usage: [
          {
            group: 'src/routes',
            packageName: 'express',
            classification: 'third_party',
            imports: 2,
            files: 2,
          },
          {
            group: 'src',
            packageName: 'fs',
            classification: 'standard_library',
            imports: 1,
            files: 1,
          },
        ],
      }),
    });
    await renderScreen(<DependenciesScreen />);
    const express = 'node-pkg:third_party:express';
    expect(await screen.findByTestId(express)).toBeTruthy();
    expect(screen.queryByTestId('node-pkg:standard_library:fs')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Built-in (1)' }));
    expect(await screen.findByTestId('node-pkg:standard_library:fs')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(express));
    expect(await screen.findByText('Declared in')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All packages (2)' })).toBeTruthy();
  });
});

describe('Graph screen', () => {
  it('lists what a tapped file depends on and what uses it', async () => {
    const node = (id: string, extra = {}) => ({
      id,
      path: id,
      language: 'TypeScript',
      kind: 'source',
      role: 'app',
      directory: 'src',
      group: 'src',
      layer: null,
      fanIn: 0,
      fanOut: 0,
      cycleId: null,
      isEntry: false,
      entryReasons: [],
      ...extra,
    });
    fakeServer({
      [`GET ${base}/overview`]: () => OVERVIEW,
      [`GET ${base}/files`]: () => ({ files: [], omitted: [] }),
      [`GET ${base}/graph`]: () => ({
        note: NOTE,
        nodes: [node('src/main.ts', { isEntry: true, fanOut: 1 }), node('src/db.ts', { fanIn: 1 })],
        edges: [
          { source: 'src/main.ts', target: 'src/db.ts', line: 1, importCount: 1, typeOnly: false },
        ],
        cycles: [],
        totals: { nodes: 2, edges: 1 },
        matched: { nodes: 2, edges: 1 },
        truncated: false,
        limits: { maxNodes: 60, maxEdges: 400 },
      }),
    });
    await renderScreen(<GraphScreen />);
    await fireEvent.press(await screen.findByTestId('node-src/db.ts'));
    expect(await screen.findByText('Used by (1)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Focus on this file' })).toBeTruthy();
  });
});

describe('Flow screen', () => {
  it('starts from the detected entry point and lists the files step by step', async () => {
    fakeServer({
      [`GET ${base}/overview`]: () => OVERVIEW,
      [`GET ${base}/files`]: () => ({ files: [], omitted: [] }),
      [`GET ${base}/flow`]: (url) => {
        expect(url.searchParams.get('entry')).toBe('src/main.ts');
        return {
          note: NOTE,
          flowNote:
            'Static import relationships. This does not establish runtime order or prove a function calls another.',
          entry: 'src/main.ts',
          depth: 3,
          entryPoints: OVERVIEW.entryPoints,
          nodes: [
            {
              path: 'src/main.ts',
              depth: 0,
              language: 'TypeScript',
              role: 'app',
              fanOut: 1,
              isEntry: true,
              unexplored: 0,
            },
            {
              path: 'src/app.ts',
              depth: 1,
              language: 'TypeScript',
              role: 'app',
              fanOut: 0,
              isEntry: false,
              unexplored: 0,
            },
          ],
          edges: [
            {
              source: 'src/main.ts',
              target: 'src/app.ts',
              line: 1,
              importCount: 1,
              typeOnly: false,
              kind: 'tree',
            },
          ],
          truncated: false,
        };
      },
    });
    await renderScreen(<FlowScreen />);
    expect(await screen.findByText(/2 files reached from src\/main.ts/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'The same as a list, step by step' }));
    expect(screen.getByText('Step 1')).toBeTruthy();
  });
});
