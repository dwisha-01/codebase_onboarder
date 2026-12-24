import { QueryClientProvider } from '@tanstack/react-query';
import { testQueryClient } from '@/test-utils/query-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import SignInScreen from '@/app/sign-in';
import { SessionProvider } from '@/lib/session';
import { KEYS, writeValue } from '@/lib/storage';

const mockReplace = jest.fn();
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
    Link: ({ children }: { children: string }) => <Text>{children}</Text>,
  };
});

const ME = { authRequired: true, user: null, providers: { password: true, github: false } };

async function renderScreen() {
  const client = testQueryClient();
  await render(
    <QueryClientProvider client={client}>
      <SessionProvider>
        <SignInScreen />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText(/Server: http:\/\/10\.0\.0\.5:5173/);
}

beforeEach(async () => {
  mockReplace.mockClear();
  (SecureStore as unknown as { __reset: () => void }).__reset();
  await writeValue(KEYS.serverUrl, 'http://10.0.0.5:5173');
});

describe('Log in screen', () => {
  it('shows the shared validation messages without calling the server', async () => {
    globalThis.fetch = jest.fn(
      async () => new Response(JSON.stringify(ME), { status: 200 }),
    ) as typeof fetch;
    await renderScreen();
    await fireEvent.changeText(screen.getByLabelText('Email'), 'not-an-email');
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes('/login'))).toBe(false);
  });

  it('shows the server message for a wrong password, and goes Home after a good one', async () => {
    const login = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'invalid_credentials',
              message: 'That email and password don’t match an account.',
            },
          }),
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: { id: 'u', name: 'Ada', email: 'ada@example.com', githubLogin: null },
            token: 'b'.repeat(43),
            expiresAt: '2030-01-01T00:00:00.000Z',
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = jest.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/api/auth/me')
        ? new Response(JSON.stringify(ME), { status: 200 })
        : login(),
    ) as typeof fetch;
    await renderScreen();
    await fireEvent.changeText(screen.getByLabelText('Email'), 'ada@example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'wrong password');
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('That email and password don’t match an account.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
    expect(await SecureStore.getItemAsync(KEYS.sessionToken)).toBe('b'.repeat(43));
  });

  it('offers GitHub only when the server has it set up', async () => {
    globalThis.fetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ ...ME, providers: { password: true, github: true } }), {
          status: 200,
        }),
    ) as typeof fetch;
    await renderScreen();
    expect(await screen.findByRole('button', { name: 'Continue with GitHub' })).toBeTruthy();
  });
});
