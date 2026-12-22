import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke test against DEMO_MODE: the API analyzes the bundled sample repository on start (no
 * network, no models: fake providers), and `vite preview` serves the production build.
 * Run: pnpm test:e2e   (set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use an installed Chrome)
 */
const API_PORT = 3199;
const WEB_PORT = 4199;
const dataDir = path.join(os.tmpdir(), `onboarder-e2e-${process.pid}`);
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
/** Session of the account created by e2e/auth.setup.ts (git-ignored; recreated on every run). */
export const AUTH_FILE = path.join(import.meta.dirname, 'playwright', '.auth', 'user.json');

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: 'retain-on-failure',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    // Creates an account through the real sign-up page once; the other projects reuse its session.
    { name: 'setup', testMatch: /auth\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], storageState: AUTH_FILE },
      dependencies: ['setup'],
    },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], storageState: AUTH_FILE },
      dependencies: ['setup'],
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @onboarder/api exec tsx src/server.ts',
      cwd: path.resolve(import.meta.dirname, '../..'),
      url: `http://127.0.0.1:${API_PORT}/healthz`,
      timeout: 90_000,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(API_PORT),
        DATA_DIR: dataDir,
        DEMO_MODE: 'true',
        EMBEDDING_PROVIDER: 'fake',
        GENERATION_PROVIDER: 'fake',
        LOG_LEVEL: 'warn',
      },
    },
    {
      command: `pnpm exec vite preview --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { API_URL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
