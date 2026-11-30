import { expect, test } from '@playwright/test';

test.describe('Phase 0 Gate — AppShell & Empty State across themes', () => {
  test('renders AppShell and empty-workbench state in light and dark themes with zero console/page errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Light theme (default)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('theme-root')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'No engineering changes in scope' }),
    ).toBeVisible();

    const emptyIllustration = page.getByAltText(/clean workbench with a single unlinked tag/i);
    await expect(emptyIllustration).toBeVisible();
    expect(
      await emptyIllustration.evaluate((img) => (img as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);

    const lightBg = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--neutral-100').trim(),
    );
    expect(lightBg.toLowerCase()).toBe('#f1f2f4');

    // Dark theme
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      const root = document.querySelector('[data-testid="theme-root"]');
      root?.setAttribute('data-theme', 'dark');
    });

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('theme-root')).toHaveAttribute('data-theme', 'dark');

    const darkBg = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--neutral-100').trim(),
    );
    expect(darkBg.toLowerCase()).toBe('#2c3e5d');

    await expect(page.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'No engineering changes in scope' }),
    ).toBeVisible();

    // Unknown route renders NotFound and returns cleanly to Workspace
    await page.goto('/nonexistent-phase0-route');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Return to Workspace' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
