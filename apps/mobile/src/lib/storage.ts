import * as SecureStore from 'expo-secure-store';

/**
 * Everything the app keeps between launches, in the phone's secure storage (Android Keystore /
 * iOS Keychain). Keys may only use letters, digits, ".", "-" and "_".
 */
export const KEYS = {
  serverUrl: 'onboarder.serverUrl',
  apiKey: 'onboarder.apiKey',
  sessionToken: 'onboarder.sessionToken',
  /** The analysis whose progress screen was open, so it can resume after a restart. */
  activeAnalysis: 'onboarder.activeAnalysis',
} as const;

/** The Ask conversation open for an analysis, restored after a restart. */
export function conversationKey(analysisId: string): `onboarder.conversation.${string}` {
  return `onboarder.conversation.${analysisId.replace(/[^A-Za-z0-9._-]/g, '')}`;
}

export type StorageKey = (typeof KEYS)[keyof typeof KEYS] | ReturnType<typeof conversationKey>;

export async function readValue(key: StorageKey): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    // A value the Keystore can't decrypt any more (e.g. after a backup restore) counts as missing.
    return null;
  }
}

export async function writeValue(key: StorageKey, value: string | null): Promise<void> {
  if (value === null || value === '') await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}
