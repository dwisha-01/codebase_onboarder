import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import type { HealthResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SystemStatus } from './system-status';

const degraded: HealthResponse = {
  status: 'degraded',
  version: '0.1.0',
  uptimeSeconds: 3,
  demoMode: false,
  storage: {
    ok: true,
    dataDir: 'C:\\Users\\me\\onboarder\\data',
    sqliteVersion: '3.54.1',
    fts5: true,
    error: null,
  },
  git: { ok: true, version: '2.47.1' },
  models: {
    embedding: {
      role: 'embedding',
      provider: 'transformers',
      modelId: 'jinaai/jina-embeddings-v2-base-code',
      dtype: 'q8',
      present: true,
      missingFiles: [],
      fixCommand: null,
    },
    generation: {
      role: 'generation',
      provider: 'transformers',
      modelId: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct',
      dtype: 'q4',
      present: false,
      missingFiles: ['onnx/model_q4.onnx'],
      fixCommand: 'pnpm models:download',
    },
  },
};

function renderWithQuery() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SystemStatus />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('SystemStatus', () => {
  it('says in plain words what works, and how to turn on the missing extra', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(degraded), { status: 200 })),
    );
    renderWithQuery();

    expect(screen.getByRole('status')).toHaveTextContent(/Checking the server/);
    expect(
      await screen.findByRole('heading', { name: 'You can analyze repositories now' }),
    ).toBeInTheDocument();
    const analyze = screen.getByRole('heading', { name: /Analyze repositories/ });
    expect(analyze).toHaveTextContent('Ready');
    const answers = screen.getByRole('heading', { name: /Written answers in Ask/ });
    expect(answers).toHaveTextContent('Not installed (optional)');
    expect(screen.getByText('pnpm models:download')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy pnpm models:download' })).toBeInTheDocument();
    // Server internals stay available, folded under "Technical details".
    const details = screen.getByText('Technical details').closest('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(within(details).getByText('C:\\Users\\me\\onboarder\\data')).toBeInTheDocument();
  });

  it('explains how to fix a missing git', async () => {
    const noGit = { ...degraded, status: 'ok', git: { ok: false, version: null } };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(noGit), { status: 200 })),
    );
    renderWithQuery();
    expect(
      await screen.findByRole('heading', { name: 'Something needs fixing before you can analyze' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Analyze repositories/ })).toHaveTextContent(
      'Needs fixing',
    );
    expect(screen.getByText(/Git is not installed/)).toBeInTheDocument();
  });

  it('shows an actionable error when the server is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    renderWithQuery();

    expect(await screen.findByRole('alert')).toHaveTextContent(/The server is not running/);
    expect(screen.getByText('pnpm dev')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
