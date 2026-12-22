import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { loadWithMocks } from './load-with-mocks.mjs';

const calls = [];
globalThis.__apiCalls = calls;
globalThis.__apiAnswer = () => ({ data: {}, response: new Response(null, { status: 200 }) });

const mocks = {
  '@tanstack/react-query': `
    export const useInfiniteQuery = (options) => options;
    export const useQuery = (options) => options;
    export const useQueryClient = () => globalThis.__queryClient;
  `,
  '@/hooks/useIdempotentMutation': `
    export const useIdempotentMutation = (send, options) => ({
      ...options,
      mutationFn: (input) => send(input, 'clave-' + JSON.stringify(input)),
    });
  `,
  '@/store': `export const useStore = (select) => select({ user: { id: 'u1', organizationId: 'org-a', role: 'OWNER', storeId: null } });`,
  '@/lib/api/client': `
    const record = (method) => async (path, init) => {
      globalThis.__apiCalls.push({ method, path, init });
      return globalThis.__apiAnswer(path);
    };
    export const api = { GET: record('GET'), POST: record('POST') };
  `,
};

const hooks = await loadWithMocks('src/hooks/useShifts.ts', mocks);

const SHIFT = {
  id: 'turno-1',
  status: 'OPEN',
  openedAt: '2026-12-21T13:00:00.000Z',
  base: 1000,
  lastCountedCash: null,
  baseDifference: null,
  cashRegister: { id: 'caja-1', name: 'Caja 1' },
  store: { id: 'tienda-1', name: 'Tienda Centro' },
  openedBy: { id: 'u1', name: 'Ana Inventada' },
  count: null,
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

test('abrir un turno llama a la API con su clave de idempotencia y vuelve a pedir turnos y ventas', async () => {
  globalThis.__apiAnswer = () => ({ data: SHIFT, response: new Response(null, { status: 201 }) });
  let opened;
  const requested = await withClient(async () => {
    const mutation = hooks.useOpenShift();
    opened = await mutation.mutationFn({ cashRegisterId: 'caja-1', base: 1000 });
    await mutation.onSuccess();
  });
  const [sent] = calls;
  assert.equal(sent.path, '/api/v1/shifts');
  assert.match(sent.init.params.header['Idempotency-Key'], /^clave-/);
  assert.deepEqual(sent.init.body, { cashRegisterId: 'caja-1', base: 1000 });
  assert.equal(opened.cashRegister.store.name, 'Tienda Centro');
  assert.deepEqual(requested, [['shifts'], ['sales', 'org-a']]);
});

test('registrar un retiro manda su clave y el turno en la ruta', async () => {
  globalThis.__apiAnswer = () => ({ data: { id: 'm1' }, response: new Response(null, { status: 201 }) });
  await withClient(async () => {
    const mutation = hooks.useRecordShiftMovement();
    await mutation.mutationFn({ shiftId: 'turno-1', input: { type: 'WITHDRAWAL', amount: 500, reason: 'Caja fuerte' } });
  });
  const [sent] = calls;
  assert.equal(sent.path, '/api/v1/shifts/{id}/movements');
  assert.equal(sent.init.params.path.id, 'turno-1');
  assert.match(sent.init.params.header['Idempotency-Key'], /^clave-/);
  assert.deepEqual(sent.init.body, { type: 'WITHDRAWAL', amount: 500, reason: 'Caja fuerte' });
});

test('contar devuelve el esperado, lo contado y el descuadre del turno en cierre', async () => {
  globalThis.__apiAnswer = () => ({
    data: { ...SHIFT, status: 'CLOSING', count: { countedCash: 900, expectedCash: 1000, difference: -100 } },
    response: new Response(null, { status: 200 }),
  });
  let preview;
  const requested = await withClient(async () => {
    const mutation = hooks.useCountShift();
    preview = await mutation.mutationFn({ shiftId: 'turno-1', countedCash: 900 });
    await mutation.onSettled();
  });
  assert.deepEqual(preview, { expectedCash: 1000, countedCash: 900, difference: -100 });
  assert.equal(calls[0].init.body.countedCash, 900);
  assert.deepEqual(requested, [['shifts'], ['sales', 'org-a']]);
});

test('cerrar manda la nota, trae el reporte y avisa cuántas pendientes canceló; pide de nuevo turnos y pendientes', async () => {
  const report = {
    shift: { ...SHIFT, status: 'CLOSED', closedAt: '2026-12-21T22:00:00.000Z', forced: false, closedBy: SHIFT.openedBy, expectedCash: 1000, countedCash: 900, difference: -100, closingNote: 'x' },
    salesCount: 0,
    paymentTotals: [],
    cancelledSales: [],
    movements: [],
  };
  globalThis.__apiAnswer = (path) =>
    path.endsWith('/close')
      ? { data: { ...SHIFT, status: 'CLOSED', cancelledPendingSales: 2 }, response: new Response(null, { status: 200 }) }
      : { data: report, response: new Response(null, { status: 200 }) };
  let closed;
  const requested = await withClient(async () => {
    const mutation = hooks.useCloseShift();
    closed = await mutation.mutationFn({ shiftId: 'turno-1', input: { note: 'Faltó cambio' } });
    await mutation.onSuccess();
  });
  assert.deepEqual(calls.map((call) => call.path), ['/api/v1/shifts/{id}/close', '/api/v1/shifts/{id}/report']);
  assert.deepEqual(calls[0].init.body, { note: 'Faltó cambio' });
  assert.equal(closed.cancelledPendingSales, 2);
  assert.equal(closed.shift.cashRegister.store.name, 'Tienda Centro');
  assert.deepEqual(requested, [['shifts'], ['sales', 'org-a'], ['pending-sales']]);
});

test('sin turno abierto la consulta del turno actual da null', async () => {
  globalThis.__apiAnswer = () => ({
    data: { shift: null, lastSellerId: null, movements: [] },
    response: new Response(null, { status: 200 }),
  });
  calls.length = 0;
  assert.equal(await hooks.useMyOpenShift().queryFn(), null);
  assert.deepEqual(hooks.useMyOpenShift().queryKey, ['shifts', 'open', 'org-a', 'u1']);
});

test('un fallo de la API llega con su aviso en español', async () => {
  globalThis.__apiAnswer = () => ({
    error: { type: 'x', title: 'x', status: 409, detail: 'Esta caja ya tiene un turno abierto' },
    response: new Response(null, { status: 409 }),
  });
  await withClient(async () => {
    const mutation = hooks.useOpenShift();
    const failure = await mutation.mutationFn({ cashRegisterId: 'caja-1', base: 1 }).catch((error) => error);
    assert.equal(failure.message, 'Esta caja ya tiene un turno abierto');
  });
});
