import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import { closingShift, fakeApi, ME, openShift, PASSWORD, paymentMethod, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

/** A venta a crédito of 17,000 with 15,000 still to collect. */
const credit = () =>
  sale('A-000007', { status: 'CREDIT', dueDate: '2027-01-15', total: 17000, paid: 2000, balance: 15000, payments: [] });

/** The app opened by someone already signed in, on the detail of the sale A-000007. */
async function openSale() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Venta A-000007/ }));
  await screen.findByRole('header', { name: 'Venta A-000007' });
}

const typeAmount = async (text: string) => fireEvent.changeText(await screen.findByLabelText('Monto del abono'), text);
const register = () => fireEvent.press(screen.getByRole('button', { name: 'Registrar abono' }));
const balanceRow = (amount: number) => screen.findByLabelText(`Saldo por cobrar: ${money.format(amount)}`);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  api.sales = [credit()];
  api.currentShift = openShift('Caja 1');
  api.paymentMethods = [
    paymentMethod('Efectivo', 'CASH'),
    paymentMethod('Transferencia', 'TRANSFER'),
    paymentMethod('Crédito', 'CREDIT'),
  ];
  await signOut();
  queryClient.clear();
});

describe('abonar desde el detalle de una venta', () => {
  it('registra el abono con el medio elegido y muestra el saldo que queda', async () => {
    await openSale();
    await typeAmount('4.000');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Transferencia' }));
    await fireEvent.changeText(screen.getByLabelText('Referencia (opcional)'), 'TRF-1');

    await register();

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    expect(await balanceRow(11000)).toBeTruthy();
    expect(api.abonoRequests).toEqual([
      {
        saleId: 'v-A-000007',
        key: expect.any(String),
        body: { paymentMethodId: 'pm-Transferencia', amount: 4000, reference: 'TRF-1' },
      },
    ]);
    // Ready for another one.
    expect(screen.getByLabelText('Monto del abono').props.value).toBe('');
  });

  it('propone efectivo y no ofrece el medio Crédito', async () => {
    await openSale();
    await typeAmount('1000');

    expect(await screen.findByRole('radio', { name: 'Efectivo' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
  });

  it('al completar el saldo la venta queda pagada y ya no se puede abonar', async () => {
    await openSale();
    await typeAmount('15000');
    await screen.findByRole('radio', { name: 'Efectivo' });

    await register();

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    expect(await screen.findByLabelText('Estado: Pagada')).toBeTruthy();
    expect(screen.queryByLabelText('Monto del abono')).toBeNull();
  });

  it.each([
    ['', 'Escribe un monto mayor que cero'],
    ['0', 'Escribe un monto mayor que cero'],
    ['15001', `El abono no puede superar el saldo por cobrar (${money.format(15000)})`],
  ])('con el monto «%s» no envía nada y dice por qué', async (text, message) => {
    await openSale();
    await typeAmount(text);
    await screen.findByRole('radio', { name: 'Efectivo' });

    await register();

    expect(await screen.findByText(message)).toBeTruthy();
    expect(api.abonoRequests).toEqual([]);
  });

  it('muestra lo que responde la API cuando lo rechaza', async () => {
    api.rejectAbonos = 'Método de pago no válido';
    await openSale();
    await typeAmount('1000');
    await screen.findByRole('radio', { name: 'Efectivo' });

    await register();

    expect(await screen.findByText('Método de pago no válido')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('sin turno abierto invita a abrirlo en la pestaña Turno', async () => {
    api.currentShift = null;

    await openSale();

    expect(await screen.findByText('Abre un turno para abonar')).toBeTruthy();
    expect(screen.queryByLabelText('Monto del abono')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Ir a Turno' }));
    expect(await screen.findByRole('button', { name: /^Turno, tab/, selected: true })).toBeTruthy();
  });

  it('con el turno en cierre no deja abonar', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });

    await openSale();

    expect(await screen.findByText('Este turno está en cierre')).toBeTruthy();
    expect(screen.queryByLabelText('Monto del abono')).toBeNull();
  });

  it.each([
    ['pagada', sale('A-000007')],
    ['anulada', sale('A-000007', { status: 'CANCELLED' })],
  ])('una venta %s no se abona', async (_label, found) => {
    api.sales = [found];

    await openSale();

    expect(screen.queryByText('Abonar')).toBeNull();
  });

  it('sin conexión avisa, y al reintentar envía la misma clave', async () => {
    await openSale();
    await typeAmount('4000');
    await screen.findByRole('radio', { name: 'Efectivo' });
    api.offline = true;

    await register();

    expect(await screen.findByText(/No se pudo conectar/)).toBeTruthy();
    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    expect(new Set(api.sentKeys).size).toBe(1);
    expect(api.sentKeys).toHaveLength(2);
  });

  it.each([
    ['una parte', '4000', 11000],
    ['todo el saldo', '15000', 0],
  ])('si se corta la respuesta de un abono de %s, reintentar no lo duplica', async (_label, text, left) => {
    await openSale();
    await typeAmount(text);
    await screen.findByRole('radio', { name: 'Efectivo' });
    api.dropNextAbonoAnswer = true;

    await register();
    await screen.findByText(/No se pudo conectar/);
    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    expect(await balanceRow(left)).toBeTruthy();
    expect(api.abonoRequests.map((request) => request.key)).toEqual([api.sentKeys[0], api.sentKeys[0]]);
    expect(api.sales[0]?.payments).toHaveLength(1);
  });

  it('tras un error del servidor reintenta con la misma clave aunque la venta ya se vea pagada', async () => {
    await openSale();
    await typeAmount('15000');
    await screen.findByRole('radio', { name: 'Efectivo' });
    api.failNextWriteAnswer = 500;

    await register();
    // The sale is read again and already shows the abono the answer did not confirm.
    await screen.findByLabelText('Estado: Pagada');
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    await waitFor(() => expect(api.abonoRequests).toHaveLength(2));
    expect(new Set(api.abonoRequests.map((request) => request.key)).size).toBe(1);
    expect(api.sales[0]?.payments).toHaveLength(1);
  });
});
