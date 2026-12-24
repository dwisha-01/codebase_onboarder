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

export type StorageKey = (typeof KEYS)[keyof typeof KEYS];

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
