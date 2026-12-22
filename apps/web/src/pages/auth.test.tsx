import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { MeResponse } from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Route, Router, Switch } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { AccountMenu } from '@/components/account-menu';
import { AuthGate } from '@/components/auth-gate';
import { LoginPage, SignupPage } from './auth';

const ADA = { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', githubLogin: null };
const signedOut: MeResponse = {
  authRequired: true,
  user: null,
  providers: { password: true, github: false },
};

/** A tiny fake API: /me returns `me` (updated by login/signup/logout); other calls are recorded. */
function fakeApi(initial: MeResponse, overrides: Record<string, () => Response> = {}) {
  let me = initial;
  const calls: { path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    if (overrides[path]) return overrides[path]!();
    if (path === '/api/auth/me') return Response.json(me);
    if (path === '/api/auth/login' || path === '/api/auth/signup') {
      me = { ...me, user: ADA };
      return Response.json({ user: ADA }, { status: path.endsWith('signup') ? 201 : 200 });
    }
    if (path === '/api/auth/logout') {
      me = { ...me, user: null };
      return Response.json({ ok: true });
    }
    return Response.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls };
}

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook} searchHook={location.searchHook}>
        <AccountMenu />
        <AuthGate>
          <Switch>
            <Route path="/login" component={LoginPage} />
            <Route path="/signup" component={SignupPage} />
            <Route>
              <p>Private page</p>
            </Route>
          </Switch>
        </AuthGate>
      </Router>
    </QueryClientProvider>,
  );
  return location;
}

afterEach(() => vi.unstubAllGlobals());

describe('login gate', () => {
  it('sends signed-out people to the login page and back where they were after logging in', async () => {
    const { calls } = fakeApi(signedOut);
    const location = renderApp('/analysis/abc/graph');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(location.history.at(-1)).toBe('/login?next=%2Fanalysis%2Fabc%2Fgraph');
    expect(screen.queryByText('Private page')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a long password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Private page')).toBeInTheDocument();
    expect(location.history.at(-1)).toBe('/analysis/abc/graph');
    expect(calls.find((c) => c.path === '/api/auth/login')?.body).toEqual({
      email: 'ada@example.com',
      password: 'a long password',
    });
  });

  it('shows the server’s message when the password is wrong', async () => {
    fakeApi(signedOut, {
      '/api/auth/login': () =>
        Response.json(
          {
            error: {
              code: 'invalid_credentials',
              message: 'That email and password don’t match an account.',
            },
          },
          { status: 401 },
        ),
    });
    renderApp('/login');
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('don’t match an account');
  });

  it('lets the app through without a login when the server has no accounts', async () => {
    fakeApi({ ...signedOut, authRequired: false });
    renderApp('/');
    expect(await screen.findByText('Private page')).toBeInTheDocument();
  });

  it('offers GitHub only when the server has it set up, keeping the destination', async () => {
    fakeApi({ ...signedOut, providers: { password: true, github: true } });
    renderApp('/login?next=%2Fsystem');
    const github = await screen.findByRole('link', { name: 'Continue with GitHub' });
    expect(github).toHaveAttribute('href', '/api/auth/github?next=%2Fsystem');
  });
});

describe('sign up', () => {
  it('checks the password length before sending, then creates the account', async () => {
    const { calls } = fakeApi(signedOut);
    renderApp('/signup');
    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.path === '/api/auth/signup')).toBe(false);

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long enough now' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Private page')).toBeInTheDocument();
  });

  it('can show the password while typing', async () => {
    fakeApi(signedOut);
    renderApp('/signup');
    const field = await screen.findByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
  });
});

describe('account menu', () => {
  it('shows who is signed in and logs out to the login page', async () => {
    const { calls } = fakeApi({ ...signedOut, user: ADA });
    const location = renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Account: Ada Lovelace' }));
    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(menu).toHaveTextContent('ada@example.com');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));
    await waitFor(() => expect(location.history.at(-1)).toBe('/login'));
    expect(calls.some((c) => c.path === '/api/auth/logout')).toBe(true);
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });
});
