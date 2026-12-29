import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AccountsReceivable, CustomerAccount, CustomerOpeningBalance, WrittenOffReceivables } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as Sharing from 'expo-sharing';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, paymentMethod, shop } from '../../../test/stubs/fake-api';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
    delete() {
      for (const uri of mockFiles.keys()) if (uri.startsWith(this.uri)) mockFiles.delete(uri);
    }
  }
  class File extends Directory {
    write(bytes: Uint8Array) {
      mockFiles.set(this.uri, bytes);
    }
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});

const share = jest.mocked(Sharing.shareAsync);
let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

const centro = { id: 's-Centro', name: 'Tienda Centro' };
const norte = { id: 's-Norte', name: 'Tienda Norte' };

const emptyReceivable: AccountsReceivable = {
  store: null,
  summary: { total: 0, overdue: 0, customers: 0, overdueCustomers: 0, withoutCustomer: null, openingBalances: null, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
  customers: [],
};

const owing: AccountsReceivable = {
  store: null,
  summary: { total: 120_000, overdue: 120_000, customers: 1, overdueCustomers: 1, withoutCustomer: null, openingBalances: null, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
  customers: [
    {
      customer: { id: 'c-Luis', firstName: 'Luis', lastName: 'Herrera', document: null, documentType: null, phone: null, isActive: true },
      balance: 120_000,
      overdue: 120_000,
      salesCount: 1,
      openingBalancesCount: 0,
      oldestDueDate: '2026-12-10',
    },
  ],
};

const rowOf = (fields: Partial<WrittenOffReceivables['rows'][number]>): WrittenOffReceivables['rows'][number] => ({
  kind: 'SALE',
  id: 'v-V-0874',
  number: 'V-0874',
  customer: { id: 'c-Luis', name: 'Luis Herrera' },
  store: centro,
  dueDate: '2026-11-10',
  markedAt: '2026-12-15T15:00:00.000Z',
  reason: 'Se fue de la ciudad',
  markedBy: { id: 'u1', name: 'Luisa' },
  lost: 80_000,
  recovered: 0,
  stillLost: 80_000,
  ...fields,
});

const WRITTEN_OFF: WrittenOffReceivables = {
  store: null,
  summary: { count: 3, salesCount: 2, openingBalancesCount: 1, lost: 260_000, recovered: 20_000, stillLost: 240_000 },
  rows: [
    rowOf({}),
    rowOf({ kind: 'OPENING_BALANCE', id: 'ob-1', number: null, customer: { id: 'c-Ana', name: 'Ana Beltrán' }, store: norte, markedAt: '2026-11-03T15:00:00.000Z', lost: 120_000, recovered: 20_000, stillLost: 100_000 }),
    rowOf({ id: 'v-V-0812', number: 'V-0812', customer: { id: 'c-Gus', name: 'Gustavo Ríos' }, store: norte, markedAt: '2026-10-20T15:00:00.000Z', lost: 60_000, stillLost: 60_000 }),
  ],
};

async function openList() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/accounts-receivable' });
}

const showLost = async () => {
  await press('Perdidos');
  await screen.findByLabelText(/^Siguen perdidos: /);
};

beforeEach(async () => {
  api = fakeApi();
  api.stores = [shop('Tienda Centro'), shop('Tienda Norte')].map((store) => ({ ...store, id: `s-${store.name.replace('Tienda ', '')}` }));
  api.receivable = owing;
  api.writtenOff = WRITTEN_OFF;
  api.currentShift = openShift('Caja 1');
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH')];
  serveWith(api);
  share.mockClear();
  await signOut();
  queryClient.clear();
});

describe('el filtro Perdidos de Cuentas por cobrar', () => {
  it('muestra las tres cifras de la API y cada saldo con su cliente, desde cuándo y lo recuperado', async () => {
    await openList();
    await showLost();

    expect(screen.getByLabelText(/^Siguen perdidos: \$\s?240\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Dados por perdidos: \$\s?260\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Recuperado: \$\s?20\.000$/)).toBeTruthy();
    expect(screen.getByText('No cuentan en lo que te deben')).toBeTruthy();
    expect(screen.getByText('V-0874 · Tienda Centro · desde el 15 dic')).toBeTruthy();
    expect(screen.getByText('Saldo inicial · Tienda Norte · desde el 3 nov')).toBeTruthy();
    expect(screen.getAllByText('Nada recuperado')).toHaveLength(2);
    expect(screen.getByText(/^Recuperado \$\s?20\.000$/)).toBeTruthy();
    expect(screen.getByText(/^3 saldos perdidos · lo más reciente primero\. Toca uno para ver el motivo y deshacer\.$/)).toBeTruthy();
    expect(api.writtenOffQueries).toHaveLength(1);
  });

  it('con filtro=perdidos, como lo abre «Ver saldos perdidos», arranca en Perdidos', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/accounts-receivable?filtro=perdidos' });

    expect(await screen.findByLabelText(/^Siguen perdidos: \$\s?240\.000$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Perdidos' }).props.accessibilityState?.selected).toBe(true);
    expect(screen.queryByLabelText(/^Total por cobrar: /)).toBeNull();
  });

  it('con la tienda del reporte en el enlace, abre la lista de esa tienda', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/accounts-receivable?filtro=perdidos&storeId=s-Norte' });

    expect(await screen.findByRole('button', { name: 'Tienda: Tienda Norte. Cambiar' })).toBeTruthy();
    await waitFor(() => expect(api.writtenOffQueries.some((query) => query.get('storeId') === 's-Norte')).toBe(true));
    expect(api.writtenOffQueries.every((query) => query.get('storeId') === 's-Norte')).toBe(true);
  });

  it('sin el parámetro arranca en Todos', async () => {
    await openList();

    expect(await screen.findByLabelText(/^Total por cobrar: /)).toBeTruthy();
    expect(screen.queryByLabelText(/^Siguen perdidos: /)).toBeNull();
  });

  it('los perdidos no se mezclan con la lista de lo que se debe', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar: /);

    expect(screen.getByText('Luis Herrera')).toBeTruthy();
    expect(screen.queryByText('Ana Beltrán')).toBeNull();

    await showLost();
    expect(screen.queryByLabelText(/^Total por cobrar: /)).toBeNull();
    expect(screen.getByText('Ana Beltrán')).toBeTruthy();
  });

  it('tocar uno abre su venta o su saldo inicial', async () => {
    api.openingBalances.set('ob-1', lostAna({ id: 'ob-1' }));
    await openList();
    await showLost();

    await press(/^Ana Beltrán, perdido/);

    expect(await screen.findByRole('header', { name: /^Saldo inicial de / })).toBeTruthy();
  });

  it('con la tienda escogida pide lo de esa tienda', async () => {
    await openList();
    await showLost();
    await fireEvent.press(await screen.findByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Tienda Norte' }));

    await waitFor(() => expect(api.writtenOffQueries.some((query) => query.get('storeId') === 's-Norte')).toBe(true));
  });

  it('el administrador ve los de su tienda sin la pista de deshacer', async () => {
    api.role = 'ADMIN';
    api.receivable = { ...owing, store: centro };
    api.writtenOff = { ...WRITTEN_OFF, store: centro, rows: [WRITTEN_OFF.rows[0]!], summary: { ...WRITTEN_OFF.summary, count: 1 } };
    await openList();
    await showLost();

    expect(screen.getByText(/^1 saldo perdido · lo más reciente primero\.$/)).toBeTruthy();
    expect(api.writtenOffQueries.every((query) => !query.has('storeId'))).toBe(true);
  });

  it('sin saldos perdidos lo dice y explica cómo dar uno por perdido', async () => {
    api.writtenOff = { store: null, summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] };
    await openList();
    await press('Perdidos');

    expect(await screen.findByText('No has dado ningún saldo por perdido')).toBeTruthy();
    expect(screen.getByText(/Cuando un cliente no vaya a pagar, ábrelo en su venta/)).toBeTruthy();
  });

  it('si nadie debe pero hay perdidos, igual se llega a ellos', async () => {
    api.receivable = emptyReceivable;
    await openList();

    expect(await screen.findByRole('button', { name: 'Perdidos' })).toBeTruthy();
    await showLost();
    expect(screen.getByText('Ana Beltrán')).toBeTruthy();
    expect(screen.queryByText('Ningún cliente te debe')).toBeNull();
  });

  it('si nadie debe y tampoco hay perdidos, queda el aviso de siempre', async () => {
    api.receivable = emptyReceivable;
    api.writtenOff = { store: null, summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] };
    await openList();

    expect(await screen.findByText('Ningún cliente te debe')).toBeTruthy();
  });

  it('si no se pueden leer los perdidos lo dice y deja reintentar', async () => {
    api.offlinePaths.add('/api/v1/accounts-receivable/written-off');
    await openList();
    await screen.findByLabelText(/^Total por cobrar: /);
    await press('Perdidos');

    expect(await screen.findByRole('alert')).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');
    expect(await screen.findByLabelText(/^Siguen perdidos: /)).toBeTruthy();
  });

  it('comparte el Excel de los saldos perdidos, no el de lo que se debe', async () => {
    await openList();
    await showLost();

    await press('Compartir Excel');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(expect.stringContaining('saldos-perdidos-28-dic-2026.xlsx'), expect.anything());
    expect(api.writtenOffExports).toHaveLength(1);
    expect(api.receivableExports).toHaveLength(0);
  });
});

