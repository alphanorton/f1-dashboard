import { test, expect } from '@playwright/test';

test.describe('Form guide (replaces the old race prediction)', () => {
  test('shows real recent results for the top six, with no prediction wording', async ({ page }) => {
    await page.goto('/');
    const guide = page.getByRole('region', { name: /Form guide/i });
    await expect(guide).toBeVisible();
    await expect(guide.getByText(/Last 5 Grands Prix/i)).toBeVisible();
    await expect(page.getByText(/Predicted winner|Race Prediction|Model output/i)).toHaveCount(0);

    const rows = guide.getByRole('list', { name: /Form of the top six/i }).locator(':scope > li');
    await expect(rows).toHaveCount(6);
    // every row has one chip per Grand Prix in the window
    const first = rows.first().getByRole('list', { name: /last 5 Grand Prix finishes/i }).locator(':scope > li');
    await expect(first).toHaveCount(5);
  });

  test('displays average finish and form points stats', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'average finish and form points columns are shown at >= 900px');
    await page.goto('/');
    const guide = page.getByRole('region', { name: /Form guide/i });
    await expect(guide.getByText('Average finishing position').first()).toBeVisible();
    await expect(guide.getByText('Points', { exact: true }).first()).toBeVisible();
  });

  test('glass is limited to bars, the next-race text block and dialogs (tables stay opaque)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header.lg-bar')).toBeVisible();
    await page.goto('/standings');
    // The desktop table is intentionally hidden below the mobile breakpoint; inspect its style without requiring visibility.
    await expect(page.locator('table').first()).toBeAttached();
    const tableFilter = await page.locator('table').first().evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(tableFilter === 'none' || tableFilter === '').toBe(true);
  });
});
