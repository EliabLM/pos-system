import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
globalThis.__apiCalls = calls;
globalThis.__apiAnswer = () => ({ data: { id: 'venta-1' }, response: new Response(null, { status: 201 }) });

const hooks = await loadWithMocks('src/hooks/useSales.ts', {
  '@tanstack/react-query': `
    export const keepPreviousData = (data) => data;
    export const useInfiniteQuery = (options) => options;
    export const useQuery = (options) => options;
    export const useQueryClient = () => globalThis.__queryClient;
  `,
  '@/hooks/useIdempotentMutation': `
    export const useIdempotentMutation = (send, options) => ({
      ...options,
      mutationFn: (input) => send(input, 'clave-' + JSON.stringify(options.keyOf ? options.keyOf(input) : input)),
    });
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a', role: 'OWNER', storeId: null } });`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      return globalThis.__apiAnswer();
    };
    export const api = { GET: record('GET'), POST: record('POST') };
  `,
});

const STORE = '11111111-1111-4111-8111-111111111111';
const SELLER = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';
const newSale = {
  saleData: { storeId: STORE, sellerId: SELLER, status: 'PAID' },
  saleItems: [{ productId: PRODUCT, quantity: 1 }],
  salePayments: [{ paymentMethodId: 'm1', amount: 2500, reference: null, notes: null, paymentDate: new Date() }],
};

const withClient = async (run) => {
  const client = new QueryClient();
  globalThis.__queryClient = client;
  const requested = [];
  client.invalidateQueries = async (filters) => {
    requested.push(filters.queryKey);
  };
  calls.length = 0;
  await run();
  return requested;
};

test('vender llama a la API con su clave de idempotencia y vuelve a pedir ventas y productos', async () => {
  const requested = await withClient(async () => {
    const mutation = hooks.useCreateSale();
    await mutation.onSuccess(await mutation.mutationFn(newSale), newSale);
  });
  const [sent] = calls;
  assert.equal(sent.method, 'POST');
  assert.equal(sent.path, '/api/v1/sales');
  assert.match(sent.init.params.header['Idempotency-Key'], /^clave-/);
  assert.deepEqual(sent.init.body.payments, [{ paymentMethodId: 'm1', amount: 2500, reference: null }]);
  assert.deepEqual(requested, [['sales', 'org-a'], ['products', 'org-a']]);
});

test('sin stock, vender falla con lo que falta y vuelve a pedir los productos', async () => {
  const shortages = [{ productId: PRODUCT, productName: 'Arroz', requested: 3, available: 1 }];
  globalThis.__apiAnswer = () => ({
    error: { type: 'x', title: 'x', status: 409, detail: 'No hay stock suficiente', shortages },
    response: new Response(null, { status: 409 }),
  });
  let failure;
  const requested = await withClient(async () => {
    const mutation = hooks.useCreateSale();
    failure = await mutation.mutationFn(newSale).catch((error) => error);
    await mutation.onError(failure);
  });
  assert.ok(failure instanceof hooks.SaleStockError);
  assert.deepEqual(failure.shortages, shortages);
  assert.deepEqual(requested, [['products', 'org-a']]);
});

test('anular llama a la API con el motivo y su clave, y vuelve a pedir la venta, la lista y los productos', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'venta-1' }, response: new Response(null, { status: 200 }) });
  const variables = { saleId: 'venta-1', reason: 'Cliente devolvió' };
  const requested = await withClient(async () => {
    const mutation = hooks.useCancelSale();
    await mutation.onSuccess(await mutation.mutationFn(variables), variables);
  });
  const [sent] = calls;
  assert.equal(sent.path, '/api/v1/sales/{id}/cancel');
  assert.equal(sent.init.params.path.id, 'venta-1');
  assert.match(sent.init.params.header['Idempotency-Key'], /^clave-/);
  assert.deepEqual(sent.init.body, { reason: 'Cliente devolvió' });
  assert.deepEqual(requested, [['sales', 'org-a'], ['sale', 'venta-1'], ['products', 'org-a']]);
});

test('la lista pide a la API la página con los filtros y conserva su queryKey', async () => {
  globalThis.__apiAnswer = () => ({
    data: {
      data: [{ id: 'venta-1' }],
      pageInfo: { nextCursor: 'c-2' },
      overdue: { total: 7_000, salesCount: 1, customersCount: 1, withoutCustomerCount: 0 },
    },
    response: new Response(null, { status: 200 }),
  });
  const filters = { status: 'PENDING', dateFrom: '2026-12-01' };
  const query = hooks.useSales(filters);
  assert.deepEqual(query.queryKey, ['sales', 'org-a', 'OWNER', null, filters]);
  calls.length = 0;
  const page = await query.queryFn({ pageParam: 'c-1' });
  assert.deepEqual(page, {
    sales: [{ id: 'venta-1' }],
    nextCursor: 'c-2',
    overdue: { total: 7_000, salesCount: 1, customersCount: 1, withoutCustomerCount: 0 },
  });
  assert.equal(calls[0].path, '/api/v1/sales');
  assert.deepEqual(calls[0].init.params.query, { status: 'CREDIT', from: '2026-12-01', cursor: 'c-1', limit: 50 });
  assert.equal(query.getNextPageParam(page), 'c-2');
});

test('el detalle pide la venta a la API', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'venta-1' }, response: new Response(null, { status: 200 }) });
  const query = hooks.useSaleById('venta-1');
  assert.deepEqual(query.queryKey, ['sale', 'venta-1']);
  calls.length = 0;
  assert.deepEqual(await query.queryFn(), { id: 'venta-1' });
  assert.equal(calls[0].path, '/api/v1/sales/{id}');
  assert.equal(calls[0].init.params.path.id, 'venta-1');
});

test('un doble clic en vender lleva la misma clave aunque cada clic arme otra hora de pago', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'venta-1' }, response: new Response(null, { status: 201 }) });
  await withClient(async () => {
    const mutation = hooks.useCreateSale();
    const clicked = (at) => ({ ...newSale, salePayments: [{ ...newSale.salePayments[0], paymentDate: new Date(at) }] });
    await mutation.mutationFn(clicked('2026-12-21T15:00:00.000Z'));
    await mutation.mutationFn(clicked('2026-12-21T15:00:00.123Z'));
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.params.header['Idempotency-Key'], calls[1].init.params.header['Idempotency-Key']);
  assert.deepEqual(calls[0].init.body, calls[1].init.body);
});
