import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PULL_REQUEST_NOTE, type PullRequestResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { ANALYSIS_ID } from '@/test/fixtures';
import { PullRequestTab } from './pull-request';

const REPORT: PullRequestResponse = {
  note: PULL_REQUEST_NOTE,
  pr: {
    number: 12,
    title: 'Store notes in a database',
    author: 'octocat',
    state: 'open',
    draft: false,
    url: 'https://github.com/acme/notes/pull/12',
    baseRef: 'main',
    baseSha: 'bbbbbbbbbbbb',
    headRef: 'feature/db',
    additions: 40,
    deletions: 12,
    changedFiles: 2,
  },
  analysisCommit: 'aaaaaaaaaaaa',
  baseMatches: false,
  truncated: false,
  files: [
    {
      path: 'src/db.ts',
      previousPath: null,
      status: 'modified',
      additions: 30,
      deletions: 10,
      inAnalysis: true,
      role: 'app',
      language: 'TypeScript',
      isEntry: false,
      usedBy: 2,
      affected: 5,
      endpoints: [],
      tests: ['test/service.test.ts'],
    },
    {
      path: 'src/legacy.ts',
      previousPath: null,
      status: 'removed',
      additions: 0,
      deletions: 2,
      inAnalysis: true,
      role: 'app',
      language: 'TypeScript',
      isEntry: false,
      usedBy: 1,
      affected: 1,
      endpoints: [],
      tests: [],
    },
  ],
  summary: {
    affectedFiles: ['src/service.ts', 'src/report.ts'],
    affectedCount: 5,
    endpoints: [
      { method: 'POST', route: '/notes', path: 'src/routes.ts', line: 4, changedDirectly: false },
    ],
    entryPointsTouched: ['src/main.ts'],
    tests: ['test/service.test.ts'],
    untested: [],
    brokenImports: [{ path: 'src/report.ts', imports: 'src/legacy.ts' }],
    reviewFirst: ['src/db.ts'],
  },
};

function setup(path: string, respond: () => Response = () => Response.json(REPORT)) {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/pull-request')) {
        bodies.push(JSON.parse(String(init?.body)));
        return respond();
      }
      return Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook} searchHook={location.searchHook}>
        <PullRequestTab id={ANALYSIS_ID} />
      </Router>
    </QueryClientProvider>,
  );
  return { bodies, location };
}

afterEach(() => vi.unstubAllGlobals());

describe('PullRequestTab', () => {
  it('checks a pasted link, keeps it in the address, and shows what the PR touches', async () => {
    const { bodies, location } = setup(`/analysis/${ANALYSIS_ID}/pull-request`);
    fireEvent.change(screen.getByLabelText('Pull request link'), {
      target: { value: 'https://github.com/acme/notes/pull/12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check pull request' }));
    expect(
      await screen.findByRole('heading', { name: /Store notes in a database/ }),
    ).toBeInTheDocument();
    expect(bodies).toEqual([{ url: 'https://github.com/acme/notes/pull/12' }]);
    expect(location.history.at(-1)).toBe(
      `/analysis/${ANALYSIS_ID}/pull-request?pr=${encodeURIComponent('https://github.com/acme/notes/pull/12')}`,
    );

    const broken = screen.getByRole('region', { name: 'May break' });
    expect(broken).toHaveTextContent('src/report.ts');
    expect(broken).toHaveTextContent('src/legacy.ts');
    expect(
      within(screen.getByRole('region', { name: 'Tests to run' })).getByText(
        'test/service.test.ts',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Endpoints affected' })).toHaveTextContent(
      'depends on a change',
    );
    expect(screen.getByRole('note')).toHaveTextContent('analyze the main branch again');
    const table = screen.getByRole('region', { name: 'Changed files table' });
    expect(within(table).getByText('Removed')).toBeInTheDocument();
    expect(within(table).getByText('Modified')).toBeInTheDocument();
  });

  it('runs straight away for a shared ?pr= link and shows GitHub errors in words', async () => {
    const link = encodeURIComponent('https://github.com/acme/notes/pull/999');
    setup(`/analysis/${ANALYSIS_ID}/pull-request?pr=${link}`, () =>
      Response.json(
        {
          error: { code: 'github_not_found', message: 'GitHub could not find it. Check the link.' },
        },
        { status: 404 },
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Pull request link')).toHaveValue(
        'https://github.com/acme/notes/pull/999',
      ),
    );
    expect(await screen.findByText(/GitHub could not find it/)).toBeInTheDocument();
  });
});