const marta = (fields: Partial<CustomerAccount> = {}): CustomerAccount => ({
  customer: { id: 'c-Luis', firstName: 'Luis', lastName: 'Herrera', document: '80.115.926', documentType: 'CC', phone: '311 590 2284', isActive: true, createdAt: '2025-03-10T15:00:00.000Z' },
  store: null,
  summary: { balance: 120_000, overdue: 120_000, salesCount: 1, openingBalancesCount: 0, storesCount: 1, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    { kind: 'SALE', saleId: 'v-V-0990', saleNumber: 'V-0990', openingBalanceId: null, saleDate: '2026-11-10', dueDate: '2026-12-10', total: 120_000, paid: 0, balance: 120_000, state: 'OVERDUE', store: centro },
  ],
  writtenOff: {
    summary: { count: 1, salesCount: 1, openingBalancesCount: 0, lost: 80_000, recovered: 0, stillLost: 80_000 },
    rows: [rowOf({})],
  },
  payments: [],
  ...fields,
});

describe('la cuenta del cliente con un saldo perdido', () => {
  it('lo muestra aparte: la marca Perdido, el motivo y que no suma en lo que debe', async () => {
    api.customerAccounts.set('c-Luis', marta());
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/accounts-receivable/c-Luis' });

    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?120\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Perdido \$\s?80\.000$/)).toBeTruthy();
    expect(screen.getByText('Saldos perdidos')).toBeTruthy();
    expect(screen.getByText('V-0874 · Tienda Centro')).toBeTruthy();
    expect(screen.getByText('Desde el 15 dic · Se fue de la ciudad')).toBeTruthy();
    expect(screen.getByText('No suman en lo que debe ni entran en el abono repartido.')).toBeTruthy();
  });

  it('un saldo recuperado en parte muestra cuánto se recuperó', async () => {
    api.customerAccounts.set(
      'c-Luis',
      marta({
        writtenOff: {
          summary: { count: 1, salesCount: 1, openingBalancesCount: 0, lost: 80_000, recovered: 20_000, stillLost: 60_000 },
          rows: [rowOf({ recovered: 20_000, stillLost: 60_000 })],
        },
      }),
    );
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/accounts-receivable/c-Luis' });

    expect(await screen.findByText(/^Recuperado \$\s?20\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Perdido \$\s?60\.000$/)).toBeTruthy();
  });

  it('un cliente sin saldos perdidos no ve la sección ni la marca', async () => {
    api.customerAccounts.set(
      'c-Luis',
      marta({ writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] } }),
    );
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/accounts-receivable/c-Luis' });

    await screen.findByLabelText(/^Saldo por cobrar: /);
    expect(screen.queryByText('Saldos perdidos')).toBeNull();
    expect(screen.queryByText(/^Perdido /)).toBeNull();
  });
});

