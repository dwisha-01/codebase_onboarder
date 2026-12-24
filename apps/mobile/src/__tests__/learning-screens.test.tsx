import { fireEvent, screen } from '@testing-library/react-native';
import ImpactScreen from '@/app/analysis/[id]/(tabs)/impact';
import InterviewScreen from '@/app/analysis/[id]/(tabs)/interview';
import PullRequestScreen from '@/app/analysis/[id]/(tabs)/pull-request';
import SetupScreen from '@/app/analysis/[id]/(tabs)/setup';
import { byDistance, viaText } from '@/lib/impact';
import { ANALYSIS_ID as ID, renderScreen } from '@/test-utils/render';
import { fakeServer } from '@/test-utils/server';

let mockParams: Record<string, string> = {};
const mockSetParams = jest.fn((p: Record<string, string>) => Object.assign(mockParams, p));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '0de30000-0000-4000-8000-000000000000', ...mockParams }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: mockSetParams }),
}));

const base = `/api/repositories/${ID}`;
const NOTE = 'Detected static relationships, not runtime behavior.';
const file = (path: string) => ({
  path,
  language: 'TypeScript',
  kind: 'source',
  role: 'app',
  sizeBytes: 10,
  lineCount: 1,
  textRetained: true,
  textOmittedReason: null,
  parser: 'typescript',
  parseStatus: 'parsed',
});

beforeEach(() => {
  mockParams = {};
  mockSetParams.mockClear();
});

describe('Impact screen', () => {
  it('lists the files that import the chosen file, by distance, with the not-proof note', async () => {
    mockParams = { path: 'src/db.ts', depth: '3' };
    fakeServer({
      [`GET ${base}/files`]: () => ({
        files: [file('src/db.ts'), file('src/api.ts')],
        omitted: [],
      }),
      [`GET ${base}/impact`]: () => ({
        note: NOTE,
        target: 'src/db.ts',
        maxDepth: 3,
        affected: [
          { path: 'src/api.ts', distance: 1, chain: ['src/api.ts', 'src/db.ts'] },
          { path: 'src/main.ts', distance: 2, chain: ['src/main.ts', 'src/api.ts', 'src/db.ts'] },
        ],
        moreBeyondMaxDepth: false,
      }),
    });
    await renderScreen(<ImpactScreen />);
    expect(await screen.findByText('Distance 1: imports it directly')).toBeTruthy();
    expect(screen.getByText('via api.ts')).toBeTruthy();
    expect(screen.getByText(/does not prove that a change will break/)).toBeTruthy();
  });

  it('groups by distance and names the files in between', () => {
    expect(
      byDistance([{ distance: 2 }, { distance: 1 }, { distance: 2 }]).map((g) => [
        g.distance,
        g.items.length,
      ]),
    ).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect(viaText(['a.ts', 'lib/b.ts', 'c.ts'])).toBe('via b.ts');
    expect(viaText(['a.ts', 'c.ts'])).toBeNull();
  });
});

describe('Pull request screen', () => {
  it('checks the link with the shared rules before calling the server', async () => {
    const { calls } = fakeServer({ [`GET ${base}/overview`]: () => ({}) });
    await renderScreen(<PullRequestScreen />);
    await fireEvent.changeText(screen.getByLabelText('Pull request link'), 'https://example.com/x');
    await fireEvent.press(screen.getByRole('button', { name: 'Check pull request' }));
    expect(await screen.findByText(/Paste a GitHub pull request link/)).toBeTruthy();
    expect(calls.some((c) => c.url.pathname.endsWith('/pull-request'))).toBe(false);
  });
});

describe('Setup screen', () => {
  it('shows steps with evidence tags, copyable commands and the likely-to-break list', async () => {
    fakeServer({
      [`GET ${base}/setup`]: () => ({
        note: 'Generated from static analysis of the repository files. No command was run. Steps marked "inferred" are guesses; steps "backed by evidence" point to the file and line they come from.',
        repository: { owner: 'acme', name: 'notes', url: 'https://github.com/acme/notes' },
        stacks: [],
        runtimes: [],
        steps: [
          {
            id: 'install',
            section: 'install',
            title: 'Install dependencies',
            detail: null,
            cwd: '',
            commands: [{ text: 'npm install', os: ['windows', 'macos', 'linux'] }],
            basis: 'evidence',
            inferredReason: null,
            evidence: [{ path: 'package-lock.json', line: null, label: 'lockfile' }],
          },
          {
            id: 'db',
            section: 'services',
            title: 'Start PostgreSQL',
            detail: null,
            cwd: '',
            commands: [{ text: 'docker run postgres', os: ['windows', 'macos', 'linux'] }],
            basis: 'inferred',
            inferredReason: 'pg is a dependency',
            evidence: [],
          },
        ],
        envVars: [],
        ports: [],
        services: [],
        likelyToBreak: [
          {
            id: 'r',
            kind: 'missing_env_example',
            severity: 'warning',
            title: 'No .env example',
            detail: 'Variables are not documented.',
            suggestion: null,
            evidence: [],
          },
        ],
        generated: null,
        envScanTruncated: false,
      }),
    });
    await renderScreen(<SetupScreen />);
    expect((await screen.findAllByText('Install dependencies')).length).toBeGreaterThan(0);
    expect(screen.getByText('Backed by evidence')).toBeTruthy();
    expect(screen.getByText('Inferred')).toBeTruthy();
    expect(screen.getByLabelText('Copy npm install')).toBeTruthy();
    expect(screen.getByText('No .env example')).toBeTruthy();
  });
});

describe('Interview screen', () => {
  it('groups questions as on the web, and expands one to its outline and evidence', async () => {
    fakeServer({
      [`GET ${base}/interview`]: () => ({
        note: "Questions are generated from static evidence in the repository (files, imports, endpoints, tests), not from the author's intent. Check each one against the linked evidence before relying on it.",
        repository: { owner: 'acme', name: 'notes', url: 'https://github.com/acme/notes' },
        talkingPoints: {
          whatItDoes: {
            text: 'A notes API.',
            source: 'readme',
            evidence: [{ path: 'README.md', line: 1, label: 'title' }],
          },
          stack: [],
          strengths: [],
          weaknesses: [],
        },
        questions: [
          {
            id: 'q1',
            group: 'testing',
            kind: 'no_tests',
            question: 'Why does `src/db.ts` have no tests?',
            why: 'Many files import it.',
            outline: ['What could break'],
            evidence: [{ path: 'src/db.ts', line: null, label: 'imported by 4 files' }],
          },
        ],
      }),
    });
    await renderScreen(<InterviewScreen />);
    expect(await screen.findByText('Testing (1)')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /Why does/ }));
    expect(screen.getByText('• What could break')).toBeTruthy();
    expect(screen.getByLabelText('Copy question')).toBeTruthy();
  });
});
