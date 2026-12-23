import AxeBuilder from '@axe-core/playwright';
import { DEMO_ANALYSIS_ID } from '@onboarder/shared';
import { expect, test, type Page } from '@playwright/test';

// Automated accessibility checks (WCAG 2.1 A/AA: contrast, labels, roles, names) on every screen,
// in both themes. axe cannot judge everything, so the manual checks in docs/ui-polish.md still apply.
const demo = `/analysis/${DEMO_ANALYSIS_ID}`;
const screens = [
  { name: 'home', path: '/', ready: 'Understand a codebase before you touch it' },
  { name: 'settings', path: '/settings', ready: 'Account settings' },
  ...[
    'overview',
    'files',
    'search',
    'dependencies',
    'architecture',
    'graph',
    'flow',
    'modules',
    'impact',
    'pull-request',
    'ask',
    'setup',
    'interview',
  ].map((tab) => ({
    name: tab,
    path: `${demo}/${tab}`,
    ready: 'codebase-onboarder/demo-notes-api',
  })),
];

async function scan(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // React Flow's attribution link is a third-party element we keep as required by its license.
    .exclude('.react-flow__attribution')
    .analyze();
  return result.violations.map(
    (v) =>
      `${v.id}: ${v.help} -> ${v.nodes
        .map((n) => n.target.join(' '))
        .slice(0, 3)
        .join(' | ')}`,
  );
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`accessibility of the login pages (${theme})`, () => {
    test.use({ colorScheme: theme, storageState: { cookies: [], origins: [] } });
    for (const path of ['/login', '/signup', '/forgot-password']) {
      test(path, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('onboarder-theme', t), theme);
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });
    }
  });

  test.describe(`accessibility (${theme})`, () => {
    test.use({ colorScheme: theme });
    for (const screen of screens) {
      test(screen.name, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('onboarder-theme', t), theme);
        await page.goto(screen.path);
        await expect(page.getByRole('heading', { name: screen.ready }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await scan(page)).toEqual([]);
      });
    }
  });
}

test('phone width: every tab is reachable and the shortcuts dialog works by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${demo}/overview`);
  await expect(page.getByRole('link', { name: 'Interview' })).toBeAttached();
  // No horizontal page scroll at 375px: only the tab bar scrolls.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.press('g');
  await page.keyboard.press('f');
  await expect(page).toHaveURL(/\/files$/);
  await expect(page).toHaveTitle(
    /^Files · codebase-onboarder\/demo-notes-api · Codebase Onboarder$/,
  );
  expect(await scan(page)).toEqual([]);
});
