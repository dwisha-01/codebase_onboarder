import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { AnalyzeForm } from './home';

function renderForm() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const location = memoryLocation({ path: '/', record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook}>
        <AnalyzeForm />
      </Router>
    </QueryClientProvider>,
  );
  return location;
}

afterEach(() => vi.unstubAllGlobals());

describe('AnalyzeForm', () => {
  it('shows inline errors and does not call the API for invalid input', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderForm();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/a/b/../../evil' },
    });
    fireEvent.change(screen.getByLabelText(/Branch or tag/i), { target: { value: 'has space' } });
    fireEvent.click(screen.getByRole('button', { name: /Analyze/ }));
    expect(screen.getByLabelText(/GitHub repository URL/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/Branch or tag/i)).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an example fills the form; submitting posts it and opens the analysis', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ analysisId: 'xyz', stage: 'queued', reused: false }), {
          status: 202,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const location = renderForm();
    fireEvent.click(screen.getByRole('button', { name: /pallets\/flask/ }));
    expect(screen.getByLabelText(/GitHub repository URL/i)).toHaveValue(
      'https://github.com/pallets/flask',
    );
    fireEvent.click(screen.getByRole('button', { name: /Analyze/ }));
    await waitFor(() => expect(location.history).toContain('/analysis/xyz'));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ url: 'https://github.com/pallets/flask' });
  });
});
