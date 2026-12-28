import { beforeEach, describe, expect, it } from '@jest/globals';
import type { AccountsReceivable, CustomerAccount, CustomerReceivable } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { customerDetail, fakeApi, ME, openShift, PASSWORD, paymentMethod, sale, shop } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

const person = (firstName: string, lastName: string, fields: Partial<NonNullable<CustomerReceivable['customer']>> = {}) => ({
  id: `c-${firstName}`,
  firstName,
  lastName,
  document: null,
  documentType: null,
  phone: null,
  isActive: true,
  ...fields,
});

const row = (customer: CustomerReceivable['customer'], fields: Partial<CustomerReceivable>): CustomerReceivable => ({
  customer,
  balance: 0,
  overdue: 0,
  salesCount: 1,
  openingBalancesCount: 0,
  oldestDueDate: null,
  ...fields,
});

const summary: AccountsReceivable['summary'] = {
  total: 2_100_000,
  overdue: 1_280_000,
  customers: 6,
  overdueCustomers: 4,
  withoutCustomer: { balance: 260_000, overdue: 260_000 },
  openingBalances: { balance: 150_000, overdue: 0, count: 1 },
  upcoming: { amount: 620_000, count: 3, from: '2026-12-28', to: '2027-01-04' },
};

const ROWS: CustomerReceivable[] = [
  row(person('Ferretería', 'El Clavo', { isActive: false }), { balance: 640_000, overdue: 640_000, salesCount: 3, oldestDueDate: '2026-10-02' }),
  row(person('Rosa', 'Díaz'), { balance: 450_000, overdue: 300_000, salesCount: 2, oldestDueDate: '2026-11-27' }),
  row(person('Marta', 'Gómez', { document: '1.047.392.115', documentType: 'CC', phone: '300 482 1937' }), { balance: 250_000, overdue: 80_000, salesCount: 3, oldestDueDate: '2026-12-12' }),
  row(null, { balance: 260_000, overdue: 260_000, salesCount: 2, oldestDueDate: '2026-12-18' }),
  row(person('Jorge', 'Pineda'), { balance: 350_000, oldestDueDate: '2026-12-31' }),
  row(person('Carmen', 'Ruiz'), { balance: 150_000, salesCount: 0, openingBalancesCount: 1, oldestDueDate: '2027-01-15' }),
];

const centro = { id: 's-Centro', name: 'Tienda Centro' };
const norte = { id: 's-Norte', name: 'Tienda Norte' };

const martaAccount = (fields: Partial<CustomerAccount> = {}): CustomerAccount => ({
  customer: { ...person('Marta', 'Gómez', { document: '1.047.392.115', documentType: 'CC', phone: '300 482 1937' }), createdAt: '2025-03-10T15:00:00.000Z' },
  store: null,
  summary: { balance: 250_000, overdue: 80_000, salesCount: 3, openingBalancesCount: 0, storesCount: 2, upcoming: { amount: 120_000, count: 1, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    { kind: 'SALE', saleId: 'v-V-0961', saleNumber: 'V-0961', openingBalanceId: null, saleDate: '2026-11-20', dueDate: '2026-12-12', total: 180_000, paid: 100_000, balance: 80_000, state: 'OVERDUE', store: centro },
    { kind: 'SALE', saleId: 'v-V-1002', saleNumber: 'V-1002', openingBalanceId: null, saleDate: '2026-12-20', dueDate: '2027-01-02', total: 120_000, paid: 0, balance: 120_000, state: 'UPCOMING', store: norte },
    { kind: 'SALE', saleId: 'v-V-1031', saleNumber: 'V-1031', openingBalanceId: null, saleDate: '2026-12-22', dueDate: '2027-01-20', total: 50_000, paid: 0, balance: 50_000, state: 'LATER', store: centro },
  ],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
  payments: [
    { id: 'ab-1', paymentDate: '2026-12-05T15:00:00.000Z', amount: 100_000, allocationId: null, paymentMethod: { id: 'pm-1', name: 'Efectivo', type: 'CASH' }, sale: { id: 'v-V-0961', saleNumber: 'V-0961' }, openingBalance: null, store: centro },
  ],
  ...fields,
});

const carmenAccount = (): CustomerAccount => ({
  customer: { ...person('Carmen', 'Ruiz'), createdAt: '2026-01-10T15:00:00.000Z' },
  store: null,
  summary: { balance: 150_000, overdue: 0, salesCount: 0, openingBalancesCount: 1, storesCount: 1, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    { kind: 'OPENING_BALANCE', saleId: null, saleNumber: null, openingBalanceId: 'ob-1', saleDate: '2026-12-01', dueDate: '2027-01-15', total: 150_000, paid: 0, balance: 150_000, state: 'LATER', store: centro },
  ],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
  payments: [
    { id: 'ab-9', paymentDate: '2026-12-10T15:00:00.000Z', amount: 50_000, allocationId: null, paymentMethod: { id: 'pm-1', name: 'Transferencia', type: 'TRANSFER' }, sale: null, openingBalance: { id: 'ob-1' }, store: centro },
  ],
});

const withoutCustomerAccount = (): CustomerAccount => ({
  customer: null,
  store: null,
  summary: { balance: 260_000, overdue: 260_000, salesCount: 2, openingBalancesCount: 0, storesCount: 2, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    { kind: 'SALE', saleId: 'v-V-0944', saleNumber: 'V-0944', openingBalanceId: null, saleDate: '2026-11-18', dueDate: '2026-12-18', total: 180_000, paid: 0, balance: 180_000, state: 'OVERDUE', store: centro },
    { kind: 'SALE', saleId: 'v-V-0957', saleNumber: 'V-0957', openingBalanceId: null, saleDate: '2026-11-25', dueDate: '2026-12-25', total: 80_000, paid: 0, balance: 80_000, state: 'OVERDUE', store: norte },
  ],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
  payments: [],
});

async function openList() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/accounts-receivable' });
}

