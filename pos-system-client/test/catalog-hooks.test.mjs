import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
globalThis.__apiCalls = calls;
globalThis.__apiAnswers = [];

const mocks = {
  '@tanstack/react-query': `
    export const keepPreviousData = (data) => data;
    export const useQuery = (options) => options;
    export const useMutation = (options) => options;
    export const useQueryClient = () => globalThis.__queryClient;
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a', role: 'OWNER', storeId: null } });`,
  '@/lib/refresh': `export const liveQuery = () => ({});`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      return globalThis.__apiAnswers.length > 1 ? globalThis.__apiAnswers.shift() : globalThis.__apiAnswers[0];
    };
    export const api = { GET: record('GET'), POST: record('POST'), PATCH: record('PATCH'), DELETE: record('DELETE') };
  `,
};

const products = await loadWithMocks('src/hooks/useProducts.ts', mocks);
const categories = await loadWithMocks('src/hooks/useCategories.ts', mocks);
const paymentMethods = await loadWithMocks('src/hooks/usePaymentMethods.ts', mocks);

const ok = (data, status = 200) => ({ data, response: new Response(null, { status }) });
const answer = (...responses) => {
  calls.length = 0;
  globalThis.__apiAnswers = responses;
};

const apiProduct = (fields) => ({
  id: 'p1',
  name: 'Arroz',
  sku: null,
  barcode: null,
  salePrice: 2400,
  costPrice: 1800,
  currentStock: 3,
  minStock: 1,
  isActive: true,
  imageUrl: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...fields,
});

const withClient = async (run) => {
  const client = new QueryClient();
  globalThis.__queryClient = client;
  const requested = [];
  client.invalidateQueries = async (filters) => {
    requested.push(filters.queryKey);
  };
  await run();
  return requested;
};

test('la lista de productos conserva su queryKey, recorre las páginas y deja primero el más nuevo', async () => {
  answer(
    ok({ data: [apiProduct({ id: 'viejo' })], pageInfo: { nextCursor: 'c-2' } }),
    ok({ data: [apiProduct({ id: 'nuevo', createdAt: '2026-12-10T10:00:00.000Z' })], pageInfo: { nextCursor: null } }),
  );
  const filters = { isActive: true, search: 'arroz' };
  const query = products.useProducts(filters);
  assert.deepEqual(query.queryKey, ['products', 'org-a', filters, false]);
  const list = await query.queryFn();
  assert.deepEqual(list.map((product) => product.id), ['nuevo', 'viejo']);
  assert.deepEqual(calls.map((call) => call.init.params.query.cursor), [undefined, 'c-2']);
  assert.equal(calls[0].init.params.query.status, 'active');
  assert.equal(calls[0].init.params.query.search, 'arroz');
});

test('con precio bajo el costo la lista conserva el orden de la API', async () => {
  answer(
    ok({
      data: [apiProduct({ id: 'pierde-mas', createdAt: '2026-12-01T10:00:00.000Z' }), apiProduct({ id: 'pierde-menos', createdAt: '2026-12-09T10:00:00.000Z' })],
      pageInfo: { nextCursor: null },
    }),
  );
  const list = await products.useProducts({ belowCost: true }).queryFn();
  assert.deepEqual(list.map((product) => product.id), ['pierde-mas', 'pierde-menos']);
  assert.equal(calls[0].init.params.query.belowCost, 'true');
});

test('el detalle trae el producto y sus últimos movimientos', async () => {
  answer(
    ok(apiProduct({ imageUrl: 'https://api.test/api/images/k.webp' })),
    ok({ data: [{ id: 'm1', type: 'IN', quantity: 4, reason: null, createdAt: '2026-12-02T10:00:00.000Z' }] }),
  );
  const query = products.useProductById('p1');
  assert.deepEqual(query.queryKey, ['product', 'p1']);
  const product = await query.queryFn();
  assert.equal(product.image, '/api/images/k.webp');
  assert.equal(product.stockMovements[0].createdAt.toISOString(), '2026-12-02T10:00:00.000Z');
  assert.deepEqual(calls.map((call) => call.path), ['/api/v1/products/{id}', '/api/v1/stock-movements']);
  assert.deepEqual(calls[1].init.params.query, { productId: 'p1', limit: 5 });
});

test('crear, editar y eliminar un producto llaman a la API y vuelven a pedir lo mismo que antes', async () => {
  answer(ok(apiProduct(), 201));
  const created = await withClient(async () => {
    const mutation = products.useCreateProduct();
    await mutation.onSuccess(await mutation.mutationFn({ name: 'Arroz', image: '/api/images/k.webp', costPrice: 1, salePrice: 2 }));
  });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].init.body.imageKey, 'k.webp');
  assert.deepEqual(created, [['products', 'org-a']]);

  answer(ok(apiProduct()));
  const updated = await withClient(async () => {
    const mutation = products.useUpdateProduct();
    const variables = { productId: 'p1', updateData: { isActive: false } };
    await mutation.onSuccess(await mutation.mutationFn(variables), variables);
  });
  assert.equal(calls[0].method, 'PATCH');
  assert.equal(calls[0].init.params.path.id, 'p1');
  assert.deepEqual(calls[0].init.body, { isActive: false });
  assert.deepEqual(updated, [['products', 'org-a'], ['product', 'p1']]);

  answer(ok(undefined, 204));
  const removed = await withClient(async () => {
    const mutation = products.useSoftDeleteProduct();
    const variables = { productId: 'p1' };
    await mutation.mutationFn(variables);
    await mutation.onSettled(undefined, undefined, variables);
  });
  assert.equal(calls[0].method, 'DELETE');
  assert.deepEqual(removed, [['products', 'org-a'], ['product', 'p1']]);
});

test('un rechazo de la API llega con su aviso en español', async () => {
  answer({
    error: { type: 'x', title: 'x', status: 409, detail: 'Ya existe un producto con ese SKU' },
    response: new Response(null, { status: 409 }),
  });
  await assert.rejects(products.useCreateProduct().mutationFn({ name: 'A', costPrice: 1, salePrice: 2 }), {
    message: 'Ya existe un producto con ese SKU',
  });
});

test('las categorías conservan su queryKey, piden el estado a la API y vuelven a pedirse al escribir', async () => {
  answer(ok({ data: [{ id: 'c1', name: 'Despensa', description: null, isActive: true }], pageInfo: { nextCursor: null } }));
  const query = categories.useCategories(true);
  assert.deepEqual(query.queryKey, ['categories', 'org-a', true]);
  assert.equal((await query.queryFn()).length, 1);
  assert.equal(calls[0].init.params.query.status, 'active');

  answer(ok({ id: 'c1' }));
  const requested = await withClient(async () => {
    const mutation = categories.useSoftDeleteCategory();
    await mutation.mutationFn({ categoryId: 'c1' });
    await mutation.onSuccess();
  });
  assert.equal(calls[0].path, '/api/v1/categories/{id}');
  assert.deepEqual(requested, [['categories', 'org-a']]);
});

test('un medio de pago nuevo va a la API con su tipo', async () => {
  answer(ok({ id: 'm1', name: 'Efectivo', type: 'CASH', isActive: true }, 201));
  await paymentMethods.useCreatePaymentMethod().mutationFn({ name: 'Efectivo', type: 'CASH', isActive: true });
  assert.equal(calls[0].path, '/api/v1/payment-methods');
  assert.deepEqual(calls[0].init.body, { name: 'Efectivo', type: 'CASH', isActive: true });
});
