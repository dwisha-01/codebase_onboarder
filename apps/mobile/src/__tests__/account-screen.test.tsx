import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import AccountScreen from '@/app/account';
import { ToastProvider } from '@/components/toast';
import { SessionProvider } from '@/lib/session';
import { KEYS, writeValue } from '@/lib/storage';
import { testQueryClient } from '@/test-utils/query-client';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `onboarder://${path}` }));

const ACCOUNT = {
  user: { id: 'u', name: 'Ada', email: 'ada@example.com', githubLogin: null },
  hasPassword: true,
  sessions: 3,
  github: { available: true, privateRepos: null },
};

type Handler = (url: string, init: RequestInit) => unknown;
function server(routes: Record<string, Handler>) {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const handler = routes[key];
    if (!handler)
      return new Response(JSON.stringify({ error: { code: 'x', message: key } }), { status: 404 });
    return new Response(JSON.stringify(handler(url, init)), { status: 200 });
  }) as typeof fetch;
}

async function renderScreen() {
  await render(
    <QueryClientProvider client={testQueryClient()}>
      <SessionProvider>
        <ToastProvider>
          <AccountScreen />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('Profile');
}

beforeEach(async () => {
  await writeValue(KEYS.serverUrl, 'http://10.0.0.5:5173');
  await writeValue(KEYS.sessionToken, 't'.repeat(43));
});

describe('Account settings screen', () => {
  it('shows the same sections as the web settings page', async () => {
    server({ 'GET /api/account': () => ACCOUNT });
    await renderScreen();
    for (const title of ['Password', 'Private repositories', 'Devices', 'Delete account'])
      expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText('You’re also signed in on 2 other devices.')).toBeTruthy();
  });

  it('signs out other devices and says how many', async () => {
    server({
      'GET /api/account': () => ACCOUNT,
      'POST /api/account/sessions/end-others': () => ({ ended: 2 }),
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out other devices' }));
    expect(await screen.findByText('Signed out 2 other devices')).toBeTruthy();
  });

  it('connects GitHub through a one-time link code in the in-app browser', async () => {
    server({
      'GET /api/account': () => ACCOUNT,
      'POST /api/auth/github/mobile-link': () => ({ link: 'L'.repeat(43) }),
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValueOnce({
      type: 'success',
      url: 'onboarder://auth?github=connected',
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(
      await screen.findByText('GitHub connected. You can analyze private repositories now.'),
    ).toBeTruthy();
    const start = new URL((WebBrowser.openAuthSessionAsync as jest.Mock).mock.calls[0]![0]);
    expect(start.searchParams.get('intent')).toBe('private');
    expect(start.searchParams.get('link')).toBe('L'.repeat(43));
  });

  it('only deletes after typing DELETE and the password', async () => {
    server({ 'GET /api/account': () => ACCOUNT });
    await renderScreen();
    const remove = screen.getByRole('button', { name: 'Delete my account' });
    expect(remove.props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await fireEvent.changeText(screen.getByLabelText('Your password'), 'pw');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Delete my account' }).props.accessibilityState.disabled,
      ).toBe(false),
    );
  });
});
