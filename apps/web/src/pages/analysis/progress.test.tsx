import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AnalysisStatus } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgressScreen } from './progress';

const status = (over: Partial<AnalysisStatus>): AnalysisStatus => ({
  analysisId: 'a1',
  stage: 'analyzing',
  progress: 0.4,
  error: null,
  attempts: 1,
  canRetry: false,
  updatedAt: new Date().toISOString(),
  ...over,
});

function renderScreen(value: AnalysisStatus) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ProgressScreen status={value} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('ProgressScreen', () => {
  it('lists all stages, highlights the current one and shows progress', () => {
    renderScreen(status({}));
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.capitalize')?.textContent)).toEqual([
      'queued',
      'cloning',
      'scanning',
      'analyzing',
      'graphing',
      'chunking',
      'embedding',
      'ready',
    ]);
    expect(screen.getByText('analyzing').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
  });

  it('shows the error and retries a failed analysis through the API', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ analysisId: 'a1', stage: 'queued' }), { status: 202 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderScreen(
      status({
        stage: 'failed',
        progress: 0.1,
        canRetry: true,
        error: { code: 'clone_failed', message: 'Repository not found.' },
      }),
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Repository not found.');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry analysis/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toMatch(/\/api\/repositories\/a1\/retry$/);
    expect(init.method).toBe('POST');
  });

  it('hides Retry when the server says it cannot retry', () => {
    renderScreen(
      status({ stage: 'failed', canRetry: false, error: { code: 'x', message: 'Nope' } }),
    );
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
  });
});
