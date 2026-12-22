import { test, expect, type Page } from '@playwright/test';
import { OWNER, ADMIN, loginUI } from './fixtures/auth';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const keyOf = (url: string): string => new URL(url).pathname.replace('/api/v1/images/', '');

async function fillProduct(page: Page, name: string, sku: string): Promise<void> {
  await page.getByRole('button', { name: 'Crear nuevo producto' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByPlaceholder('SKU')).toBeVisible();
  await expect(async () => {
    await sheet.getByRole('textbox').first().fill(name);
    await sheet.getByPlaceholder('SKU').fill(sku);
    await sheet.getByPlaceholder('$0').nth(0).fill('');
    await sheet.getByPlaceholder('$0').nth(0).pressSequentially('1000');
    await sheet.getByPlaceholder('$0').nth(1).fill('');
    await sheet.getByPlaceholder('$0').nth(1).pressSequentially('2000');
    await sheet.getByPlaceholder('Stock mínimo').fill('1');
    await sheet.getByPlaceholder('Stock actual').fill('5');
    await page.waitForTimeout(500);
    await expect(sheet.getByRole('textbox').first()).toHaveValue(name);
  }).toPass({ timeout: 30_000 });
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG });
}

async function removeProducts(page: Page, search: string): Promise<void> {
  const list = await page.request.get('/api/v1/products', { params: { search, status: 'all' } });
  const { data } = (await list.json()) as { data: { id: string }[] };
  for (const product of data) await page.request.delete(`/api/v1/products/${product.id}`);
}

test.setTimeout(150_000);

for (const viewport of [
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'celular', width: 390, height: 844 },
]) {
  test(`P0 imágenes: a ${viewport.width} px el propietario sube la foto de un producto por la API y se sigue viendo por el enlace guardado`, async ({ page }) => {
    const name = `Foto E2E ${viewport.name} ${Date.now()}`;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await loginUI(page, OWNER);
    await page.goto('/dashboard/products');

    try {
      await fillProduct(page, name, `IMG-${viewport.name}-${Date.now()}`);
      const upload = page.waitForResponse((res) => res.url().endsWith('/api/v1/images') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      const uploaded = await upload;
      expect(uploaded.status()).toBe(201);
      const { key, url } = (await uploaded.json()) as { key: string; url: string };
      expect(keyOf(url)).toBe(key);
      await expect(page.getByText('Producto creado exitosamente')).toBeVisible({ timeout: 30_000 });

      const saved = await page.request.get(`/api/images/${key}`);
      expect(saved.status()).toBe(200);
      expect(saved.headers()['content-type']).toBe('image/webp');
      const cached = await page.request.get(`/api/images/${key}`, { headers: { 'if-none-match': saved.headers().etag } });
      expect(cached.status()).toBe(304);
    } finally {
      await removeProducts(page, name);
    }
  });
}

test('P0 imágenes: si el producto no se guarda, la foto recién subida se descarta y no queda guardada', async ({ page }) => {
  const stamp = Date.now();
  const sku = `IMG-DUP-${stamp}`;
  const first = `Foto E2E original ${stamp}`;
  const second = `Foto E2E repetido ${stamp}`;
  await loginUI(page, OWNER);
  await page.goto('/dashboard/products');

  try {
    await fillProduct(page, first, sku);
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Producto creado exitosamente')).toBeVisible({ timeout: 30_000 });

    await fillProduct(page, second, sku);
    const upload = page.waitForResponse((res) => res.url().endsWith('/api/v1/images') && res.request().method() === 'POST');
    const discard = page.waitForResponse((res) => res.url().includes('/api/v1/images/') && res.request().method() === 'DELETE');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    const { key } = (await (await upload).json()) as { key: string };
    expect((await discard).status()).toBe(204);
    await expect(page.getByText('Ya existe un producto con ese SKU en la organización')).toBeVisible({ timeout: 30_000 });

    expect((await page.request.get(`/api/images/${key}`)).status()).toBe(404);
  } finally {
    await removeProducts(page, `Foto E2E`);
  }
});

test('P0 imágenes: el administrador no sube fotos por la API', async ({ page }) => {
  await loginUI(page, ADMIN);

  const res = await page.request.post('/api/v1/images', { multipart: { file: { name: 'foto.png', mimeType: 'image/png', buffer: PNG } } });
  const discard = await page.request.delete('/api/v1/images/org/products/x.webp');

  expect(res.status()).toBe(403);
  expect(discard.status()).toBe(403);
});
