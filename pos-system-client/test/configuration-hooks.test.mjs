import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
globalThis.__apiCalls = calls;
globalThis.__apiAnswers = [];

const mocks = {
  '@tanstack/react-query': `
    export const useQuery = (options) => options;
    export const useMutation = (options) => options;
    export const useQueryClient = () => globalThis.__queryClient;
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a', role: 'OWNER', storeId: null } });`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      return globalThis.__apiAnswers.length > 1 ? globalThis.__apiAnswers.shift() : globalThis.__apiAnswers[0];
    };
    export const api = { GET: record('GET'), POST: record('POST'), PATCH: record('PATCH'), DELETE: record('DELETE') };
  `,
};

const stores = await loadWithMocks('src/hooks/useStores.ts', mocks);
const registers = await loadWithMocks('src/hooks/useCashRegisters.ts', mocks);
const config = await loadWithMocks('src/hooks/useSystemConfig.ts', mocks);

const ok = (data, status = 200) => ({ data, response: new Response(null, { status }) });
const answer = (...responses) => {
  calls.length = 0;
  globalThis.__apiAnswers = responses;
};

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

const store = { id: 's1', name: 'Centro', address: 'Calle 1', isActive: true };

test('la lista de tiendas conserva su queryKey y recorre las páginas', async () => {
  answer(
    ok({ data: [store], pageInfo: { nextCursor: 'c-2' } }),
    ok({ data: [{ ...store, id: 's2' }], pageInfo: { nextCursor: null } }),
  );
  const query = stores.useStores(true, true);
  assert.deepEqual(query.queryKey, ['stores', 'org-a', true, true]);
  const list = await query.queryFn();
  assert.deepEqual(list.map((row) => row.id), ['s1', 's2']);
  assert.equal(calls[0].path, '/api/v1/stores');
  assert.deepEqual(calls[0].init.params.query, { status: 'active', includeDeleted: 'true', limit: 100 });
  assert.equal(calls[1].init.params.query.cursor, 'c-2');
});

test('una tienda se lee por su id con su queryKey', async () => {
  answer(ok(store));
  const query = stores.useStoreById('s1');
  assert.deepEqual(query.queryKey, ['store', 's1']);
  assert.deepEqual(await query.queryFn(), store);
  assert.equal(calls[0].path, '/api/v1/stores/{id}');
  assert.deepEqual(calls[0].init.params.path, { id: 's1' });
});

test('crear, editar y borrar una tienda llaman a la API e invalidan tiendas y cajas', async () => {
  const requested = await withClient(async () => {
    answer(ok(store, 201));
    const create = stores.useCreateStore();
    await create.mutationFn({ name: 'Centro', address: 'Calle 1' });
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].init.body, { name: 'Centro', address: 'Calle 1' });
    create.onSuccess();

    answer(ok(store));
    const update = stores.useUpdateStore();
    await update.mutationFn({ storeId: 's1', storeData: { isActive: false } });
    assert.equal(calls[0].method, 'PATCH');
    assert.deepEqual(calls[0].init.params.path, { id: 's1' });
    update.onSuccess(store, { storeId: 's1' });

    answer(ok({ id: 's1' }));
    const remove = stores.useSoftDeleteStore();
    await remove.mutationFn({ storeId: 's1' });
    assert.equal(calls[0].method, 'DELETE');
    remove.onSuccess({ id: 's1' }, { storeId: 's1' });
  });
  assert.deepEqual(requested, [
    ['stores', 'org-a'],
    ['cash-registers', 'org-a'],
    ['stores', 'org-a'],
    ['store', 's1'],
    ['cash-registers', 'org-a'],
    ['stores', 'org-a'],
    ['store', 's1'],
    ['cash-registers', 'org-a'],
  ]);
});

test('el aviso de una tienda con ventas es el de la API', async () => {
  const problem = { type: 'about:blank', title: 'x', status: 409, detail: 'No se puede eliminar la tienda porque tiene ventas' };
  answer({ error: problem, response: new Response(null, { status: 409 }) });
  await assert.rejects(stores.useSoftDeleteStore().mutationFn({ storeId: 's1' }), (error) => {
    assert.equal(error.message, problem.detail);
    return true;
  });
});

test('las cajas conservan su queryKey, se piden todas y llegan con su tienda', async () => {
  answer(ok({ data: [{ id: 'c1', name: 'Caja 1', storeId: 's1', storeName: 'Centro', isActive: true }], pageInfo: { nextCursor: null } }));
  const query = registers.useCashRegisters('s1');
  assert.deepEqual(query.queryKey, ['cash-registers', 'org-a', 's1']);
  const list = await query.queryFn();
  assert.deepEqual(list[0].store, { id: 's1', name: 'Centro' });
  assert.deepEqual(calls[0].init.params.query, { status: 'all', storeId: 's1', limit: 100 });
});

test('crear y renombrar una caja llaman a la API e invalidan las cajas', async () => {
  const requested = await withClient(async () => {
    answer(ok({ id: 'c1' }, 201));
    const create = registers.useCreateCashRegister();
    await create.mutationFn({ storeId: 's1', name: 'Caja 2' });
    assert.equal(calls[0].path, '/api/v1/cash-registers');
    create.onSuccess();
    answer(ok({ id: 'c1' }));
    const update = registers.useUpdateCashRegister();
    await update.mutationFn({ cashRegisterId: 'c1', input: { name: 'Caja 3' } });
    assert.deepEqual(calls[0].init.params.path, { id: 'c1' });
    update.onSuccess();
  });
  assert.deepEqual(requested, [['cash-registers', 'org-a'], ['cash-registers', 'org-a']]);
});

test('el giro del negocio sale de la configuración de la API', async () => {
  answer(ok({ businessType: 'liquor_store', settings: [] }));
  const query = config.useBusinessType();
  assert.deepEqual(query.queryKey, ['business-type', 'org-a']);
  assert.equal(await query.queryFn(), 'liquor_store');
  assert.equal(calls[0].path, '/api/v1/business-config');
});
