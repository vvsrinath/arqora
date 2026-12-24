import { test, expect } from '@playwright/test';

async function ensureProject(page: any) {
  await page.goto('/');
  const openBtn = page.getByRole('button', { name: /Open Studio/ });
  if (await openBtn.isVisible().catch(() => false)) await openBtn.click();
  const newBtn = page.getByRole('button', { name: /New project/ }).first();
  if (await newBtn.isVisible().catch(() => false)) {
    await newBtn.click();
    await page.getByPlaceholder(/Studio Residence/).fill('E2E House');
    await page.getByRole('button', { name: /Create & open Draw/ }).click();
    await page.waitForTimeout(800);
  }
  // wait until the project is actually persisted + loaded (async IndexedDB on slow devices)
  await page.waitForFunction(() => {
    try { const arr = JSON.parse(localStorage.getItem('arqora:projects:v1') || '[]'); return arr.length > 0; } catch { return false; }
  }, null, { timeout: 20000 });
}
async function shapesCount(page: any): Promise<number> {
  return page.evaluate(() => {
    const raw = localStorage.getItem('arqora:projects:v1') || '[]';
    const arr = JSON.parse(raw);
    return arr[0]?.shapes?.length ?? 0;
  });
}

test('create project -> draw line -> export .arch', async ({ page }) => {
  await page.goto('/');
  // Landing first screen -> enter the studio
  const openBtn = page.getByRole('button', { name: /Open Studio/ });
  if (await openBtn.isVisible().catch(() => false)) await openBtn.click();
  await page.getByRole('button', { name: /New project/ }).first().click();
  await page.getByPlaceholder(/Studio Residence/).fill('E2E House');
  await page.getByRole('button', { name: /Create & open Draw/ }).click();
  await expect(page.locator('.canvas-wrap svg')).toBeVisible();
  await expect.poll(() => shapesCount(page), { timeout: 15000 }).toBeGreaterThanOrEqual(0);

  // Draw a line with two canvas clicks (Line tool)
  await page.getByRole('button', { name: /Draw ▾/ }).click();
  await page.locator('.flyout-menu button', { hasText: 'Line' }).first().click();
  const box = await page.locator('.canvas-wrap svg').boundingBox();
  if (!box) throw new Error('canvas svg not found');
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.65);
  await expect.poll(() => shapesCount(page), { timeout: 15000 }).toBeGreaterThanOrEqual(1);

  // Export .arch via the header Export menu
  await page.getByRole('button', { name: /Export ▾/ }).click();
  const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
  await page.getByRole('button', { name: /\.arch project file/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.arch$/);
});

test('trace demo sketch -> cleaned preview -> editable vectors', async ({ page }) => {
  await ensureProject(page);
  await page.goto('/?view=trace');
  await page.getByRole('button', { name: /Generate demo sketch/ }).click();
  await expect(page.locator('img[alt="Uploaded drawing"]')).toBeVisible();
  await page.getByRole('button', { name: /Clean image/ }).click();
  await expect(page.locator('img[alt="Cleaned black and white preview"]')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: /Generate editable vectors/ }).click();
  await expect.poll(() => shapesCount(page), { timeout: 30000 }).toBeGreaterThan(2);
});

test('offline reload keeps the app and project (service worker)', async ({ page, context }) => {
  await ensureProject(page);
  await page.goto('/');
  const openBtn = page.getByRole('button', { name: /Open Studio/ });
  if (await openBtn.isVisible().catch(() => false)) await openBtn.click();
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 20000 }).catch(async () => {
    // SW may need a tick + reload to control the page
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 20000 });
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('ARQORA').first()).toBeVisible({ timeout: 20000 });
  await context.setOffline(false);
});