const ana = (fields: Partial<CustomerOpeningBalance> = {}): CustomerOpeningBalance => ({
  id: 'ob-9',
  customer: { id: 'c-Ana', firstName: 'Ana', lastName: 'Beltrán', document: null, documentType: null, phone: null, isActive: true },
  store: norte,
  amount: 120_000,
  paid: 0,
  balance: 120_000,
  dueDate: '2026-12-01',
  state: 'OVERDUE',
  notes: null,
  createdAt: '2026-10-20T15:00:00.000Z',
  createdBy: { id: 'u1', name: 'Luisa' },
  payments: [],
  canChange: true,
  writeOff: null,
  ...fields,
});

const lostAna = (fields: Partial<CustomerOpeningBalance> = {}) =>
  ana({
    state: 'WRITTEN_OFF',
    canChange: false,
    writeOff: { reason: 'Cerró el negocio', markedAt: '2026-12-15T15:00:00.000Z', markedBy: { id: 'u1', name: 'Luisa' }, lost: 120_000, recovered: 0, stillLost: 120_000 },
    ...fields,
  });

const openOpening = async () => {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/accounts-receivable/opening/ob-9' });
};

describe('un saldo inicial perdido', () => {
  it('el propietario lo da por perdido y se avisa que POS nunca lo contó como venta', async () => {
    api.openingBalances.set('ob-9', ana());
    await openOpening();
    await press('Dar por perdido');

    expect(await screen.findByText(/POS nunca lo contó como venta/)).toBeTruthy();
    expect(screen.getByText('Queda en el saldo inicial y en la Bitácora.')).toBeTruthy();
    await fireEvent.changeText(await screen.findByLabelText('Motivo'), 'Cerró el negocio');
    await press(/^Dar por perdido \$\s?120\.000$/);

    expect(await screen.findByText(/^Saldo perdido desde el 28 dic · \$\s?120\.000$/)).toBeTruthy();
    expect(screen.getByText('Perdido')).toBeTruthy();
    expect(api.writeOffRequests).toEqual([
      { target: 'OPENING_BALANCE', id: 'ob-9', method: 'POST', key: expect.any(String), body: { reason: 'Cerró el negocio' } },
    ]);
  });

  it('si no se sabe si quedó, reintenta con la misma clave y no lo marca dos veces', async () => {
    api.openingBalances.set('ob-9', ana());
    await openOpening();
    await press('Dar por perdido');
    await fireEvent.changeText(await screen.findByLabelText('Motivo'), 'Cerró el negocio');
    api.dropNextWriteOffAnswer = true;
    await press(/^Dar por perdido \$/);
    await screen.findByText(/No sabemos si quedó/);
    api.offline = false;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['accounts-receivable'] });
    });

    await press('Reintentar');

    expect(await screen.findByText(/^Saldo perdido desde el 28 dic/)).toBeTruthy();
    expect(api.writeOffRequests.map((request) => request.key)).toEqual([api.sentKeys[0], api.sentKeys[0]]);
  });

  it('lo deshace sin clave y vuelve a verse vencido', async () => {
    api.openingBalances.set('ob-9', lostAna());
    await openOpening();
    await press('Deshacer el saldo perdido');
    expect(await screen.findByText(/Ana Beltrán vuelve a deber \$\s?120\.000 del saldo inicial,/)).toBeTruthy();

    await press('Deshacer');

    await waitFor(() => expect(screen.queryByText(/^Saldo perdido desde/)).toBeNull());
    expect(await screen.findByText('Vencida')).toBeTruthy();
    expect(api.writeOffRequests).toEqual([{ target: 'OPENING_BALANCE', id: 'ob-9', method: 'DELETE', key: null, body: null }]);
  });

  it('recibe un abono como recuperado y el resto sigue perdido', async () => {
    api.openingBalances.set('ob-9', lostAna());
    await openOpening();
    await press('Recibir abono');
    await fireEvent.changeText(await screen.findByLabelText('Monto que entregó'), '20000');

    await press(/^Recibir \$\s?20\.000$/);

    expect(await screen.findByText('Abono recibido: $\u00a020.000 recuperados. Siguen perdidos $\u00a0100.000.')).toBeTruthy();
    expect(api.openingPaymentRequests).toHaveLength(1);
    expect(await screen.findByText(/recuperado \$\s?20\.000, siguen perdidos \$\s?100\.000/)).toBeTruthy();
  });

  it('si otra persona abona con la hoja abierta y la API rechaza por exceso, la hoja muestra el tope nuevo', async () => {
    api.openingBalances.set('ob-9', lostAna());
    await openOpening();
    await press('Recibir abono');
    expect(await screen.findByText(/^Hasta \$\s?120\.000$/)).toBeTruthy();
    api.openingBalances.set(
      'ob-9',
      lostAna({
        writeOff: { ...lostAna().writeOff, lost: 120_000, recovered: 50_000, stillLost: 70_000 } as CustomerOpeningBalance['writeOff'],
      }),
    );
    await fireEvent.changeText(await screen.findByLabelText('Monto que entregó'), '100000');

    await press(/^Recibir \$\s?100\.000$/);

    expect(await screen.findByText(/Faltan \$\s?70\.000, perdidos desde el 15 dic/)).toBeTruthy();
    expect(await screen.findByText(/^Faltan \$\s?70\.000\. Escribe \$\s?70\.000 o menos\.$/)).toBeTruthy();
    expect(api.openingPaymentRequests).toHaveLength(1);
  });

  it('si se corta la respuesta del abono, reintentar manda la misma clave y no cobra dos veces', async () => {
    api.openingBalances.set('ob-9', lostAna());
    await openOpening();
    await press('Recibir abono');
    await fireEvent.changeText(await screen.findByLabelText('Monto que entregó'), '20000');
    api.dropNextAbonoAnswer = true;
    await press(/^Recibir \$\s?20\.000$/);
    await screen.findByText(/No sabemos si el abono quedó\./);
    api.offline = false;

    await press('Reintentar');

    expect(await screen.findByText('Abono recibido: $\u00a020.000 recuperados. Siguen perdidos $\u00a0100.000.')).toBeTruthy();
    expect(api.openingPaymentRequests.map((request) => request.key)).toEqual([api.sentKeys[0], api.sentKeys[0]]);
    expect(api.openingBalances.get('ob-9')?.payments).toHaveLength(1);
  });

  it('un saldo inicial recuperado del todo ya no lleva la marca Perdido', async () => {
    api.openingBalances.set(
      'ob-9',
      lostAna({
        paid: 120_000,
        balance: 0,
        payments: [{ id: 'ab-1', paymentDate: '2026-12-20T15:00:00.000Z', amount: 120_000, paymentMethod: { id: 'pm-1', name: 'Efectivo', type: 'CASH' }, reference: null, notes: null, lockReason: null, recovered: true }],
        writeOff: { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: { id: 'u1', name: 'Luisa' }, lost: 120_000, recovered: 120_000, stillLost: 0 },
      }),
    );
    await openOpening();

    expect(await screen.findByText(/^Estuvo perdido del 15 dic 2026 al 20 dic 2026/)).toBeTruthy();
    expect(screen.queryByText('Perdido')).toBeNull();
  });

  it('el administrador ve la marca y recibe abonos, pero no marca ni deshace', async () => {
    api.role = 'ADMIN';
    api.openingBalances.set('ob-9', lostAna());
    await openOpening();

    expect(await screen.findByText(/^Saldo perdido desde el 15 dic/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deshacer el saldo perdido' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dar por perdido' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Recibir abono' })).toBeTruthy();
  });
});
