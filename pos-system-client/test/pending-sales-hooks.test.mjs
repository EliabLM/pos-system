import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
const toasts = [];
globalThis.__apiCalls = calls;
globalThis.__toasts = toasts;
globalThis.__apiAnswer = () => ({ data: {}, response: new Response(null, { status: 200 }) });

const hooks = await loadWithMocks('src/hooks/usePendingSales.ts', {
  '@tanstack/react-query': `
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
  sonner: `export const toast = { success: (m) => globalThis.__toasts.push(['ok', m]), error: (m) => globalThis.__toasts.push(['error', m]) };`,
  '@/lib/refresh': `export const liveQuery = () => ({ refetchInterval: 1000 });`,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a', role: 'OWNER', storeId: null } });`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      return globalThis.__apiAnswer(path);
    };
    export const api = { GET: record('GET'), POST: record('POST') };
  `,
});

const STORE = '11111111-1111-4111-8111-111111111111';
const SELLER = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';

const withClient = async (run) => {
  const client = new QueryClient();
  globalThis.__queryClient = client;
  const requested = [];
  client.invalidateQueries = async (filters) => {
    requested.push(filters?.queryKey ?? 'todo');
  };
  calls.length = 0;
  toasts.length = 0;
  await run();
  return requested;
};

test('enviar para aprobación manda la venta sin fecha, con su clave, y vuelve a pedir las pendientes', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'p1' }, response: new Response(null, { status: 201 }) });
  const requested = await withClient(async () => {
    const mutation = hooks.useRequestSaleApproval();
    await mutation.mutationFn({
      saleData: { storeId: STORE, sellerId: SELLER, status: 'PAID', saleDate: new Date() },
      saleItems: [{ productId: PRODUCT, quantity: 3 }],
    });
    await mutation.onSettled();
  });
  const [sent] = calls;
  assert.equal(sent.path, '/api/v1/pending-sales');
  assert.match(sent.init.params.header['Idempotency-Key'], /^clave-/);
  assert.equal('saleDate' in sent.init.body, false);
  assert.deepEqual(requested, [['pending-sales']]);
});

test('Ventas por aprobar pide solo las pendientes y su contador, con las mismas queryKey', async () => {
  globalThis.__apiAnswer = () => ({ data: { data: [{ id: 'p1' }], pageInfo: { nextCursor: null } }, response: new Response(null, { status: 200 }) });
  calls.length = 0;
  const list = hooks.useSalesToApprove();
  assert.deepEqual(list.queryKey, ['pending-sales', 'to-approve', 'org-a']);
  assert.deepEqual(await list.queryFn(), [{ id: 'p1' }]);
  assert.deepEqual(calls[0].init.params.query, { status: 'PENDING', limit: 50 });

  globalThis.__apiAnswer = () => ({ data: { pending: 4 }, response: new Response(null, { status: 200 }) });
  const count = hooks.useSalesToApproveCount();
  assert.deepEqual(count.queryKey, ['pending-sales', 'count', 'org-a']);
  assert.equal(await count.queryFn(), 4);
});

test('aprobar y rechazar llaman a su ruta con su clave y avisan con el mismo texto de hoy', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'p1' }, response: new Response(null, { status: 200 }) });
  const requested = await withClient(async () => {
    const mutation = hooks.useDecidePendingSale();
    mutation.onSuccess(await mutation.mutationFn({ id: 'p1', decision: 'approve' }));
    mutation.onSuccess(await mutation.mutationFn({ id: 'p2', decision: 'reject' }));
    await mutation.onSettled();
  });
  assert.deepEqual(calls.map((call) => call.path), [
    '/api/v1/pending-sales/{id}/approve',
    '/api/v1/pending-sales/{id}/reject',
  ]);
  assert.match(calls[0].init.params.header['Idempotency-Key'], /^clave-/);
  assert.deepEqual(toasts, [['ok', 'Venta aprobada y registrada'], ['ok', 'Venta rechazada']]);
  assert.deepEqual(requested, ['todo']);
});

test('retirar la solicitud avisa que la venta quedó cancelada y muestra el error de la API si falla', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'p1' }, response: new Response(null, { status: 200 }) });
  await withClient(async () => {
    const mutation = hooks.useWithdrawPendingSale();
    await mutation.mutationFn('p1');
    mutation.onSuccess();
    mutation.onError(new Error('La venta ya no está pendiente'));
  });
  assert.equal(calls[0].path, '/api/v1/pending-sales/{id}/withdraw');
  assert.deepEqual(toasts, [['ok', 'Solicitud retirada: la venta quedó cancelada'], ['error', 'La venta ya no está pendiente']]);
});
