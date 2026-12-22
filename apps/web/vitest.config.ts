import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    testTimeout: 15_000,
    // Each file builds its own jsdom. Threads start much faster than child processes on Windows,
    // and half the cores leaves room for the machine, so workers don't time out while starting.
    pool: 'threads',
    maxWorkers: '50%',
  },
});
