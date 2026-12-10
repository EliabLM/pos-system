import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

/** The app opened by someone already signed in, on the list of sales (from the Vender tab). */
async function openSales() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));
}

const row = (number: string) => screen.findByRole('button', { name: new RegExp(`^Venta ${number}`) });
const lastQuery = () => Object.fromEntries(api.saleQueries.at(-1) ?? []);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('lista de ventas', () => {
  it('se abre desde Vender, también sin turno abierto, y muestra número, cliente, total y estado', async () => {
    api.sales = [
      sale('A-000003', { total: 12000, customer: { id: 'c1', name: 'Carlos Gómez' } }),
      sale('A-000002', { status: 'CREDIT', balance: 4000, dueDate: '2027-01-15' }),
      sale('A-000001', { status: 'CANCELLED' }),
    ];

    await openSales();

    const paid = within(await row('A-000003'));
    expect(paid.getByText('Carlos Gómez', { exact: false })).toBeTruthy();
    expect(paid.getByText(money.format(12000))).toBeTruthy();
    expect(paid.getByText('Pagada')).toBeTruthy();
    const credit = within(await row('A-000002'));
    expect(credit.getByText('A crédito')).toBeTruthy();
    expect(credit.getByText(`Debe ${money.format(4000)}`)).toBeTruthy();
    expect(within(await row('A-000001')).getByText('Anulada')).toBeTruthy();
  });

  it('marca las vencidas con la fecha en que vencieron', async () => {
    api.sales = [sale('A-000001', { status: 'CREDIT', overdue: true, balance: 5000, dueDate: '2026-04-01' })];

    await openSales();

    const overdue = within(await row('A-000001'));
    expect(overdue.getByText('Vencida')).toBeTruthy();
    expect(overdue.getByText('Venció el 01/04/2026')).toBeTruthy();
  });

  it('filtra por estado en la API', async () => {
    api.sales = [
      sale('A-000002'),
      sale('A-000001', { status: 'CREDIT', overdue: true, balance: 5000, dueDate: '2026-04-01' }),
    ];
    await openSales();
    await row('A-000002');

    await fireEvent.press(screen.getByRole('radio', { name: 'Vencidas' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Venta A-000002/ })).toBeNull());
    expect(await row('A-000001')).toBeTruthy();
    expect(lastQuery().status).toBe('OVERDUE');

    await fireEvent.press(screen.getByRole('radio', { name: 'Todas' }));
    expect(await row('A-000002')).toBeTruthy();
  });

  it.each([
    ['Pagadas', 'PAID'],
    ['A crédito', 'CREDIT'],
    ['Anuladas', 'CANCELLED'],
  ])('el filtro «%s» pide %s', async (label, status) => {
    await openSales();

    await fireEvent.press(await screen.findByRole('radio', { name: label }));

    await waitFor(() => expect(lastQuery().status).toBe(status));
  });

  it('filtra por fechas cuando el día está completo', async () => {
    api.sales = [
      sale('A-000002', { saleDate: '2026-12-05T15:00:00.000Z' }),
      sale('A-000001', { saleDate: '2026-12-01T15:00:00.000Z' }),
    ];
    await openSales();
    await row('A-000001');

    await fireEvent.changeText(screen.getByLabelText('Desde'), '02/12');
    expect(screen.getByText('Escribe las fechas como DD/MM/AAAA')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Desde'), '02/12/2026');
    await fireEvent.changeText(screen.getByLabelText('Hasta'), '06/12/2026');

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Venta A-000001/ })).toBeNull());
    expect(await row('A-000002')).toBeTruthy();
    expect(lastQuery()).toMatchObject({ from: '2026-12-02', to: '2026-12-06' });
  });

  it('el propietario con varias tiendas filtra por tienda', async () => {
    api.stores = [
      { id: 's1', name: 'Centro' },
      { id: 's2', name: 'Norte' },
    ];
    api.sales = [
      sale('N-000001', { store: { id: 's2', name: 'Norte' } }),
      sale('A-000001', { store: { id: 's1', name: 'Centro' } }),
    ];
    await openSales();
    await row('A-000001');

    await fireEvent.press(await screen.findByRole('radio', { name: 'Norte' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Venta A-000001/ })).toBeNull());
    expect(await row('N-000001')).toBeTruthy();
    expect(lastQuery().storeId).toBe('s2');
  });

  it('el administrador no elige tienda', async () => {
    api.role = 'ADMIN';
    api.stores = [
      { id: 's1', name: 'Centro' },
      { id: 's2', name: 'Norte' },
    ];
    api.sales = [sale('A-000001')];

    await openSales();
    await row('A-000001');

    expect(screen.queryByRole('radio', { name: 'Todas las tiendas' })).toBeNull();
    expect(api.requests).not.toContain('GET /api/v1/stores');
  });

  it('carga más ventas al deslizar', async () => {
    api.pageSize = 2;
    api.sales = ['A-000003', 'A-000002', 'A-000001'].map((number) => sale(number));
    await openSales();
    await row('A-000002');
    expect(screen.queryByRole('button', { name: /^Venta A-000001/ })).toBeNull();

    await fireEvent(screen.getByLabelText('Lista de ventas'), 'endReached');

    expect(await row('A-000001')).toBeTruthy();
    expect(api.saleQueries.map((query) => query.get('cursor'))).toEqual([null, '2']);
  });

  it('sin ventas lo dice, y con filtros dice que ninguna los cumple', async () => {
    await openSales();
    expect(await screen.findByText('Todavía no hay ventas')).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Anuladas' }));

    expect(await screen.findByText('No hay ventas con esos filtros')).toBeTruthy();
  });

  it('sin conexión lo avisa y deja reintentar', async () => {
    api.sales = [sale('A-000001')];
    api.offlinePaths.add('/api/v1/sales');
    await openSales();
    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 3000 })).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await row('A-000001')).toBeTruthy();
  });
});

