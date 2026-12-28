import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

globalThis.__downloads = [];
globalThis.__saved = [];
globalThis.__toasts = [];
globalThis.__answer = () => ({ blob: 'xlsx', fileName: 'cuentas-por-cobrar-28-dic-2026.xlsx' });

const mocks = {
  react: `
    export const useState = (initial) => [initial, () => {}];
    export const useCallback = (fn) => fn;
  `,
  sonner: `
    export const toast = {
      success: (message) => globalThis.__toasts.push(['success', message]),
      error: (message) => globalThis.__toasts.push(['error', message]),
    };
  `,
  '@tanstack/react-query': `export const keepPreviousData = {}; export const useMutation = (o) => o; export const useQuery = (o) => o; export const useQueryClient = () => ({});`,
  '@/hooks/useIdempotentMutation': `export const useIdempotentMutation = (send, o) => o;`,
  '@/lib/api/client': `export const api = {};`,
  '@/lib/api/report-download': `
    export const fetchReportExcel = async (record) => {
      globalThis.__downloads.push(record);
      return globalThis.__answer(record);
    };
    export const saveFile = (file) => globalThis.__saved.push(file.fileName);
  `,
  '@/lib/refresh': `export const liveQuery = () => ({});`,
  '@/store': `export const useStore = (select) => select({ user: { organizationId: 'org-a' } });`,
};

const hooks = await loadWithMocks('src/hooks/useAccountsReceivable.ts', mocks);

const reset = () => {
  globalThis.__downloads.length = 0;
  globalThis.__saved.length = 0;
  globalThis.__toasts.length = 0;
  globalThis.__answer = () => ({ blob: 'xlsx', fileName: 'cuentas-por-cobrar-28-dic-2026.xlsx' });
};

test('con todas las tiendas pide el Excel sin tienda, lo guarda y lo dice', async () => {
  reset();
  await hooks.useAccountsReceivableExcel(undefined).download();

  assert.deepEqual(globalThis.__downloads, [{ report: 'receivables.debts' }]);
  assert.deepEqual(globalThis.__saved, ['cuentas-por-cobrar-28-dic-2026.xlsx']);
  assert.deepEqual(globalThis.__toasts, [
    ['success', 'Se descargó cuentas-por-cobrar-28-dic-2026.xlsx: una fila por venta o saldo inicial con saldo, y el total.'],
  ]);
});

test('después de cambiar de tienda el Excel se pide con la tienda nueva', async () => {
  reset();
  await hooks.useAccountsReceivableExcel('tienda-centro').download();
  await hooks.useAccountsReceivableExcel('tienda-norte').download();
  await hooks.useAccountsReceivableExcel(undefined).download();

  assert.deepEqual(globalThis.__downloads, [
    { report: 'receivables.debts', storeId: 'tienda-centro' },
    { report: 'receivables.debts', storeId: 'tienda-norte' },
    { report: 'receivables.debts' },
  ]);
});

test('si la descarga falla muestra el mensaje del servidor y no guarda ningún archivo', async () => {
  reset();
  globalThis.__answer = () => {
    throw new Error('Tienda no encontrada');
  };
  await hooks.useAccountsReceivableExcel('tienda-ajena').download();

  assert.deepEqual(globalThis.__saved, []);
  assert.deepEqual(globalThis.__toasts, [['error', 'Tienda no encontrada']]);
});

test('si el error no trae mensaje, dice que no se pudo preparar el Excel', async () => {
  reset();
  globalThis.__answer = () => {
    throw 'caído';
  };
  await hooks.useAccountsReceivableExcel(undefined).download();

  assert.deepEqual(globalThis.__toasts, [['error', 'No se pudo preparar el Excel. Inténtalo de nuevo.']]);
});
