import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import {
  customer,
  customerDetail,
  fakeApi,
  ME,
  openShift,
  PASSWORD,
  paymentMethod,
  sale,
} from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;
const ana = customer('Ana', 'Ruiz');
const BALANCE_PATH = `/api/v1/customers/${ana.id}/balance`;

const owed = (number: string, fields: Parameters<typeof sale>[1]) =>
  sale(number, { status: 'CREDIT', total: 10000, customer: { id: ana.id, name: 'Ana Ruiz' }, payments: [], ...fields });
const overdue = owed('A-000001', { overdue: true, dueDate: '2026-04-01', paid: 2000, balance: 8000 });
const later = owed('A-000002', { dueDate: '2999-01-15', paid: 0, balance: 10000 });

/** The app opened by someone already signed in, on the detail of Ana Ruiz. */
async function openCustomer() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Clientes, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ana Ruiz' }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  api.customers = [ana];
  api.customerDetails.set(ana.id, customerDetail('Ana', 'Ruiz'));
  api.balances.set(ana.id, {
    balance: 18000,
    sales: [overdue, later],
    payments: [
      {
        id: 'ab-1',
        amount: 2000,
        reference: null,
        paymentDate: '2026-12-09T15:00:00.000Z',
        paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo', type: 'CASH' },
        sale: { id: overdue.id, saleNumber: overdue.saleNumber },
      },
    ],
  });
  await signOut();
  queryClient.clear();
});

describe('saldo por cobrar del cliente', () => {
  it('muestra lo que debe, sus ventas a crédito con las vencidas marcadas y sus abonos', async () => {
    await openCustomer();

    expect(await screen.findByLabelText(`Saldo por cobrar: ${money.format(18000)}`)).toBeTruthy();
    const first = within(screen.getByRole('button', { name: /^Venta A-000001/ }));
    expect(first.getByText('Vencida')).toBeTruthy();
    expect(first.getByText('Venció el 01/04/2026')).toBeTruthy();
    expect(first.getByText(`Debe ${money.format(8000)}`)).toBeTruthy();
    const second = within(screen.getByRole('button', { name: /^Venta A-000002/ }));
    expect(second.queryByText('Vencida')).toBeNull();
    expect(second.getByText('Vence el 15/01/2999')).toBeTruthy();
    const abono = within(screen.getByLabelText(`Abono de ${money.format(2000)} a la venta A-000001`));
    expect(abono.getByText('Efectivo', { exact: false })).toBeTruthy();
  });

  it('sin nada por cobrar lo dice', async () => {
    api.balances.clear();

    await openCustomer();

    expect(await screen.findByLabelText(`Saldo por cobrar: ${money.format(0)}`)).toBeTruthy();
    expect(screen.getByText('No tiene ventas a crédito por cobrar')).toBeTruthy();
    expect(screen.getByText('Sin abonos')).toBeTruthy();
  });

  it('abre la venta, abona y al volver el saldo está al día', async () => {
    api.sales = [overdue];
    api.currentShift = openShift('Caja 1');
    api.paymentMethods = [paymentMethod('Efectivo', 'CASH')];
    await openCustomer();
    await fireEvent.press(await screen.findByRole('button', { name: /^Venta A-000001/ }));
    await fireEvent.changeText(await screen.findByLabelText('Monto del abono'), '8000');
    await screen.findByRole('radio', { name: 'Efectivo' });
    const before = api.requests.filter((request) => request === `GET ${BALANCE_PATH}`).length;
    api.balances.set(ana.id, { balance: 10000, sales: [later], payments: [] });

    await fireEvent.press(screen.getByRole('button', { name: 'Registrar abono' }));

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    await act(async () => router.back());
    expect(await screen.findByLabelText(`Saldo por cobrar: ${money.format(10000)}`)).toBeTruthy();
    expect(api.requests.filter((request) => request === `GET ${BALANCE_PATH}`).length).toBeGreaterThan(before);
  });

  it('si el saldo no carga, los datos del cliente siguen y deja reintentar', async () => {
    api.offlinePaths.add(BALANCE_PATH);
    await openCustomer();
    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Teléfono')).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByLabelText(`Saldo por cobrar: ${money.format(18000)}`)).toBeTruthy();
  });
});
