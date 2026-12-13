import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import { createReportsBusiness, removeReportsBusiness, type ReportsBusiness } from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;

const REPORTS = [
  '',
  '/sales',
  '/sales/detailed',
  '/sales/by-product',
  '/sales/by-category',
  '/sales/by-payment',
  '/sales/by-seller',
  '/financial',
  '/financial/cash-flow',
  '/financial/profit-loss',
  '/financial/profitability',
  '/customers',
  '/customers/top',
  '/customers/segments',
  '/customers/retention',
  '/inventory',
  '/inventory/stock-status',
  '/inventory/valuation',
  '/inventory/rotation',
  '/inventory/movements',
].map((path) => `/dashboard/reports${path}`);

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
});

test.afterAll(async () => {
  if (business) await removeReportsBusiness(db, business);
  await db.$disconnect();
});

async function openReport(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('main main h1')).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  await page.waitForTimeout(1_000);
}

async function layoutProblems(page: Page): Promise<string[]> {
  return page.locator('main main h1').evaluate((heading) => {
    const problems: string[] = [];
    const root = heading.closest('[data-slot="sidebar-inset"]');
    if (!root) return ['no está el contenido junto al menú lateral'];
    for (let element: Element | null = root; element; element = element.parentElement) {
      const overflow = element.scrollWidth - element.clientWidth;
      if (overflow > 0) {
        problems.push(`la página se desplaza ${overflow} px de lado`);
        break;
      }
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || !parent || !parent.checkVisibility({ visibilityProperty: true })) continue;
      if (parent.closest('.sr-only, [aria-hidden="true"], option, .recharts-tooltip-wrapper')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0) continue;
      for (let box: Element | null = parent; box && box !== root.parentElement; box = box.parentElement) {
        const { overflowX } = getComputedStyle(box);
        if (overflowX === 'auto' || overflowX === 'scroll') break;
        const limits = box.getBoundingClientRect();
        const clips = overflowX !== 'visible' || box === root || box.matches('[data-slot="card"]');
        const excess = Math.round(Math.max(rect.right - limits.right, limits.left - rect.left));
        if (clips && excess > 1) {
          problems.push(`"${text}" se sale ${excess} px de su caja`);
          break;
        }
      }
    }
    return problems;
  });
}

for (const width of [768, 1024]) {
  test(`P0 reportes a ${width} px: ninguno se desplaza de lado y se leen completos`, async ({ page }) => {
    test.setTimeout(240_000);
    if (!business) throw new Error('falta el negocio de la prueba');
    await page.setViewportSize({ width, height: 900 });
    await loginUI(page, business.owner);
    for (const path of REPORTS) {
      await openReport(page, path);
      expect.soft(await layoutProblems(page), path).toEqual([]);
      const tabs = page.getByRole('tab');
      for (let index = 1; index < (await tabs.count()); index += 1) {
        await tabs.nth(index).click();
        await page.waitForTimeout(500);
        expect.soft(await layoutProblems(page), `${path}, pestaña ${index + 1}`).toEqual([]);
      }
    }
  });
}
