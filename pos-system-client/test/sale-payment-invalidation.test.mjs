import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
const answer = () => ({
  data: { id: 'venta-1' },
  response: new Response(null, { status: 200 }),
});

const hooks = await loadWithMocks('src/hooks/useSalePayments.ts', {
  '@tanstack/react-query': `
    export const useQueryClient = () => globalThis.__queryClient;
  `,
  '@/hooks/useIdempotentMutation': `
    export const useIdempotentMutation = (send, options) => ({ ...options, mutationFn: (input) => send(input, 'clave-1') });
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a' } });`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      return globalThis.__apiAnswer();
    };
    export const api = { POST: record('POST'), PATCH: record('PATCH'), DELETE: record('DELETE') };
  `,
});
globalThis.__apiCalls = calls;
globalThis.__apiAnswer = answer;

const saleList = ['sales', 'org-a', 'OWNER', null, undefined];
const cached = [['sale', 'venta-1'], ['sale', 'venta-2'], saleList];

const invalidatedAfter = async (hook, variables) => {
  const client = new QueryClient();
  globalThis.__queryClient = client;
  for (const key of cached) client.setQueryData(key, {});
  const requested = [];
  const invalidate = client.invalidateQueries.bind(client);
  client.invalidateQueries = (filters) => {
    requested.push(filters.queryKey);
    return invalidate(filters);
  };
  const mutation = hook();
  calls.length = 0;
  await mutation.onSuccess(await mutation.mutationFn(variables), variables);
  const invalidated = cached.filter((key) => client.getQueryState(key).isInvalidated);
  client.clear();
  return { invalidated, requested, sent: calls[0] };
};

for (const [name, useHook, variables, method, path, body] of [
  [
    'registrar',
    hooks.useAddSalePayment,
    { saleId: 'venta-1', paymentData: { paymentMethodId: 'm1', amount: 2000, reference: null, notes: 'Abono' } },
    'POST',
    '/api/v1/sales/{id}/payments',
    { paymentMethodId: 'm1', amount: 2000, reference: null, notes: 'Abono' },
  ],
  [
    'modificar',
    hooks.useUpdateSalePayment,
    { saleId: 'venta-1', paymentId: 'abono-1', updateData: { amount: 1000, reference: 'R-1', notes: null } },
    'PATCH',
    '/api/v1/sales/{id}/payments/{paymentId}',
    { amount: 1000, reference: 'R-1', notes: null },
  ],
  ['eliminar', hooks.useDeleteSalePayment, { saleId: 'venta-1', paymentId: 'abono-1' }, 'DELETE', '/api/v1/sales/{id}/payments/{paymentId}', undefined],
]) {
  test(`${name} un abono llama a la API con su clave de idempotencia`, async () => {
    const { sent } = await invalidatedAfter(useHook, variables);
    assert.equal(sent.method, method);
    assert.equal(sent.path, path);
    assert.equal(sent.init.params.header['Idempotency-Key'], 'clave-1');
    assert.equal(sent.init.params.path.id, 'venta-1');
    assert.deepEqual(sent.init.body, body);
  });

  test(`${name} un abono vuelve a pedir solo esa venta y la lista de ventas`, async () => {
    const { invalidated, requested } = await invalidatedAfter(useHook, variables);
    assert.deepEqual(invalidated, [['sale', 'venta-1'], saleList]);
    assert.deepEqual(requested, [['sale', 'venta-1'], ['sales', 'org-a']]);
  });
}

test('un rechazo de la API se ve con su mensaje en español', async () => {
  globalThis.__apiAnswer = () => ({
    error: { type: 'x', title: 'x', status: 422, detail: 'El abono supera el saldo por cobrar' },
    response: new Response(null, { status: 422 }),
  });
  const mutation = hooks.useAddSalePayment();
  await assert.rejects(
    mutation.mutationFn({ saleId: 'venta-1', paymentData: { paymentMethodId: 'm1', amount: 1 } }),
    { message: 'El abono supera el saldo por cobrar' },
  );
  globalThis.__apiAnswer = answer;
});
