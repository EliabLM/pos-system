import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
globalThis.__apiCalls = calls;
globalThis.__apiAnswers = [];
globalThis.__invalidated = [];

const mocks = {
  '@tanstack/react-query': `
    export const keepPreviousData = (data) => data;
    export const useQuery = (options) => options;
    export const useMutation = (options) => options;
    export const useQueryClient = () => ({
      invalidateQueries: (filters) => globalThis.__invalidated.push(filters.queryKey),
    });
  `,
  '@/hooks/useIdempotentMutation': `
    export const useIdempotentMutation = (send, options) => ({
      ...options,
      mutationFn: (input) => send(input, 'clave-1'),
    });
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a', role: 'OWNER' } });`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      const answer = globalThis.__apiAnswers.shift();
      return { data: answer, response: new Response(null, { status: 200 }) };
    };
    export const api = { GET: record('GET'), POST: record('POST'), PATCH: record('PATCH'), DELETE: record('DELETE') };
  `,
};

const customerHooks = await loadWithMocks('src/hooks/useCustomers.ts', mocks);
const supplierHooks = await loadWithMocks('src/hooks/useSuppliers.ts', mocks);

const answer = (...bodies) => {
  calls.length = 0;
  globalThis.__invalidated.length = 0;
  globalThis.__apiAnswers = [...bodies];
};
const customer = (id, createdAt, extra = {}) => ({ id, firstName: id, lastName: 'X', createdAt, ...extra });

test('la lista de clientes pide todas las páginas con sus filtros y deja primero al más nuevo', async () => {
  answer(
    { data: [customer('a', '2026-01-01T00:00:00.000Z')], pageInfo: { nextCursor: 'c2' } },
    { data: [customer('b', '2026-03-01T00:00:00.000Z')], pageInfo: { nextCursor: null } },
  );
  const query = customerHooks.useAllCustomers({ search: 'ana', isActive: false, city: 'Cali', department: 'Valle' });

  assert.deepEqual(query.queryKey, [
    'customers',
    'org-a',
    { search: 'ana', isActive: false, city: 'Cali', department: 'Valle' },
    false,
    undefined,
  ]);
  const result = await query.queryFn();

  assert.deepEqual(result.customers.map((item) => item.id), ['b', 'a']);
  assert.equal(result.total, 2);
  assert.deepEqual(calls.map((call) => call.init.params.query), [
    { search: 'ana', status: 'inactive', city: 'Cali', department: 'Valle', limit: 100 },
    { search: 'ana', status: 'inactive', city: 'Cali', department: 'Valle', limit: 100, cursor: 'c2' },
  ]);
  assert.equal(calls[0].path, '/api/v1/customers');
});

test('sin filtro de estado la lista pide todos', async () => {
  answer({ data: [], pageInfo: { nextCursor: null } });
  await customerHooks.useAllCustomers({}).queryFn();

  assert.equal(calls[0].init.params.query.status, 'all');
});

test('los clientes activos con página piden solo esa página', async () => {
  answer({ data: [customer('a', '2026-01-01T00:00:00.000Z')], pageInfo: { nextCursor: 'mas' } });
  const result = await customerHooks.useActiveCustomers({ search: 'ana' }, { page: 1, limit: 15 }).queryFn();

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].init.params.query, { search: 'ana', status: 'active', limit: 15 });
  assert.equal(result.customers.length, 1);
});

test('crear un cliente manda su clave de idempotencia y vuelve a pedir la lista', async () => {
  answer({ id: 'nuevo' });
  const mutation = customerHooks.useCreateCustomer();
  const data = await mutation.mutationFn({ customerData: { firstName: 'Ana', lastName: 'Ruiz', email: null, isActive: true } });
  await mutation.onSuccess(data);

  assert.equal(data.id, 'nuevo');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/api/v1/customers');
  assert.deepEqual(calls[0].init.params.header, { 'Idempotency-Key': 'clave-1' });
  assert.deepEqual(calls[0].init.body, { firstName: 'Ana', lastName: 'Ruiz', email: null });
  assert.deepEqual(globalThis.__invalidated, [['customers', 'org-a']]);
});

test('crear un cliente inactivo lo desactiva después de crearlo', async () => {
  answer({ id: 'nuevo' }, { id: 'nuevo', isActive: false });
  const mutation = customerHooks.useCreateCustomer();
  await mutation.mutationFn({ customerData: { firstName: 'Ana', lastName: 'Ruiz', isActive: false } });

  assert.deepEqual(calls.map((call) => call.method), ['POST', 'PATCH']);
  assert.deepEqual(calls[1].init.params.path, { id: 'nuevo' });
  assert.deepEqual(calls[1].init.body, { isActive: false });
});

test('editar un cliente cambia solo lo enviado y vuelve a pedir la lista y el cliente', async () => {
  answer({ id: 'c1' });
  const mutation = customerHooks.useUpdateCustomer();
  const variables = { customerId: 'c1', updateData: { city: 'Cali' } };
  await mutation.onSuccess(await mutation.mutationFn(variables), variables);

  assert.equal(calls[0].method, 'PATCH');
  assert.equal(calls[0].path, '/api/v1/customers/{id}');
  assert.deepEqual(calls[0].init.params.path, { id: 'c1' });
  assert.deepEqual(calls[0].init.body, { city: 'Cali' });
  assert.deepEqual(globalThis.__invalidated, [['customers', 'org-a'], ['customer', 'c1']]);
});

test('desactivar y reactivar un cliente manda el estado contrario al actual', async () => {
  answer({ id: 'c1' }, { id: 'c1' });
  const mutation = customerHooks.useToggleCustomerActiveStatus();
  await mutation.mutationFn({ customerId: 'c1', isActive: true });
  await mutation.mutationFn({ customerId: 'c1', isActive: false });

  assert.deepEqual(calls.map((call) => call.init.body), [{ isActive: false }, { isActive: true }]);
});

test('eliminar un cliente llama a DELETE y vuelve a pedir la lista y el cliente', async () => {
  answer({ id: 'c1' });
  const mutation = customerHooks.useSoftDeleteCustomer();
  await mutation.onSuccess(await mutation.mutationFn({ customerId: 'c1' }), { customerId: 'c1' });

  assert.equal(calls[0].method, 'DELETE');
  assert.deepEqual(calls[0].init.params.path, { id: 'c1' });
  assert.deepEqual(globalThis.__invalidated, [['customers', 'org-a'], ['customer', 'c1']]);
});

test('las estadísticas y el historial de un cliente salen de la API con las mismas llaves', async () => {
  const statistics = { totalPurchases: 3, totalSpent: 90000 };
  answer(statistics, { data: [{ id: 's1' }], pageInfo: { nextCursor: null } });
  const stats = customerHooks.useCustomerStatistics('c1');
  const history = customerHooks.useCustomerPurchaseHistory('c1', { page: 1, limit: 5 });

  assert.deepEqual(stats.queryKey, ['customer', 'c1', 'statistics']);
  assert.deepEqual(history.queryKey, ['customer', 'c1', 'purchases', { page: 1, limit: 5 }]);
  assert.deepEqual(await stats.queryFn(), statistics);
  assert.deepEqual(await history.queryFn(), { sales: [{ id: 's1' }], total: 1 });
  assert.equal(calls[0].path, '/api/v1/customers/{id}/statistics');
  assert.equal(calls[1].path, '/api/v1/customers/{id}/purchases');
  assert.deepEqual(calls[1].init.params, { path: { id: 'c1' }, query: { limit: 5 } });
});

test('la lista de proveedores pide todas las páginas con sus filtros', async () => {
  answer(
    { data: [{ id: 'a', createdAt: '2026-01-01T00:00:00.000Z' }], pageInfo: { nextCursor: 'c2' } },
    { data: [{ id: 'b', createdAt: '2026-03-01T00:00:00.000Z' }], pageInfo: { nextCursor: null } },
  );
  const query = supplierHooks.useAllSuppliers({ search: 'andina', isActive: true, city: 'Cali' });
  const result = await query.queryFn();

  assert.deepEqual(query.queryKey, ['suppliers', 'org-a', { search: 'andina', isActive: true, city: 'Cali' }, false, undefined]);
  assert.deepEqual(result.suppliers.map((item) => item.id), ['b', 'a']);
  assert.equal(result.total, 2);
  assert.deepEqual(calls[0].init.params.query, { search: 'andina', status: 'active', city: 'Cali', limit: 100 });
  assert.equal(calls[1].init.params.query.cursor, 'c2');
});

test('crear, editar, desactivar y eliminar un proveedor llaman a la API', async () => {
  answer({ id: 's1' }, { id: 's1' }, { id: 's1' }, { id: 's1' });
  const create = supplierHooks.useCreateSupplier();
  const update = supplierHooks.useUpdateSupplier();
  const toggle = supplierHooks.useToggleSupplierActiveStatus();
  const remove = supplierHooks.useSoftDeleteSupplier();
  const created = await create.mutationFn({ supplierData: { name: 'Andina', isActive: true } });
  await update.mutationFn({ supplierId: 's1', updateData: { city: 'Cali' } });
  await toggle.mutationFn({ supplierId: 's1', isActive: true });
  await remove.mutationFn({ supplierId: 's1' });

  assert.equal(created.id, 's1');
  assert.deepEqual(calls.map((call) => [call.method, call.path]), [
    ['POST', '/api/v1/suppliers'],
    ['PATCH', '/api/v1/suppliers/{id}'],
    ['PATCH', '/api/v1/suppliers/{id}'],
    ['DELETE', '/api/v1/suppliers/{id}'],
  ]);
  assert.deepEqual(calls[0].init.body, { name: 'Andina', isActive: true });
  assert.deepEqual(calls[2].init.body, { isActive: false });
  await create.onSuccess();
  await update.onSuccess({}, { supplierId: 's1' });
  assert.deepEqual(globalThis.__invalidated, [['suppliers', 'org-a'], ['suppliers', 'org-a'], ['supplier', 's1']]);
});

test('las estadísticas y el historial de un proveedor salen de la API', async () => {
  answer({ totalPurchases: 2 }, { data: [{ id: 'p1' }], pageInfo: { nextCursor: null } });
  const stats = supplierHooks.useSupplierStatistics('s1');
  const history = supplierHooks.useSupplierPurchaseHistory('s1', { page: 1, limit: 5 });

  assert.deepEqual(stats.queryKey, ['supplier', 's1', 'statistics']);
  assert.deepEqual(await stats.queryFn(), { totalPurchases: 2 });
  assert.deepEqual(await history.queryFn(), { purchases: [{ id: 'p1' }], total: 1 });
  assert.equal(calls[1].path, '/api/v1/suppliers/{id}/purchases');
});
