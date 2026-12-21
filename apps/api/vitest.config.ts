import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Many API tests build real git repositories and clone them. Spawning git is slow on Windows
    // (and slower again with antivirus real-time scanning), so the 5 s default is too tight there.
    testTimeout: 60_000,
    // In CI, list every test (including skipped ones) so the log shows exactly what ran on each OS.
    reporters: process.env.CI ? ['verbose'] : ['default'],
    hookTimeout: 60_000,
  },
});
