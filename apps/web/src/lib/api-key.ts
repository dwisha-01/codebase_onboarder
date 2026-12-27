/**
 * Optional API key for servers started with API_KEY. Kept in this browser's localStorage
 * (set by older versions of the app); VITE_API_KEY at build time is the fallback for private builds.
 */
const STORAGE_KEY = 'onboarder.apiKey';
const listeners = new Set<() => void>();

export function getApiKey(): string | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // Storage can be unavailable (private mode, sandboxed previews); fall through.
  }
  return import.meta.env.VITE_API_KEY || null;
}

export function setApiKey(key: string | null): void {
  try {
    if (key) localStorage.setItem(STORAGE_KEY, key);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore: the key then lasts only as long as VITE_API_KEY provides one.
  }
  listeners.forEach((l) => l());
}

export function onApiKeyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Headers for every API request. */
export function apiKeyHeaders(): Record<string, string> {
  const key = getApiKey();
  return key ? { 'x-api-key': key } : {};
}
