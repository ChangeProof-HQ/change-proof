import { expect, test } from '@playwright/test';

const ROUTES = ['/', '/changes/ECO-1', '/settings'] as const;

test.describe('Phase 1 Gate — E2E Boot, Navigation & WCAG 2.2 AA Keyboard Audit', () => {
  for (const route of ROUTES) {
    test(`renders ${route} cleanly without bridge/console errors and supports keyboard navigation (NFR-031)`, async ({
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

      await page.goto(route);
      await page.waitForLoadState('networkidle');

      expect(pageErrors, `Uncaught page errors on ${route}`).toEqual([]);
      expect(consoleErrors, `Console errors on ${route}`).toEqual([]);

      await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      // Verify keyboard Tab moves focus onto an interactive element
      await page.keyboard.press('Tab');
      const hasActiveElement = await page.evaluate(
        () => document.activeElement !== null && document.activeElement !== document.body,
      );
      expect(hasActiveElement).toBe(true);
    });
  }
});
