import { test, expect, type Page } from '@playwright/test';
import { OWNER, loginUI } from './fixtures/auth';

async function deleteProductA(page: Page): Promise<void> {
  await page.goto('/dashboard/products');
  const row = page.locator('tr', { hasText: 'Producto A' }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /menú de acciones/i }).click();
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();
  await page.getByRole('button', { name: 'Sí, eliminar' }).click();
}

for (const viewport of [
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'celular', width: 390, height: 844 },
]) {
  test(`P0 productos: a ${viewport.width} px eliminar un producto con compras avisa por qué y lo deja en la lista`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await loginUI(page, OWNER);
    await deleteProductA(page);

    const aviso = page.getByRole('dialog', { name: 'No se puede eliminar el producto' });
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText('tiene 2 compras o ventas');
    await expect(aviso).toContainText('desactivarlo');
    await expect(page.getByText('Producto eliminado exitosamente')).toHaveCount(0);

    const frame = await aviso.boundingBox();
    if (!frame) throw new Error('El aviso no está visible');
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(viewport.width);
    expect(await aviso.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);

    await aviso.getByRole('button', { name: 'Entendido' }).click();
    await expect(aviso).toBeHidden();
    await expect(page.locator('tr', { hasText: 'Producto A' }).first()).toBeVisible();
  });
}
