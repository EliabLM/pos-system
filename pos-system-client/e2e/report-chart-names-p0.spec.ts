import { test, expect, type Page } from '@playwright/test';
import { createPrismaClient } from '@pos/core/prisma-client';
import { loginUI } from './fixtures/auth';
import {
  BRANDS,
  CATEGORIES,
  CUSTOMER_NAMES,
  PRODUCTS,
  SELLER_NAME,
  createReportsBusiness,
  removeReportsBusiness,
  type ReportsBusiness,
} from './fixtures/reports';

const db = createPrismaClient();
let business: ReportsBusiness | undefined;

const CHARTS = [
  { path: '/customers/top', charts: 1, names: CUSTOMER_NAMES },
  { path: '/sales/by-product', charts: 1, names: PRODUCTS },
  { path: '/sales/by-category', charts: 1, names: CATEGORIES },
  { path: '/sales/by-seller', charts: 1, names: [SELLER_NAME] },
  { path: '/financial/profitability', charts: 2, names: PRODUCTS },
  { path: '/inventory/rotation', charts: 1, names: PRODUCTS },
  { path: '/inventory/stock-status', charts: 1, names: CATEGORIES },
  { path: '/inventory/valuation', charts: 1, names: BRANDS },
];

test.beforeAll(async () => {
  business = await createReportsBusiness(db);
});

test.afterAll(async () => {
  if (business) await removeReportsBusiness(db, business);
  await db.$disconnect();
});

async function chartProblems(page: Page, charts: number, names: string[]): Promise<string[]> {
  return page.locator('main main h1').evaluate(
    (heading, expected) => {
      const problems: string[] = [];
      const compact = (text: string): string => text.replace(/\s/g, '');
      for (let element: Element | null = heading; element; element = element.parentElement) {
        if (element.matches('[data-slot="sidebar-inset"], body, html') && element.scrollWidth > element.clientWidth) {
          problems.push(`la página se desplaza ${element.scrollWidth - element.clientWidth} px de lado`);
          break;
        }
      }
      let found = 0;
      for (const chart of document.querySelectorAll('.recharts-wrapper')) {
        const surface = chart.querySelector(':scope > svg.recharts-surface');
        if (!surface || !chart.querySelector('.recharts-bar') || !chart.checkVisibility()) continue;
        const limits = surface.getBoundingClientRect();
        const labels = new Map<string, DOMRect>();
        for (const tick of chart.querySelectorAll('.recharts-cartesian-axis-tick-label')) {
          const label = tick.querySelector('foreignObject > *') ?? tick.querySelector('text');
          if (!label?.textContent) continue;
          const name = expected.names.find((candidate) => compact(candidate) === compact(label.textContent ?? ''));
          if (!name) continue;
          const range = document.createRange();
          range.selectNodeContents(label);
          const rect = range.getBoundingClientRect();
          const cut = Math.round(
            Math.max(
              limits.left - rect.left,
              rect.right - limits.right,
              limits.top - rect.top,
              rect.bottom - limits.bottom,
              label instanceof HTMLElement ? label.scrollWidth - label.clientWidth : 0,
              label instanceof HTMLElement ? label.scrollHeight - label.clientHeight : 0,
            ),
          );
          if (cut > 1) problems.push(`"${name}" queda cortado ${cut} px`);
          labels.set(name, rect);
        }
        if (labels.size === 0) continue;
        found += 1;
        for (const name of expected.names) {
          if (!labels.has(name)) problems.push(`"${name}" no se lee completo en el gráfico`);
        }
        const rows = [...labels.values()].sort((a, b) => a.top - b.top);
        rows.forEach((row, index) => {
          if (index > 0 && row.top < rows[index - 1].bottom - 1 && row.left < rows[index - 1].right - 1) {
            problems.push('dos nombres se montan entre sí');
          }
        });
      }
      if (found !== expected.charts) {
        problems.push(`${found} de ${expected.charts} gráficos con los nombres completos`);
      }
      return problems;
    },
    { charts, names },
  );
}

for (const width of [360, 768, 1024, 1280]) {
  test(`P0 gráficos de barras a ${width} px: los nombres largos se leen completos`, async ({ page }) => {
    test.setTimeout(180_000);
    if (!business) throw new Error('falta el negocio de la prueba');
    await page.setViewportSize({ width, height: 900 });
    await loginUI(page, business.owner);
    for (const { path, charts, names } of CHARTS) {
      await page.goto(`/dashboard/reports${path}`, { waitUntil: 'networkidle' });
      await expect(page.locator('main main h1')).toBeVisible();
      await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
      await page.waitForTimeout(1_000);
      expect.soft(await chartProblems(page, charts, names), path).toEqual([]);
    }
  });
}

const HUGE_NAME = 'María de los Ángeles Restrepo Villavicencio '.repeat(5).trim().slice(0, 200);

for (const [width, lines] of [
  [360, 6],
  [768, 4],
  [1280, 4],
]) {
  test(`P0 gráficos de barras a ${width} px: un nombre de 200 caracteres termina en puntos suspensivos`, async ({ page }) => {
    test.setTimeout(120_000);
    if (!business) throw new Error('falta el negocio de la prueba');
    const where = { organizationId: business.organizationId };
    await db.seller.updateMany({ where, data: { name: HUGE_NAME } });
    try {
      await page.setViewportSize({ width, height: 900 });
      await loginUI(page, business.owner);
      await page.goto('/dashboard/reports/sales/by-seller', { waitUntil: 'networkidle' });
      const label = page.locator('.recharts-cartesian-axis-tick-label foreignObject span').filter({ hasText: HUGE_NAME });
      await expect(label).toBeVisible();
      await expect
        .poll(() =>
          label.evaluate((span) => {
            const text = span.getBoundingClientRect();
            const row = span.closest('foreignObject')?.getBoundingClientRect();
            return {
              lineas: Math.round(span.clientHeight / parseFloat(getComputedStyle(span).lineHeight)),
              limite: Number(getComputedStyle(span).webkitLineClamp),
              recortado: span.scrollHeight > span.clientHeight,
              entero: !!row && text.top >= row.top - 1 && text.bottom <= row.bottom + 1,
            };
          }),
        )
        .toEqual({ lineas: lines, limite: lines, recortado: true, entero: true });
    } finally {
      await db.seller.updateMany({ where, data: { name: SELLER_NAME } });
    }
  });
}

test('P0 flujo de caja a 360 px: el círculo de un método con nombre largo no se aplasta', async ({ page }) => {
  if (!business) throw new Error('falta el negocio de la prueba');
  const where = { organizationId: business.organizationId, type: 'TRANSFER' as const };
  const { name } = await db.paymentMethod.findFirstOrThrow({ where });
  await db.paymentMethod.updateMany({ where, data: { name: CATEGORIES[0] } });
  try {
    await page.setViewportSize({ width: 360, height: 900 });
    await loginUI(page, business.owner);
    await page.goto('/dashboard/reports/financial/cash-flow', { waitUntil: 'networkidle' });
    const row = page.locator('main main span.font-medium').filter({ hasText: CATEGORIES[0] });
    await expect(row).toBeVisible();
    const dot = await row.locator('xpath=preceding-sibling::div[1]').boundingBox();
    expect(dot && { width: Math.round(dot.width), height: Math.round(dot.height) }).toEqual({ width: 16, height: 16 });
  } finally {
    await db.paymentMethod.updateMany({ where, data: { name } });
  }
});
