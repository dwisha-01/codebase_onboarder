// One file per weight, so only these five fonts are bundled (not the whole family).
import { IBMPlexMono_400Regular } from '@expo-google-fonts/ibm-plex-mono/400Regular';
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans/700Bold';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/toast';
import { shouldRetry } from '@/lib/queries';
import { isSignedOutError, SessionProvider, useSession } from '@/lib/session';
import { FONTS, useTheme } from '@/lib/theme';

// Keep the splash screen up until the fonts are ready, so the first screen never flashes unstyled.
void SplashScreen.preventAutoHideAsync();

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
          headerTitleStyle: { fontFamily: FONTS.semibold },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Codebase Onboarder' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="sign-in" options={{ title: 'Log in' }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
        <Stack.Screen name="forgot-password" options={{ title: 'Forgot password' }} />
        <Stack.Screen name="account" options={{ title: 'Account settings' }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="analysis/[id]" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  // IBM Plex, as on the web app; the fonts ship inside the app, so this is quick and offline.
  const [fontsLoaded, fontError] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
    IBMPlexMono_400Regular,
  });
  const ready = fontsLoaded || Boolean(fontError);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <ToastProvider>
            <SignedOutWatcher />
            <ThemedStack />
          </ToastProvider>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
