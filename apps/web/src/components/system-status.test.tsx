import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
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
  it('shows a loading state, then model status with the exact fix command', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(degraded), { status: 200 })),
    );
    renderWithQuery();

    expect(screen.getByRole('status')).toHaveTextContent(/Checking the API server/);
    expect(await screen.findByText('Partially ready')).toBeInTheDocument();
    expect(screen.getByText('pnpm models:download')).toBeInTheDocument();
    expect(screen.getByText('C:\\Users\\me\\onboarder\\data')).toBeInTheDocument();
    expect(screen.getAllByText('present')).toHaveLength(1);
    expect(screen.getAllByText('missing')).toHaveLength(1);
  });

  it('shows an actionable error when the API is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    renderWithQuery();

    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not reach the API server/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
