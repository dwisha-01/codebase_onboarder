import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { shouldRetry } from '@/lib/queries';
import { isSignedOutError, SessionProvider, useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** Set by <SignedOutWatcher>: called when any request comes back "not signed in". */
let onSignedOut: (() => void) | null = null;

function makeQueryClient() {
  const handle = (error: unknown) => {
    if (isSignedOutError(error)) onSignedOut?.();
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: handle }),
    mutationCache: new MutationCache({ onError: handle }),
    defaultOptions: { queries: { retry: shouldRetry, staleTime: 30_000 } },
  });
}

/** An expired or revoked token: forget it, and the screens send the user to sign in. */
function SignedOutWatcher() {
  const { dropToken, token } = useSession();
  useEffect(() => {
    onSignedOut = token ? () => void dropToken() : null;
    return () => {
      onSignedOut = null;
    };
  }, [dropToken, token]);
  return null;
}

function ThemedStack() {
  const { colors, dark } = useTheme();
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background);
  }, [colors.background]);
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerTitleStyle: { fontWeight: '600' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Codebase Onboarder' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="sign-in" options={{ title: 'Log in' }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
        <Stack.Screen name="analysis/[id]" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <SignedOutWatcher />
          <ThemedStack />
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
