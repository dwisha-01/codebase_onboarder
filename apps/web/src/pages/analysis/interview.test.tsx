import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  INTERVIEW_NOTE,
  type InterviewPolishResponse,
  type InterviewResponse,
} from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { ANALYSIS_ID } from '@/test/fixtures';
import { InterviewTab } from './interview';

const REVIEW: InterviewResponse = {
  note: INTERVIEW_NOTE,
  repository: { owner: 'acme', name: 'shop', url: 'https://github.com/acme/shop' },
  talkingPoints: {
    whatItDoes: {
      text: 'A small user API with login.',
      source: 'manifest',
      evidence: [{ path: 'package.json', line: 3, label: 'description' }],
    },
    stack: [
      {
        name: 'Express',
        category: 'backend',
        evidence: [{ path: 'package.json', line: null, label: 'dependency' }],
      },
    ],
    strengths: [],
    weaknesses: [
      {
        title: 'Import cycles',
        detail: '1 cycle, for example src/a.ts ↔ src/b.ts.',
        evidence: [{ path: 'src/a.ts', line: 1, label: 'imports b.ts' }],
      },
    ],
  },
  questions: [
    {
      id: 'design:cycle:cycle-1',
      group: 'design',
      kind: 'cycle',
      question:
        '`src/a.ts` and `src/b.ts` import each other. Why, and how would you break the cycle?',
      why: 'Import cycles cause load-order bugs.',
      outline: ['The cycle: `src/a.ts` → `src/b.ts` → `src/a.ts`.'],
      evidence: [{ path: 'src/a.ts', line: 1, label: 'imports b.ts' }],
    },
    {
      id: 'testing:no_tests:tests',
      group: 'testing',
      kind: 'no_tests',
      question: 'There are no automated tests. How would you start testing `src/util.ts`?',
      why: 'Interviewers almost always ask about testing.',
      outline: ['Unit tests for what it exports: `fmt`.'],
      evidence: [{ path: 'src/util.ts', line: 1, label: 'imported by 3 files' }],
    },
  ],
};

function renderTab(routes: Record<string, unknown> | ((url: URL, init?: RequestInit) => Response)) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    if (typeof routes === 'function') return routes(url, init);
    const suffix = url.pathname.replace(/^\/api\/repositories\/[^/]+/, '');
    return suffix in routes
      ? Response.json(routes[suffix])
      : Response.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Router hook={memoryLocation({ path: `/analysis/${ANALYSIS_ID}/interview` }).hook}>
        <InterviewTab id={ANALYSIS_ID} />
      </Router>
    </QueryClientProvider>,
  );
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());

const polishResponse = (
  id: string,
  partial: Partial<InterviewPolishResponse>,
): InterviewPolishResponse => ({
  questionId: id,
  text: REVIEW.questions.find((q) => q.id === id)!.question,
  polished: false,
  fallbackReason: null,
  issues: [],
  model: 'fake',
  ...partial,
});

describe('InterviewTab', () => {
  it('shows the static-evidence label, talking points and grouped questions with evidence', async () => {
    renderTab({ '/interview': REVIEW });
    expect(await screen.findByText(INTERVIEW_NOTE)).toBeInTheDocument();
    const tp = screen.getByLabelText('Talking points');
    expect(within(tp).getByText('A small user API with login.')).toBeInTheDocument();
    expect(within(tp).getByText('Express')).toBeInTheDocument();
    expect(within(tp).getByText('None found in the evidence.')).toBeInTheDocument(); // strengths
    expect(within(tp).getByRole('link', { name: /src\/a\.ts:1/ })).toBeInTheDocument();

    const design = screen.getByRole('region', { name: 'Design decisions' });
    const summary = within(design).getByText(/import each other/, { selector: 'summary' });
    fireEvent.click(summary);
    expect(within(design).getByText('Import cycles cause load-order bugs.')).toBeInTheDocument();
    expect(within(design).getByRole('link', { name: /src\/a\.ts:1/ })).toHaveAttribute(
      'href',
      `/analysis/${ANALYSIS_ID}/files?path=src/a.ts&line=1`,
    );
    expect(screen.getByRole('region', { name: 'Testing' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Security' })).toBeNull();
  });

  it('copies a question with its outline', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderTab({ '/interview': REVIEW });
    const testing = await screen.findByRole('region', { name: 'Testing' });
    fireEvent.click(within(testing).getByText(/no automated tests/, { selector: 'summary' }));
    fireEvent.click(within(testing).getByRole('button', { name: /^Copy question:/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]![0]).toBe(
      'There are no automated tests. How would you start testing src/util.ts?\n\nWhy: Interviewers almost always ask about testing.\nOutline:\n- Unit tests for what it exports: fmt.',
    );
  });

  it('keeps the evidence-based questions when the model is unavailable', async () => {
    const fetchMock = renderTab((url) =>
      url.pathname.endsWith('/interview/polish')
        ? Response.json(
            polishResponse(REVIEW.questions[0]!.id, {
              fallbackReason: 'model_unavailable',
              model: null,
            }),
          )
        : Response.json(REVIEW),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Polish wording/ }));
    expect(await screen.findByText(/The local model is not available/)).toBeInTheDocument();
    // It stops after the first answer instead of asking for every question.
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/polish'))).toHaveLength(1);
    expect(screen.getByText(/import each other/, { selector: 'summary' })).toBeInTheDocument();
    expect(screen.queryByText('Polished wording')).toBeNull();
  });

  it('shows polished wording only where it passed, and downloads Markdown with it', async () => {
    renderTab((url, init) => {
      if (!url.pathname.endsWith('/interview/polish')) return Response.json(REVIEW);
      const { questionId } = JSON.parse(String(init?.body)) as { questionId: string };
      return Response.json(
        questionId === REVIEW.questions[0]!.id
          ? polishResponse(questionId, {
              polished: true,
              text: 'Why do `src/a.ts` and `src/b.ts` import each other, and how would you untangle them?',
            })
          : polishResponse(questionId, {
              fallbackReason: 'validation_failed',
              issues: ['It added `src/x.ts`.'],
            }),
      );
    });
    fireEvent.click(await screen.findByRole('button', { name: /Polish wording/ }));
    expect(
      await screen.findByText(
        '1 of 2 questions polished; the rest keep their evidence-based wording.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Polished wording')).toBeInTheDocument();
    expect(screen.getByText(/untangle them/, { selector: 'summary' })).toBeInTheDocument();
    expect(screen.getByText(/no automated tests/, { selector: 'summary' })).toBeInTheDocument();

    const createObjectURL = vi.fn((_blob: Blob) => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    fireEvent.click(screen.getByRole('button', { name: /Download as Markdown/ }));
    const md = await createObjectURL.mock.calls[0]![0].text();
    expect(md).toContain('# Interview review: acme/shop');
    expect(md).toContain('untangle them');
    expect(md).toContain(
      'There are no automated tests. How would you start testing `src/util.ts`?',
    );
  });

  it('shows an empty state without questions and an error state on failure', async () => {
    renderTab({ '/interview': { ...REVIEW, questions: [] } });
    expect(await screen.findByText('No questions could be built')).toBeInTheDocument();
  });

  it('shows an error state with retry', async () => {
    renderTab({});
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
