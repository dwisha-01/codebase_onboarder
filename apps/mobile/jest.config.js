/** Jest with Expo's preset (React Native in Node). */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // packages/shared imports its own files with `.js` specifiers (Node ESM style).
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  // pnpm keeps packages under node_modules/.pnpm; React Native ones ship untranspiled code.
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|expo-router|@onboarder/.*))',
  ],
  testPathIgnorePatterns: ['/node_modules/'],
};
