import { DEMO_ANALYSIS_ID } from '@onboarder/shared';
import { expect, test, type Page } from '@playwright/test';

const demo = `/analysis/${DEMO_ANALYSIS_ID}`;

/** Fails the test on any uncaught page error or console error. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

test('home shows the demo and opens its overview', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Understand a codebase before you touch it' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Open the demo' }).click();
  await expect(page).toHaveURL(new RegExp(`${demo}/overview$`));
  await expect(page.getByText('Technology signals')).toBeVisible({ timeout: 45_000 });
  await expect(
    page.getByText('Detected static relationships, not runtime behavior.').first(),
  ).toBeVisible();
  await expect(page.getByText('Express', { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('files deep link opens the file and highlights the lines', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${demo}/files?path=src/services/notes-service.ts&line=12-16`);
  await expect(page.getByRole('heading', { name: 'src/services/notes-service.ts' })).toBeVisible();
  const line = page.locator('#L12');
  await expect(line).toBeVisible();
  await expect(line).toHaveClass(/bg-highlight/);
  await expect(page.locator('#L17')).not.toHaveClass(/bg-highlight/);
  expect(errors).toEqual([]);
});

test('architecture and dependencies are graphs you can click', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${demo}/architecture`);
  const layers = page.getByRole('group', {
    name: 'Layers: kinds of files and the imports between them',
  });
  await expect(layers.getByText('Services', { exact: true })).toBeVisible();
  await layers.getByText('Services', { exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Services layer' })).toBeVisible();

  await page.goto(`${demo}/dependencies`);
  const packages = page.getByRole('group', {
    name: 'Packages: parts of the code and the packages they import',
  });
  await expect(packages.getByText('express', { exact: true })).toBeVisible();
  await packages.getByText('express', { exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Package express' })).toBeVisible();

  // Old links still work.
  await page.goto(`${demo}/modules`);
  await expect(page).toHaveURL(/\/architecture\?view=folders$/);
  await page.goto(`${demo}/search`);
  await expect(page).toHaveURL(/\/files$/);
  expect(errors).toEqual([]);
});

test('dependency graph renders the demo files', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${demo}/graph`);
  const canvas = page.getByRole('group', {
    name: 'Dependency graph: files and the files they import',
  });
  await expect(canvas).toBeVisible();
  await expect(canvas.getByText('notes-service.ts')).toBeVisible();
  expect(await canvas.locator('.react-flow__node').count()).toBeGreaterThanOrEqual(5);
  await expect(page.getByRole('button', { name: 'PNG' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('symbol impact: select an exported symbol, then open its impact graph', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${demo}/files?path=src/services/notes-service.ts`);
  await page.getByRole('button', { name: 'NotesService' }).click();
  const panel = page.getByLabel('Impact of changing NotesService');
  await expect(panel.getByText('Detected static references, not runtime behavior.')).toBeVisible();
  await expect(panel.getByText('High risk')).toBeVisible();
  await expect(panel.getByText('References (3)')).toBeVisible();
  await panel.getByRole('link', { name: 'Open impact graph' }).click();
  await expect(page).toHaveURL(
    /\/impact\?path=src\/services\/notes-service\.ts&symbol=NotesService/,
  );
  await expect(page.getByLabel('Symbols that use NotesService, by distance')).toBeVisible();
  await expect(page.getByRole('button', { name: 'SVG' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('setup guide: steps with evidence, OS switch and Markdown download', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${demo}/setup?os=linux`);
  await expect(page.getByRole('region', { name: 'Run' }).getByText('npm run dev')).toBeVisible();
  await expect(page.getByText('cp .env.example .env')).toBeVisible();
  await page.getByRole('button', { name: 'Windows' }).click();
  await expect(page.getByText('Copy-Item .env.example .env')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Likely to break' })).toContainText('No lockfile');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as Markdown' }).click();
  expect((await download).suggestedFilename()).toBe(
    'codebase-onboarder-demo-notes-api-setup-windows.md',
  );
  expect(errors).toEqual([]);
});

test('interview review: talking points, grouped questions with evidence, Markdown', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(`${demo}/interview`);
  await expect(page.getByText(/generated from static evidence/)).toBeVisible();
  await expect(page.getByLabel('Talking points', { exact: true })).toContainText(
    'A small REST API for personal notes',
  );
  const security = page.getByRole('region', { name: 'Security' });
  await security.locator('summary').first().click();
  await expect(
    security.getByRole('link', { name: /src\/middleware\/auth\.ts:\d+/ }).first(),
  ).toBeVisible();
  // Polishing works without a real model: every question keeps an evidence-based wording.
  await page.getByRole('button', { name: /Polish wording/ }).click();
  await expect(page.getByText(/questions polished|model is not available/)).toBeVisible({
    timeout: 30_000,
  });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as Markdown' }).click();
  expect((await download).suggestedFilename()).toBe(
    'codebase-onboarder-demo-notes-api-interview.md',
  );
  expect(errors).toEqual([]);
});
