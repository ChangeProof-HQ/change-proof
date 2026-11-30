import { expect, test } from '@playwright/test';

test.describe('ChangeProof boot & app shell', () => {
  test('renders AppShell, empty-workbench state, and Not Found without console errors', async ({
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

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);

    await expect(page.getByRole('heading', { level: 1, name: 'Impact Workspace' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'ChangeProof' })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'No engineering changes in scope' }),
    ).toBeVisible();
    await expect(page.getByAltText(/clean workbench with a single unlinked tag/i)).toBeVisible();

    await page.goto('/nonexistent-route');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Return to Workspace' })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
