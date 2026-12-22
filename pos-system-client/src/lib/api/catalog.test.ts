import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClientError } from '@pos/api-client';
import {
  callCatalogApi,
  fetchAllPages,
  toCreateProductRequest,
  toProductQuery,
  toStatusQuery,
  toUpdateProductRequest,
  toWebProduct,
} from './catalog';

const apiProduct = {
  id: 'p1',
  name: 'Arroz',
  sku: 'ARZ',
  barcode: null,
  salePrice: 2400,
  costPrice: 1800,
  lossPerUnit: null,
  currentStock: 3,
  minStock: 5,
  isActive: true,
  imageUrl: 'https://api.pos.test/api/images/org/products/arroz.webp',
  description: null,
  categoryId: null,
  brandId: null,
  unitMeasureId: null,
  category: null,
  brand: null,
  unitMeasure: null,
  alcoholGrade: null,
  volume: null,
  size: null,
  color: null,
  model: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

test('un producto de la API llega a la pantalla con su foto por el reenvío y sus fechas como fechas', () => {
  const product = toWebProduct(apiProduct);
  assert.equal(product.image, '/api/images/org/products/arroz.webp');
  assert.ok(product.createdAt instanceof Date);
  assert.equal(product.updatedAt.toISOString(), '2026-12-02T10:00:00.000Z');
  assert.equal(product.costPrice, 1800);
  assert.equal('imageUrl' in product, false);
});

test('un producto sin foto ni costo (administrador) se queda sin ellos', () => {
  const admin: Partial<typeof apiProduct> = { ...apiProduct };
  delete admin.costPrice;
  const product = toWebProduct({ ...(admin as typeof apiProduct), imageUrl: null });
  assert.equal(product.image, null);
  assert.equal('costPrice' in product, false);
});

test('los filtros de la pantalla se traducen a los de la API', () => {
  assert.deepEqual(toProductQuery({ isActive: true, search: 'arroz', categoryId: 'c', brandId: 'b', belowCost: true }, 'x'), {
    status: 'active',
    search: 'arroz',
    categoryId: 'c',
    brandId: 'b',
    belowCost: 'true',
    cursor: 'x',
    limit: 100,
  });
  assert.deepEqual(toProductQuery({ isActive: false }, undefined), { status: 'inactive', limit: 100 });
  assert.deepEqual(toProductQuery(undefined, undefined), { status: 'all', limit: 100 });
  assert.equal(toStatusQuery(undefined), 'all');
  assert.equal(toStatusQuery(true), 'active');
});

test('crear un producto manda la clave de la foto que subió la web, no su ruta', () => {
  const request = toCreateProductRequest({
    name: 'Arroz',
    image: '/api/images/org/products/arroz.webp',
    costPrice: 1800,
    salePrice: 2400,
    minStock: 2,
    currentStock: 9,
    categoryId: null,
    isActive: true,
  });
  assert.equal(request.imageKey, 'org/products/arroz.webp');
  assert.equal('image' in request, false);
  assert.equal(request.currentStock, 9);
  assert.equal(toCreateProductRequest({ name: 'A', image: null, costPrice: 1, salePrice: 2 }).imageKey, undefined);
  assert.equal(toCreateProductRequest({ name: 'A', image: '', costPrice: 1, salePrice: 2 }).imageKey, undefined);
});

test('editar un producto conserva, cambia o quita la foto según lo que mande la pantalla', () => {
  assert.equal(toUpdateProductRequest({ image: '/api/images/k.webp' }).imageKey, 'k.webp');
  assert.equal(toUpdateProductRequest({ image: null }).imageKey, null);
  assert.equal(toUpdateProductRequest({ image: '' }).imageKey, null);
  assert.equal('imageKey' in toUpdateProductRequest({ name: 'Solo nombre' }), false);
  assert.deepEqual(toUpdateProductRequest({ isActive: false }), { isActive: false });
});

test('recorre todas las páginas siguiendo el cursor', async () => {
  const cursors: (string | undefined)[] = [];
  const pages = [
    { data: [1, 2], pageInfo: { nextCursor: 'a' } },
    { data: [3], pageInfo: { nextCursor: null } },
  ];
  const all = await fetchAllPages(async (cursor) => {
    cursors.push(cursor);
    return pages[cursors.length - 1]!;
  });
  assert.deepEqual(all, [1, 2, 3]);
  assert.deepEqual(cursors, [undefined, 'a']);
});

test('el aviso de un error de la API es el de la API y el de cualquier otro es el genérico', async () => {
  const refused = new Response(null, { status: 409 });
  const problem = { type: 'about:blank', title: 'x', status: 409, detail: 'Ya existe un producto con ese SKU' };
  await assert.rejects(callCatalogApi(Promise.resolve({ error: problem, response: refused })), (error: unknown) => {
    assert.ok(error instanceof ApiClientError);
    assert.equal(error.message, 'Ya existe un producto con ese SKU');
    return true;
  });
  await assert.rejects(callCatalogApi(Promise.reject(new TypeError('fetch failed'))), {
    message: 'Ha ocurrido un error inesperado, intente nuevamente o consulte con soporte.',
  });
  assert.deepEqual(await callCatalogApi(Promise.resolve({ data: { id: '1' }, response: new Response(null, { status: 200 }) })), { id: '1' });
});
