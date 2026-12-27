// The phone's secure storage, kept in memory for tests.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
    __reset: () => store.clear(),
  };
});

// Native modules the GitHub sign-in uses; tests that need them control their answers.
jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    CryptoEncoding: { BASE64: 'base64' },
    getRandomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n)),
    digestStringAsync: async (_alg: string, text: string) =>
      crypto.createHash('sha256').update(text).digest('base64'),
  };
});
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
  hideAsync: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));

// Safe-area insets without a native view (the library ships this mock for tests).
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// Streaming Ask uses expo/fetch; in tests it goes to the same fake fetch as everything else.
jest.mock('expo/fetch', () => ({
  fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