describe('detalle de una venta', () => {
  const credit = sale('A-000007', {
    status: 'CREDIT',
    dueDate: '2027-01-15',
    total: 17000,
    paid: 2000,
    balance: 15000,
    seller: { id: 'v1', name: 'Marta Vendedora' },
    customer: { id: 'c1', name: 'Carlos Gómez' },
    notes: 'Paga la quincena',
    items: [
      { id: 'i1', productId: 'p1', productName: 'Arroz', quantity: 2, unitPrice: 2500, subtotal: 5000 },
      { id: 'i2', productId: 'p2', productName: 'Aceite', quantity: 1, unitPrice: 12000, subtotal: 12000 },
    ],
    payments: [
      {
        id: 'pg1',
        amount: 2000,
        reference: 'TRF-9',
        paymentDate: '2026-12-09T15:00:00.000Z',
        shiftId: 't1',
        paymentMethod: { id: 'm1', name: 'Transferencia', type: 'TRANSFER' },
      },
    ],
  });

  it('muestra productos, pagos, saldo por cobrar, vendedor y cliente, sin acciones', async () => {
    api.sales = [credit];
    await openSales();

    await fireEvent.press(await row('A-000007'));

    expect(await screen.findByRole('header', { name: 'Venta A-000007' })).toBeTruthy();
    expect(screen.getByLabelText('Estado: A crédito')).toBeTruthy();
    expect(screen.getByLabelText('Vendedor: Marta Vendedora')).toBeTruthy();
    expect(screen.getByLabelText('Cliente: Carlos Gómez')).toBeTruthy();
    expect(screen.getByLabelText('Vence: 15/01/2027')).toBeTruthy();
    expect(screen.getByText('Arroz')).toBeTruthy();
    expect(screen.getByText(`2 × ${money.format(2500)}`)).toBeTruthy();
    expect(screen.getByText('Aceite')).toBeTruthy();
    expect(screen.getByText('Transferencia')).toBeTruthy();
    expect(screen.getByText('TRF-9', { exact: false })).toBeTruthy();
    expect(screen.getByLabelText(`Total: ${money.format(17000)}`)).toBeTruthy();
    expect(screen.getByLabelText(`Pagado: ${money.format(2000)}`)).toBeTruthy();
    expect(screen.getByLabelText(`Saldo por cobrar: ${money.format(15000)}`)).toBeTruthy();
    expect(screen.getByText('Paga la quincena')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abonar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
  });

  it('una venta vencida, sin cliente y sin pagos lo dice', async () => {
    api.sales = [sale('A-000001', { status: 'CREDIT', overdue: true, dueDate: '2026-04-01', paid: 0, balance: 5000, payments: [] })];
    await openSales();

    await fireEvent.press(await row('A-000001'));

    expect(await screen.findByLabelText('Estado: Vencida')).toBeTruthy();
    expect(screen.getByLabelText('Venció: 01/04/2026')).toBeTruthy();
    expect(screen.getByLabelText('Cliente: Sin cliente')).toBeTruthy();
    expect(screen.getByText('Sin pagos')).toBeTruthy();
  });

  it('sin conexión lo avisa y deja reintentar', async () => {
    api.sales = [credit];
    api.offlinePaths.add(`/api/v1/sales/${credit.id}`);
    await openSales();
    await fireEvent.press(await row('A-000007'));
    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 3000 })).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('header', { name: 'Venta A-000007' })).toBeTruthy();
  });
});
