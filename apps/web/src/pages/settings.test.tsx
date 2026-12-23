import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AccountResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Route, Router, Switch } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { Toaster } from '@/components/toaster';
import { ForgotPasswordPage, ResetPasswordPage } from './auth';
import { SettingsPage } from './settings';

const ACCOUNT: AccountResponse = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.com', githubLogin: null },
  hasPassword: true,
  sessions: 3,
  github: { available: true, privateRepos: null },
};

function stubApi(routes: Record<string, (body: unknown) => Response>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      const handler = routes[`${method} ${path}`];
      if (handler) return handler(body);
      if (path === '/api/auth/me')
        return Response.json({
          authRequired: true,
          user: ACCOUNT.user,
          providers: { password: true, github: true },
        });
      return Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 });
    }),
  );
  return calls;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook} searchHook={location.searchHook}>
        <Switch>
          <Route path="/settings" component={SettingsPage} />
          <Route path="/forgot-password" component={ForgotPasswordPage} />
          <Route path="/reset-password" component={ResetPasswordPage} />
          <Route>
            <p>Somewhere else</p>
          </Route>
        </Switch>
      </Router>
      <Toaster />
    </QueryClientProvider>,
  );
  return location;
}

afterEach(() => vi.unstubAllGlobals());

describe('account settings page', () => {
  it('shows each section and saves a new name', async () => {
    const calls = stubApi({
      'GET /api/account': () => Response.json(ACCOUNT),
      'PUT /api/account': (body) =>
        Response.json({ ...ACCOUNT, user: { ...ACCOUNT.user, ...(body as object) } }),
    });
    renderAt('/settings');
    for (const name of ['Profile', 'Password', 'Private repositories', 'Devices', 'Delete account'])
      expect(await screen.findByRole('region', { name })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada L.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Name saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ name: 'Ada L.' });
    expect(screen.getByText(/signed in here and on 2 other devices/)).toBeInTheDocument();
  });

  it('links to GitHub for private repositories', async () => {
    stubApi({ 'GET /api/account': () => Response.json(ACCOUNT) });
    renderAt('/settings');
    const section = await screen.findByRole('region', { name: 'Private repositories' });
    expect(within(section).getByRole('link', { name: 'Connect GitHub' })).toHaveAttribute(
      'href',
      '/api/auth/github?intent=private',
    );
  });

  it('shows the connected GitHub account and disconnects it', async () => {
    const connected = {
      ...ACCOUNT,
      github: { available: true, privateRepos: { login: 'ada-gh', connectedAt: 't' } },
    };
    const calls = stubApi({
      'GET /api/account': () => Response.json(connected),
      'DELETE /api/account/github': () => Response.json(ACCOUNT),
    });
    renderAt('/settings');
    const section = await screen.findByRole('region', { name: 'Private repositories' });
    expect(within(section).getByText('@ada-gh')).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Disconnect GitHub' }));
    expect(
      await within(section).findByRole('link', { name: 'Connect GitHub' }),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/account/github')).toBe(true);
  });

  it('says how connecting GitHub went, once, and cleans the address', async () => {
    stubApi({ 'GET /api/account': () => Response.json(ACCOUNT) });
    const location = renderAt('/settings?github=connected');
    expect(await screen.findByText(/GitHub connected/)).toBeInTheDocument();
    await waitFor(() => expect(location.history.at(-1)).toBe('/settings'));
  });

  it('deletes the account only after typing DELETE, then goes to the login page', async () => {
    const calls = stubApi({
      'GET /api/account': () => Response.json(ACCOUNT),
      'POST /api/account/delete': () => Response.json({ ok: true }),
    });
    const location = renderAt('/settings');
    const section = await screen.findByRole('region', { name: 'Delete account' });
    const button = within(section).getByRole('button', { name: 'Delete my account' });
    expect(button).toBeDisabled();
    fireEvent.change(within(section).getByLabelText('Your password'), {
      target: { value: 'pw pw pw pw' },
    });
    fireEvent.change(within(section).getByLabelText('Type DELETE to confirm'), {
      target: { value: 'DELETE' },
    });
    fireEvent.click(button);
    await waitFor(() => expect(location.history.at(-1)).toBe('/login'));
    expect(calls.find((c) => c.path === '/api/account/delete')?.body).toEqual({
      password: 'pw pw pw pw',
      confirmation: 'DELETE',
    });
  });

  it('explains that GitHub-only accounts have no password', async () => {
    stubApi({
      'GET /api/account': () =>
        Response.json({
          ...ACCOUNT,
          hasPassword: false,
          user: { ...ACCOUNT.user, email: null, githubLogin: 'ada-gh' },
        }),
    });
    renderAt('/settings');
    expect(await screen.findByText(/no password to change/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your password')).not.toBeInTheDocument();
  });
});

describe('forgot and reset password pages', () => {
  it('sends a reset link and shows the same message for any email', async () => {
    const calls = stubApi({ 'POST /api/auth/forgot-password': () => Response.json({ ok: true }) });
    renderAt('/forgot-password');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/auth/forgot-password')?.body).toEqual({
      email: 'ada@example.com',
    });
  });

  it('sets the new password from the link and signs in', async () => {
    const calls = stubApi({
      'POST /api/auth/reset-password': () => Response.json({ user: ACCOUNT.user }),
    });
    const location = renderAt('/reset-password?token=abcdefghijklmnopqrstuvwxyz0123');
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a brand new one' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    await waitFor(() => expect(location.history.at(-1)).toBe('/'));
    expect(calls.find((c) => c.path === '/api/auth/reset-password')?.body).toEqual({
      token: 'abcdefghijklmnopqrstuvwxyz0123',
      password: 'a brand new one',
    });
  });

  it('shows the server’s message for a used or expired link, with a way to get a new one', async () => {
    stubApi({
      'POST /api/auth/reset-password': () =>
        Response.json(
          {
            error: {
              code: 'invalid_reset_token',
              message: 'This reset link is invalid, already used or expired.',
            },
          },
          { status: 400 },
        ),
    });
    renderAt('/reset-password?token=abcdefghijklmnopqrstuvwxyz0123');
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a brand new one' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('already used or expired');
    expect(within(alert).getByRole('link', { name: 'Send a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('asks for a new link when the token is missing', () => {
    stubApi({});
    renderAt('/reset-password');
    expect(screen.getByRole('heading', { name: 'This link is incomplete' })).toBeInTheDocument();
  });
});
