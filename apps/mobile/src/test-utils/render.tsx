import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { ToastProvider } from '@/components/toast';
import { SessionProvider } from '@/lib/session';
import { KEYS, writeValue } from '@/lib/storage';
import { testQueryClient } from './query-client';

export const SERVER = 'http://10.0.0.5:5173';
export const ANALYSIS_ID = '0de30000-0000-4000-8000-000000000000';

/** Renders a screen the way the app does: query client, session (signed in), toasts. */
export async function renderScreen(ui: ReactElement) {
  await writeValue(KEYS.serverUrl, SERVER);
  await writeValue(KEYS.sessionToken, 't'.repeat(43));
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <SessionProvider>
        <ToastProvider>{ui}</ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}
