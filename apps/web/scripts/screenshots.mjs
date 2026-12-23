// Saves screenshots of the main screens for docs/ (before/after design comparisons).
// Usage: node scripts/screenshots.mjs <outDir> [baseUrl]   (needs the demo running: DEMO_MODE=true)
// Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use an installed Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const outDir = process.argv[2] ?? '../../docs/screenshots/after';
const base = process.argv[3] ?? 'http://127.0.0.1:4199';
const demo = `${base}/analysis/0de30000-0000-4000-8000-000000000000`;
const pages = [
  { name: 'login', url: `${base}/login`, ready: 'Welcome back', signedOut: true },
  { name: 'home', url: `${base}/`, ready: 'Understand a codebase' },
  { name: 'overview', url: `${demo}/overview`, ready: 'Technology' },
  { name: 'graph', url: `${demo}/graph`, ready: 'notes-service.ts' },
  { name: 'architecture', url: `${demo}/architecture`, ready: 'Services' },
  { name: 'dependencies', url: `${demo}/dependencies`, ready: 'express' },
  {
    name: 'ask',
    url: `${demo}/ask`,
    ready: 'Ask anything about this code',
    ask: 'Where is the notes service used?',
  },
  { name: 'interview', url: `${demo}/interview`, ready: 'Talking points' },
  { name: 'status', url: `${base}/system`, ready: 'What works on this computer' },
];
const variants = [
  { name: 'desktop-light', width: 1440, height: 900, dark: false },
  { name: 'desktop-dark', width: 1440, height: 900, dark: true },
  { name: 'tablet-light', width: 820, height: 1180, dark: false },
  { name: 'phone-dark', width: 375, height: 812, dark: true },
];

fs.mkdirSync(outDir, { recursive: true });

/** Signs in (creating the account the first time) and returns the session for new contexts. */
async function session(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${base}/signup`);
  await page.getByLabel('Your name').fill('Dwisha Gada');
  await page.getByLabel('Email').fill('screenshots@example.com');
  await page.getByLabel('Password', { exact: true }).fill('screenshot password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForTimeout(1200);
  if (page.url().includes('/signup')) {
    await page.goto(`${base}/login`);
    await page.getByLabel('Email').fill('screenshots@example.com');
    await page.getByLabel('Password', { exact: true }).fill('screenshot password');
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForTimeout(1200);
  }
  const state = await context.storageState();
  await context.close();
  return state;
}
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const signedIn = await session(browser);
for (const v of variants) {
  for (const p of pages) {
    const context = await browser.newContext({
      storageState: p.signedOut ? undefined : signedIn,
      viewport: { width: v.width, height: v.height },
      colorScheme: v.dark ? 'dark' : 'light',
      reducedMotion: 'reduce',
    });
    await context.addInitScript((dark) => {
      try {
        localStorage.setItem('theme', dark ? 'dark' : 'light');
        localStorage.setItem('onboarder-theme', dark ? 'dark' : 'light');
      } catch {
        // storage unavailable
      }
    }, v.dark);
    const page = await context.newPage();
    await page.goto(p.url);
    await page.getByText(p.ready).first().waitFor({ timeout: 20_000 });
    if (p.ask) {
      const box = page.getByRole('textbox').last();
      await box.fill(p.ask);
      await box.press('Enter');
      await page.waitForTimeout(2500);
    }
    await page.waitForTimeout(600);
    const file = path.join(outDir, `${p.name}-${v.name}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 72 });
    console.log(file);
    await context.close();
  }
}
await browser.close();
