import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, paymentMethod, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const centro = { id: 's1', name: 'Centro' };
const norte = { id: 's2', name: 'Norte' };
const rosa = { id: 'c1', name: 'Rosa Díaz' };
const marta = { id: 'c2', name: 'Marta Gómez' };

const overdue = (number: string, balance: number, fields: Parameters<typeof sale>[1] = {}) =>
  sale(number, { status: 'CREDIT', overdue: true, total: balance, paid: 0, balance, dueDate: '2027-01-05', ...fields });

async function openSales() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));
}

const chooseOverdue = async () => fireEvent.press(await screen.findByRole('radio', { name: 'Vencidas' }));

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  api.stores = [centro, norte];
  await signOut();
  queryClient.clear();
});

describe('total vencido por cobrar en Ventas', () => {
  it('al filtrar por Vencidas muestra el total que entrega la API, de todas las páginas', async () => {
    api.pageSize = 2;
    api.sales = [
      overdue('V-0987', 300000, { customer: rosa }),
      overdue('V-1003', 260000, { store: norte }),
      overdue('V-1011', 150000, { customer: rosa, store: norte }),
      overdue('V-1042', 100000, { customer: marta }),
      overdue('V-1050', 350000, { customer: { id: 'c3', name: 'Jorge Pineda' } }),
      overdue('V-1058', 80000, { customer: { id: 'c4', name: 'Luis Herrera' } }),
    ];
    await openSales();
    await chooseOverdue();

    expect(await screen.findByLabelText("Vencido por cobrar: " + money.format(1240000))).toBeTruthy();
    expect(screen.getByText('Vencido por cobrar')).toBeTruthy();
    expect(screen.getByText('6 ventas de 4 clientes y 1 sin cliente')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Venta V-1042/ })).toBeNull();
  });

  it('con otro estado no aparece', async () => {
    api.sales = [overdue('V-0987', 300000, { customer: rosa })];
    await openSales();
    await screen.findByRole('button', { name: /^Venta V-0987/ });

    expect(screen.queryByText('Vencido por cobrar')).toBeNull();

    await chooseOverdue();
    await screen.findByText('Vencido por cobrar');
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));

    await waitFor(() => expect(screen.queryByText('Vencido por cobrar')).toBeNull());
  });

  it('cambia con la tienda y la nombra', async () => {
    api.sales = [
      overdue('V-0987', 300000, { customer: rosa }),
      overdue('V-1042', 100000, { customer: marta }),
      overdue('V-1003', 260000, { store: norte }),
    ];
    await openSales();
    await chooseOverdue();
    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(660000))).toBeTruthy();

    await fireEvent.press(await screen.findByRole('radio', { name: 'Centro' }));

    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(400000))).toBeTruthy();
    expect(screen.getByText('2 ventas de 2 clientes · Centro')).toBeTruthy();
  });

  it('cambia con las fechas', async () => {
    api.sales = [
      overdue('V-0001', 300000, { customer: rosa, saleDate: '2026-12-12T15:00:00.000Z' }),
      overdue('V-0002', 100000, { customer: marta, saleDate: '2026-12-29T15:00:00.000Z' }),
    ];
    await openSales();
    await chooseOverdue();
    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(400000))).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Desde'), '20/12/2026');

    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(100000))).toBeTruthy();
    expect(screen.getByText('1 venta de 1 cliente')).toBeTruthy();
  });

  it('al administrador le dice que es el de su tienda', async () => {
    api.role = 'ADMIN';
    api.store = centro;
    api.sales = [overdue('V-0987', 300000, { customer: rosa }), overdue('V-1042', 100000, { customer: marta })];
    await openSales();
    await chooseOverdue();

    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(400000))).toBeTruthy();
    expect(screen.getByText('Vencido por cobrar en Centro')).toBeTruthy();
    expect(screen.getByText('2 ventas de 2 clientes')).toBeTruthy();
  });

  it('sin ventas vencidas lo dice en lugar del total', async () => {
    api.sales = [sale('A-000001')];
    await openSales();
    await chooseOverdue();

    expect(await screen.findByText('Nada vencido por cobrar')).toBeTruthy();
    expect(screen.queryByText('Vencido por cobrar')).toBeNull();
  });

  it('mientras llega el total de otros filtros no muestra el anterior', async () => {
    api.sales = [overdue('V-0987', 300000, { customer: rosa }), overdue('V-1003', 260000, { store: norte })];
    await openSales();
    await chooseOverdue();
    await screen.findByLabelText('Vencido por cobrar: ' + money.format(560000));
    api.delayMs = 300;

    await fireEvent.press(await screen.findByRole('radio', { name: 'Norte' }));

    expect(await screen.findByLabelText('Vencido por cobrar: cargando')).toBeTruthy();
    expect(screen.queryByText(money.format(560000))).toBeNull();
    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(260000))).toBeTruthy();
  });

  it('si el total no se puede recalcular, la lista sigue y deja reintentar', async () => {
    api.sales = [overdue('V-0987', 300000, { customer: rosa })];
    await openSales();
    await chooseOverdue();
    await screen.findByLabelText('Vencido por cobrar: ' + money.format(300000));
    api.offlinePaths.add('/api/v1/sales');

    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
    });

    expect(await screen.findByText('No se pudo calcular el total vencido. La lista sí está al día.', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Venta V-0987/ })).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(300000))).toBeTruthy();
    expect(screen.queryByText(/No se pudo calcular/)).toBeNull();
  });

  it('si falla cargar más ventas, el total no cambia', async () => {
    api.pageSize = 2;
    api.sales = [
      overdue('V-0001', 300000, { customer: rosa }),
      overdue('V-0002', 100000, { customer: marta }),
      overdue('V-0003', 50000, { customer: marta }),
    ];
    await openSales();
    await chooseOverdue();
    await screen.findByLabelText('Vencido por cobrar: ' + money.format(450000));
    api.offlinePaths.add('/api/v1/sales');

    await fireEvent(screen.getByLabelText('Lista de ventas'), 'endReached');

    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByLabelText('Vencido por cobrar: ' + money.format(450000))).toBeTruthy();
    expect(screen.queryByText(/No se pudo calcular/)).toBeNull();
  });

  it('si no carga ni la lista, solo muestra el aviso de la lista', async () => {
    api.offlinePaths.add('/api/v1/sales');
    await openSales();
    await chooseOverdue();

    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByText(/No se pudo calcular/)).toBeNull();
    expect(screen.queryByText('Vencido por cobrar')).toBeNull();
  });

  it('tras un abono que salda una venta vencida, el total baja', async () => {
    api.currentShift = openShift('Caja 1');
    api.paymentMethods = [paymentMethod('Efectivo', 'CASH')];
    api.sales = [
      overdue('V-0987', 300000, { customer: rosa }),
      overdue('V-1042', 100000, { customer: marta }),
    ];
    await openSales();
    await chooseOverdue();
    await screen.findByLabelText('Vencido por cobrar: ' + money.format(400000));
    await fireEvent.press(await screen.findByRole('button', { name: /^Venta V-1042/ }));
    await screen.findByRole('header', { name: 'Venta V-1042' });
    await fireEvent.changeText(await screen.findByLabelText('Monto del abono'), '100000');
    await screen.findByRole('radio', { name: 'Efectivo' });

    await fireEvent.press(screen.getByRole('button', { name: 'Registrar abono' }));
    await screen.findByText('Abono registrado');
    await act(async () => router.back());

    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(300000))).toBeTruthy();
    expect(screen.getByText('1 venta de 1 cliente')).toBeTruthy();
  });

  it('tras anular una venta vencida, el total baja', async () => {
    api.sales = [
      overdue('V-0987', 300000, { customer: rosa }),
      overdue('V-1042', 100000, { customer: marta }),
    ];
    await openSales();
    await chooseOverdue();
    await screen.findByLabelText('Vencido por cobrar: ' + money.format(400000));
    await fireEvent.press(await screen.findByRole('button', { name: /^Venta V-1042/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Anular venta' }));
    await fireEvent.changeText(screen.getByLabelText('Motivo'), 'Cobré dos veces');
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirmar anulación' }));
    await screen.findByLabelText('Estado: Anulada');
    await act(async () => router.back());

    expect(await screen.findByLabelText('Vencido por cobrar: ' + money.format(300000))).toBeTruthy();
  });
});
