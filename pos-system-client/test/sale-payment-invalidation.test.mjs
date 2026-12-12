import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const hooks = await loadWithMocks('src/hooks/useSalePayments.ts', {
  '@tanstack/react-query': `
    export const useMutation = (options) => options;
    export const useQueryClient = () => globalThis.__queryClient;
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a' } });`,
  '@/actions/sale-payment': `
    export const addSalePayment = async () => ({ status: 201, data: { saleId: 'venta-1' } });
    export const updateSalePayment = async () => ({ status: 200, data: { saleId: 'venta-1' } });
    export const deleteSalePayment = async () => ({ status: 200, data: { saleId: 'venta-1' } });
  `,
});

const saleList = ['sales', 'org-a', 'OWNER', null, undefined, false];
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
  mutation.onSuccess(await mutation.mutationFn(variables), variables);
  const invalidated = cached.filter((key) => client.getQueryState(key).isInvalidated);
  client.clear();
  return { invalidated, requested };
};

for (const [name, useHook, variables] of [
  ['registrar', hooks.useAddSalePayment, { saleId: 'venta-1', paymentData: {} }],
  ['modificar', hooks.useUpdateSalePayment, { paymentId: 'abono-1', updateData: {} }],
  ['eliminar', hooks.useDeleteSalePayment, { paymentId: 'abono-1' }],
]) {
  test(`${name} un abono vuelve a pedir solo esa venta y la lista de ventas`, async () => {
    const { invalidated, requested } = await invalidatedAfter(useHook, variables);
    assert.deepEqual(invalidated, [['sale', 'venta-1'], saleList]);
    assert.deepEqual(requested, [['sale', 'venta-1'], ['sales', 'org-a']]);
  });
}