async function openAccount(target: string) {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/accounts-receivable/${target}` });
}

beforeEach(async () => {
  api = fakeApi();
  api.stores = [shop('Tienda Centro'), shop('Tienda Norte')].map((store) => ({ ...store, id: `s-${store.name.replace('Tienda ', '')}` }));
  api.receivable = { store: null, summary, customers: ROWS };
  api.customerAccounts.set('c-Marta', martaAccount());
  api.customerAccounts.set('c-Carmen', carmenAccount());
  api.customerAccounts.set('without-customer', withoutCustomerAccount());
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Más', () => {
  it.each(['OWNER', 'ADMIN'] as const)('%s ve Cuentas por cobrar y entra', async (role) => {
    api.role = role;
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Cuentas por cobrar,/ }));

    expect(await screen.findByLabelText(/^Total por cobrar: /)).toBeTruthy();
  });
});

describe('Cuentas por cobrar', () => {
  it('muestra el total, lo vencido y los próximos 7 días con las cifras de la API', async () => {
    await openList();

    expect(await screen.findByLabelText(/^Total por cobrar: \$\s?2\.100\.000$/)).toBeTruthy();
    expect(screen.getByText('6 clientes · incluye saldos iniciales')).toBeTruthy();
    expect(screen.getByLabelText(/^Vencido: \$\s?1\.280\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Próximos 7 días: \$\s?620\.000$/)).toBeTruthy();
  });

  it('lista un cliente por fila en el orden de la API, con Sin cliente y el desactivado', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);

    const rows = screen.getAllByRole('button', { name: /, saldo / });
    expect(rows.map((item) => String(item.props.accessibilityLabel).split(',')[0])).toEqual([
      'Ferretería El Clavo',
      'Rosa Díaz',
      'Marta Gómez',
      'Sin cliente',
      'Jorge Pineda',
      'Carmen Ruiz',
    ]);
    const marta = within(rows[2]!);
    expect(marta.getByText('Desde el 12 dic · 3 ventas')).toBeTruthy();
    expect(marta.getByText(/^Vencido \$\s?80\.000$/)).toBeTruthy();
    expect(marta.getByText(/^\$\s?250\.000$/)).toBeTruthy();
    expect(within(rows[0]!).getByText('Desactivado')).toBeTruthy();
    expect(within(rows[4]!).getByText('Vence el 31 dic · 1 venta')).toBeTruthy();
    expect(within(rows[4]!).queryByText(/^Vencido/)).toBeNull();
    expect(within(rows[5]!).getByText('Vence el 15 ene · 1 saldo inicial')).toBeTruthy();
    expect(screen.getByText(/6 clientes · primero lo vencido/)).toBeTruthy();
  });

  it('Vencidos deja a quien debe algo vencido y Todos los devuelve', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);

    await press('Vencidos');
    expect(screen.queryByRole('button', { name: /^Jorge Pineda,/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Carmen Ruiz,/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Rosa Díaz,/ })).toBeTruthy();
    expect(screen.getByText(/^4 clientes · primero lo vencido/)).toBeTruthy();

    await press('Todos');
    expect(screen.getByRole('button', { name: /^Jorge Pineda,/ })).toBeTruthy();
  });

  it('el buscador pide a la API por nombre, documento o teléfono', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    api.receivable = { store: null, summary, customers: [ROWS[2]!] };

    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), '300 482');

    await waitFor(() => expect(api.receivableQueries.at(-1)?.get('search')).toBe('300 482'));
    expect(await screen.findByRole('button', { name: /^Marta Gómez,/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Rosa Díaz,/ })).toBeNull();
  });

  it('una búsqueda sin resultados lo dice sin esconder las cifras', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    api.receivable = { store: null, summary, customers: [] };

    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'zzz');

    expect(await screen.findByText('Ningún cliente coincide con «zzz».')).toBeTruthy();
    expect(screen.getByLabelText(/^Total por cobrar: /)).toBeTruthy();
  });

  it('el propietario filtra por tienda y la API devuelve solo esa tienda', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    api.receivable = { store: centro, summary: { ...summary, total: 1_100_000, overdue: 900_000, customers: 2, openingBalances: null }, customers: ROWS.slice(0, 2) };

    await press(/^Tienda: Todas las tiendas/);
    await press('Tienda Centro');

    await waitFor(() => expect(api.receivableQueries.at(-1)?.get('storeId')).toBe('s-Centro'));
    expect(await screen.findByLabelText(/^Total por cobrar: \$\s?1\.100\.000$/)).toBeTruthy();
    expect(screen.getByText('2 clientes · Tienda Centro')).toBeTruthy();
    expect(screen.getByText(/^2 clientes en Tienda Centro · primero lo vencido/)).toBeTruthy();
  });

  it('el administrador ve su tienda, sin selector y sin pedir otra', async () => {
    api.role = 'ADMIN';
    api.receivable = { store: centro, summary: { ...summary, total: 1_100_000, overdue: 900_000, customers: 2, openingBalances: null }, customers: ROWS.slice(0, 2) };
    await openList();

    expect(await screen.findByLabelText(/^Total por cobrar: \$\s?1\.100\.000$/)).toBeTruthy();
    expect(screen.getByText(/Ves solo lo que deben en/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tienda: / })).toBeNull();
    expect(api.receivableQueries.every((query) => !query.has('storeId'))).toBe(true);
  });

  it('sin nadie que deba dice que ningún cliente le debe', async () => {
    api.receivable = {
      store: null,
      summary: { ...summary, total: 0, overdue: 0, customers: 0, overdueCustomers: 0, withoutCustomer: null, openingBalances: null, upcoming: { ...summary.upcoming, amount: 0, count: 0 } },
      customers: [],
    };
    await openList();

    expect(await screen.findByText('Ningún cliente te debe')).toBeTruthy();
    expect(screen.queryByLabelText(/^Total por cobrar/)).toBeNull();
  });

  it('si falla al cargar, dice qué pasó y Reintentar lo pide otra vez', async () => {
    api.failReceivable = 500;
    await openList();

    expect(await screen.findByText('Ocurrió un error inesperado')).toBeTruthy();
    api.failReceivable = null;
    await press('Reintentar');

    expect(await screen.findByLabelText(/^Total por cobrar: \$\s?2\.100\.000$/)).toBeTruthy();
  });

  it('sin conexión muestra el aviso de red', async () => {
    api.offlinePaths.add('/api/v1/accounts-receivable');
    await openList();

    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('cada fila abre la cuenta de su cliente y Sin cliente la suya', async () => {
    await openList();
    await press(/^Marta Gómez,/);
    expect(screen).toHavePathname('/accounts-receivable/c-Marta');

    await renderRouter('./src/app', { initialUrl: '/accounts-receivable' });
    await press(/^Sin cliente,/);
    expect(screen).toHavePathname('/accounts-receivable/sin-cliente');
  });
});

describe('Cuentas por cobrar al cambiar de tienda o de búsqueda', () => {
  const centroView = (customers: CustomerReceivable[]): AccountsReceivable => ({
    store: centro,
    summary: { ...summary, total: 1_100_000, overdue: 900_000, customers: customers.length, openingBalances: null },
    customers,
  });

  it('mientras llega la tienda nueva no deja filas, pie ni cifras de la anterior', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    let release = () => {};
    api.holdReceivable = new Promise<void>((resolve) => (release = resolve));
    api.receivable = centroView(ROWS.slice(0, 2));

    await press(/^Tienda: Todas las tiendas/);
    await press('Tienda Centro');

    expect(await screen.findByLabelText('Cargando clientes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Marta Gómez,/ })).toBeNull();
    expect(screen.queryByText(/primero lo vencido/)).toBeNull();
    expect(screen.queryByLabelText(/^Total por cobrar/)).toBeNull();
    expect(screen.getByLabelText('Buscar cliente')).toBeTruthy();

    await act(async () => release());
    expect(await screen.findByText(/^2 clientes en Tienda Centro · primero lo vencido/)).toBeTruthy();
    expect(screen.queryByLabelText('Cargando clientes')).toBeNull();
  });

  it('mientras llega una búsqueda no muestra Nadie te debe ni las filas de antes', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    let release = () => {};
    api.holdReceivable = new Promise<void>((resolve) => (release = resolve));
    api.receivable = { store: null, summary, customers: [] };

    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'zzz');

    expect(await screen.findByLabelText('Cargando clientes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Rosa Díaz,/ })).toBeNull();
    expect(screen.queryByText('Nadie te debe.')).toBeNull();
    expect(screen.queryByText(/Ningún cliente coincide/)).toBeNull();

    await act(async () => release());
    expect(await screen.findByText('Ningún cliente coincide con «zzz».')).toBeTruthy();
  });

  it('si falla la tienda nueva, el buscador y el selector siguen y se puede escoger otra', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    api.failReceivable = 404;

    await press(/^Tienda: Todas las tiendas/);
    await press('Tienda Centro');

    expect(await screen.findByText('Ocurrió un error inesperado')).toBeTruthy();
    expect(screen.getByLabelText('Buscar cliente')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Marta Gómez,/ })).toBeNull();

    api.failReceivable = null;
    api.receivable = { ...centroView(ROWS.slice(0, 2)), store: norte };
    await press(/^Tienda: Tienda Centro/);
    await press('Tienda Norte');
    await waitFor(() => expect(api.receivableQueries.at(-1)?.get('storeId')).toBe('s-Norte'));
    expect(await screen.findByLabelText(/^Total por cobrar/)).toBeTruthy();
  });

  it('si falla una búsqueda, el buscador sigue con lo escrito y Reintentar la pide otra vez', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);
    api.failReceivable = 500;

    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'mar');

    expect(await screen.findByText('Ocurrió un error inesperado')).toBeTruthy();
    expect(screen.getByLabelText('Buscar cliente').props.value).toBe('mar');

    api.failReceivable = null;
    api.receivable = { store: null, summary, customers: [ROWS[2]!] };
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: /^Marta Gómez,/ })).toBeTruthy();
    expect(api.receivableQueries.at(-1)?.get('search')).toBe('mar');
  });

  it('el buscador acepta hasta 100 letras, como la API', async () => {
    await openList();
    await screen.findByLabelText(/^Total por cobrar/);

    expect(screen.getByLabelText('Buscar cliente').props.maxLength).toBe(100);
  });
});

describe('Cuenta de un cliente', () => {
  it('muestra el saldo, lo vencido y lo próximo con las cifras de la API', async () => {
    await openAccount('c-Marta');

    expect(await screen.findByRole('header', { name: 'Marta Gómez' })).toBeTruthy();
    expect(screen.getByText('CC 1.047.392.115 · 300 482 1937')).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por cobrar: \$\s?250\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Vencido \$\s?80\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Próximos 7 días: \$\s?120\.000$/)).toBeTruthy();
  });

  it('lista lo que debe con su estado y sus abonos', async () => {
    await openAccount('c-Marta');

    const first = within(await screen.findByRole('button', { name: /^Venta V-0961,/ }));
    expect(first.getByText('V-0961 · Tienda Centro')).toBeTruthy();
    expect(first.getByText(/^Venció el 12 dic · abonado \$\s?100\.000 de \$\s?180\.000$/)).toBeTruthy();
    expect(first.getByText('Vencida')).toBeTruthy();
    const second = within(screen.getByRole('button', { name: /^Venta V-1002,/ }));
    expect(second.getByText('Vence pronto')).toBeTruthy();
    expect(second.getByText(/^Vence el 2 ene · de \$\s?120\.000$/)).toBeTruthy();
    expect(within(screen.getByRole('button', { name: /^Venta V-1031,/ })).getByText('Al día')).toBeTruthy();

    const abono = within(screen.getByRole('button', { name: /^Abono de .* a la venta V-0961/ }));
    expect(abono.getByText('5 dic · Efectivo')).toBeTruthy();
    expect(abono.getByText('V-0961 · Tienda Centro')).toBeTruthy();
    expect(abono.getByText(/^\$\s?100\.000$/)).toBeTruthy();
  });

  it('marca «(repartido)» los abonos de un reparto y deja la tienda en el abono suelto', async () => {
    const account = martaAccount();
    const cash = { id: 'pm-1', name: 'Efectivo', type: 'CASH' as const };
    api.customerAccounts.set('c-Marta', {
      ...account,
      payments: [
        { id: 'ab-3', paymentDate: '2026-12-28T15:00:00.000Z', amount: 70_000, allocationId: 'al-1', paymentMethod: cash, sale: { id: 'v-V-1002', saleNumber: 'V-1002' }, openingBalance: null, store: norte },
        { id: 'ab-2', paymentDate: '2026-12-28T15:00:00.000Z', amount: 80_000, allocationId: 'al-1', paymentMethod: cash, sale: { id: 'v-V-0961', saleNumber: 'V-0961' }, openingBalance: null, store: centro },
        ...account.payments,
      ],
    });
    await openAccount('c-Marta');

    const second = within(await screen.findByRole('button', { name: /^Abono de .* a la venta V-1002, .*, Tienda Norte, repartido$/ }));
    expect(second.getByText('V-1002 (repartido)')).toBeTruthy();
    expect(second.getByText(/^\$\s?70\.000$/)).toBeTruthy();
    const first = within(screen.getByRole('button', { name: /^Abono de \$\s?80\.000 a la venta V-0961, .*, Tienda Centro, repartido$/ }));
    expect(first.getByText('V-0961 (repartido)')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: /^Abono de \$\s?100\.000 a la venta V-0961, .*, Tienda Centro$/ })).getByText('V-0961 · Tienda Centro')).toBeTruthy();
  });

  it('abre la venta desde la deuda y desde el abono', async () => {
    await openAccount('c-Marta');
    await press(/^Venta V-1002,/);
    expect(screen).toHavePathname('/sales/v-V-1002');

    await renderRouter('./src/app', { initialUrl: '/accounts-receivable/c-Marta' });
    await press(/^Abono de .* a la venta V-0961/);
    expect(screen).toHavePathname('/sales/v-V-0961');
  });

  it('un saldo inicial aparece con las ventas y suma al saldo', async () => {
    await openAccount('c-Carmen');

    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?150\.000$/)).toBeTruthy();
    const opening = within(screen.getByLabelText(/^Saldo inicial,/));
    expect(opening.getByText('Saldo inicial · Tienda Centro')).toBeTruthy();
    expect(opening.getByText(/^Vence el 15 ene · de \$\s?150\.000$/)).toBeTruthy();
    const payment = within(screen.getByLabelText(/^Abono de .* al saldo inicial/));
    expect(payment.getByText('10 dic · Transferencia')).toBeTruthy();
    expect(payment.getByText('Saldo inicial · Tienda Centro')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Abono de .* al saldo inicial/ })).toBeNull();
  });

  it('Sin cliente explica que son personas distintas', async () => {
    await openAccount('sin-cliente');

    expect(await screen.findByText(/Pueden ser personas distintas/)).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por cobrar: \$\s?260\.000$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Venta V-0944,/ })).toBeTruthy();
    expect(api.accountReads).toEqual(['without-customer']);
  });

  it('al administrador le dice que ve solo su tienda', async () => {
    api.role = 'ADMIN';
    api.customerAccounts.set('c-Marta', martaAccount({ store: centro, debts: martaAccount().debts.filter((debt) => debt.store.id === 's-Centro') }));
    await openAccount('c-Marta');

    expect(await screen.findByText(/Ves solo lo que Marta debe en/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Venta V-1002,/ })).toBeNull();
  });

  it('un cliente desactivado se ve mientras deba', async () => {
    const account = martaAccount();
    api.customerAccounts.set('c-Marta', { ...account, customer: account.customer && { ...account.customer, isActive: false } });
    await openAccount('c-Marta');

    expect(await screen.findByText('Desactivado')).toBeTruthy();
    expect(screen.getByText(/Está desactivado: no se le puede vender/)).toBeTruthy();
  });

  it('si el cliente no debe nada lo dice', async () => {
    const account = martaAccount();
    api.customerAccounts.set('c-Marta', { ...account, debts: [], summary: { ...account.summary, balance: 0, overdue: 0, upcoming: { ...account.summary.upcoming, amount: 0 } } });
    await openAccount('c-Marta');

    expect(await screen.findByText('Marta Gómez no te debe nada.')).toBeTruthy();
  });

  it('si no se encuentra o falla, lo dice y Reintentar lo pide otra vez', async () => {
    await openAccount('c-Nadie');
    expect(await screen.findByText('Cliente no encontrado')).toBeTruthy();

    api.customerAccounts.set('c-Nadie', martaAccount());
    await press('Reintentar');
    expect(await screen.findByLabelText(/^Saldo por cobrar:/)).toBeTruthy();
  });
});

describe('Ficha del cliente', () => {
  const open = async () => {
    api.customers = [{ ...customerDetail('Marta', 'Gómez'), id: 'c-Marta' }];
    api.customerDetails.set('c-Marta', { ...customerDetail('Marta', 'Gómez'), id: 'c-Marta', email: 'marta.gomez@correo.ejemplo' });
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/customers/c-Marta' });
  };

  it('suma ventas y saldos iniciales con el saldo de la cuenta y lleva a ella', async () => {
    await open();

    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?250\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Vencido \$\s?80\.000$/)).toBeTruthy();
    await press(/^Ver cuenta/);

    expect(screen).toHavePathname('/accounts-receivable/c-Marta');
    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?250\.000$/)).toBeTruthy();
  });

  it('un cliente que no debe nada dice $ 0 y no marca vencido', async () => {
    api.customerAccounts.set('c-Marta', martaAccount({ debts: [], payments: [], summary: { ...martaAccount().summary, balance: 0, overdue: 0 } }));
    await open();

    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?0$/)).toBeTruthy();
    expect(screen.queryByText(/^Vencido/)).toBeNull();
  });
  it('si el saldo no carga, los datos del cliente siguen y deja reintentar', async () => {
    api.offlinePaths.add('/api/v1/accounts-receivable/customers/c-Marta');
    await open();
    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText('Correo')).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?250\.000$/)).toBeTruthy();
  });

  it('si al refrescar falla, deja el saldo que se veía y lo avisa', async () => {
    await open();
    await screen.findByLabelText(/^Saldo por cobrar: \$\s?250\.000$/);

    api.failReceivable = 500;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['accounts-receivable'] });
    });

    expect(await screen.findByText(/No se pudo actualizar el saldo/)).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por cobrar: \$\s?250\.000$/)).toBeTruthy();
  });

  it('abre la venta, abona y al volver el saldo está al día', async () => {
    const owed = sale('V-0961', { status: 'CREDIT', total: 180_000, customer: { id: 'c-Marta', name: 'Marta Gómez' }, payments: [], overdue: true, dueDate: '2026-12-12', paid: 100_000, balance: 80_000 });
    api.sales = [owed];
    api.currentShift = openShift('Caja 1');
    api.paymentMethods = [paymentMethod('Efectivo', 'CASH')];
    await open();
    await press(/^Ver cuenta/);
    await press(/^Venta V-0961,/);
    await fireEvent.changeText(await screen.findByLabelText('Monto del abono'), '80000');
    await screen.findByRole('radio', { name: 'Efectivo' });
    const before = api.accountReads.length;
    api.customerAccounts.set('c-Marta', martaAccount({ summary: { ...martaAccount().summary, balance: 170_000, overdue: 0 } }));

    await fireEvent.press(screen.getByRole('button', { name: 'Registrar abono' }));

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    await act(async () => router.back());
    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?170\.000$/)).toBeTruthy();
    expect(api.accountReads.length).toBeGreaterThan(before);
  });
});
