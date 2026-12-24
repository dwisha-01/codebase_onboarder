/** Jest with Expo's preset (React Native in Node). */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.ts'],
  // The first React Native render of a run is slow while every worker is still compiling
  // (over 5 s on a Windows laptop), so tests get 30 s and use half the CPU cores.
  testTimeout: 30_000,
  maxWorkers: '50%',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // packages/shared imports its own files with `.js` specifiers (Node ESM style).
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  // pnpm keeps packages under node_modules/.pnpm; React Native ones ship untranspiled code.
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|expo-router|standard-navigation|@onboarder/.*))',
  ],
  testPathIgnorePatterns: ['/node_modules/'],
  roots: ['<rootDir>/src'],
};
