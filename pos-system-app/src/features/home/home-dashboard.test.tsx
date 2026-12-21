import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { price } from '@/features/products/format';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { cashRow, dashboardKpis, fakeApi, ME, PASSWORD, salesPoint, topProduct } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

const queriesTo = (path: string) =>
  api.dashboardQueries.filter((query) => query.get('path') === `/api/v1/dashboard/${path}`);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.kpis = dashboardKpis({ revenue: 1300000, salesCount: 40, averageTicket: 32500 });
  api.salesByPeriod.set('day', [
    salesPoint('2026-12-20 07:00', 100000),
    salesPoint('2026-12-20 10:00', 340000),
    salesPoint('2026-12-20 13:00', 205000),
  ]);
  api.salesByPeriod.set('week', [
    salesPoint('2026-12-14', 1100000),
    salesPoint('2026-12-16', 1000000),
    salesPoint('2026-12-20', 1250000),
  ]);
  api.topProducts.set('today', [
    topProduct('Arroz blanco 500 g', 84, 235200, { categoryName: 'Granos' }),
    topProduct('Café molido 250 g', 17, 196350, { categoryName: 'Bebidas' }),
  ]);
  api.topProducts.set('week', [topProduct('Panela 1 kg', 60, 480000, { categoryName: 'Despensa' })]);
  api.cashStatus = [
    cashRow('Efectivo', 684000, 22, 54.9),
    cashRow('Transferencia', 356000, 9, 28.6, { paymentType: 'TRANSFER' }),
    cashRow('Tarjeta débito', 205000, 7, 16.5, { paymentType: 'CARD' }),
  ];
});

describe('la gráfica de ventas', () => {
  it('abre en Hoy, por hora, con las cifras de la API', async () => {
    await openApp();

    expect(await screen.findByText('Ventas de hoy por hora')).toBeTruthy();
    const chart = await screen.findByLabelText(/^Gráfica de ventas de hoy/);
    expect(chart.props.accessibilityLabel).toContain(`7 a. m.: ${price.format(100000)}`);
    expect(chart.props.accessibilityLabel).toContain(`10 a. m.: ${price.format(340000)}`);
    expect(chart.props.accessibilityLabel).toContain(`1 p. m.: ${price.format(205000)}`);
    expect(queriesTo('sales-by-period')[0]?.get('period')).toBe('day');
  });

  it('«Semana» pide la semana y la dibuja por día', async () => {
    await openApp();
    await screen.findByText('Ventas de hoy por hora');

    await fireEvent.press(within(screen.getByLabelText('Periodo de la gráfica de ventas')).getByRole('tab', { name: 'Semana' }));

    expect(await screen.findByText('Ventas de la semana por día')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByLabelText(/^Gráfica de ventas de la semana/).props.accessibilityLabel).toContain(
        `lun 14: ${price.format(1100000)}`,
      ),
    );
    expect(screen.getByLabelText(/^Gráfica de ventas de la semana/).props.accessibilityLabel).toContain(
      `dom 20: ${price.format(1250000)}`,
    );
    expect(queriesTo('sales-by-period').some((query) => query.get('period') === 'week')).toBe(true);
  });

  it('sin ventas en el periodo lo dice', async () => {
    api.salesByPeriod.set('day', []);

    await openApp();

    expect(await screen.findByText('Aún no hay ventas en este periodo.')).toBeTruthy();
  });
});

describe('productos más vendidos', () => {
  it('lista por puesto con unidades, total y categoría', async () => {
    await openApp();

    expect(await screen.findByText('Los productos más vendidos de hoy')).toBeTruthy();
    expect(screen.getByText('Arroz blanco 500 g')).toBeTruthy();
    expect(screen.getByText('Granos')).toBeTruthy();
    expect(screen.getByText('84 uds')).toBeTruthy();
    expect(screen.getByText(price.format(235200))).toBeTruthy();
    expect(screen.getByText('17 uds')).toBeTruthy();
    expect(queriesTo('top-products')[0]?.get('period')).toBe('today');
    expect(queriesTo('top-products')[0]?.get('limit')).toBe('5');
  });

  it('tiene su propio periodo: «Semana» cambia el top y deja la gráfica', async () => {
    await openApp();
    await screen.findByText('Arroz blanco 500 g');

    await fireEvent.press(within(screen.getByLabelText('Periodo de los productos más vendidos')).getByRole('tab', { name: 'Semana' }));

    expect(await screen.findByText('Los productos más vendidos esta semana')).toBeTruthy();
    expect(await screen.findByText('Panela 1 kg')).toBeTruthy();
    expect(screen.getByText('Ventas de hoy por hora')).toBeTruthy();
  });

  it('sin ventas en el periodo lo dice', async () => {
    api.topProducts.set('today', []);

    await openApp();

    expect(await screen.findByText('Aún no se vendió ningún producto en este periodo.')).toBeTruthy();
  });
});

describe('cobros del día', () => {
  it('suma lo cobrado y desglosa por método de pago con su parte', async () => {
    await openApp();

    expect(await screen.findByText('Cobros del día')).toBeTruthy();
    expect(screen.getByText(price.format(1245000))).toBeTruthy();
    expect(screen.getAllByText('Efectivo')).toHaveLength(2);
    expect(screen.getByText(price.format(684000))).toBeTruthy();
    expect(screen.getByText('22 transacciones')).toBeTruthy();
    expect(screen.getByText('54,9 %')).toBeTruthy();
    expect(screen.getByText('Transferencia')).toBeTruthy();
    expect(screen.getByText('38')).toBeTruthy();
    expect(screen.getByText('Más usado')).toBeTruthy();
  });

  it('sin cobros lo dice', async () => {
    api.cashStatus = [];

    await openApp();

    expect(await screen.findByText('Aún no hay cobros hoy.')).toBeTruthy();
  });
});

describe('quién ve qué', () => {
  it('el propietario escoge la tienda y las tres tarjetas la piden', async () => {
    api.stores = [{ id: 'store-1', name: 'Sucursal Norte' }];
    await openApp();
    await screen.findByText('Cobros del día');

    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Sucursal Norte/ }));

    await screen.findByRole('button', { name: 'Tienda: Sucursal Norte. Cambiar' });
    for (const path of ['sales-by-period', 'top-products', 'cash-status']) {
      await waitFor(() => expect(queriesTo(path).some((query) => query.get('storeId') === 'store-1')).toBe(true));
    }
  });

  it('el administrador ve lo mismo, de su tienda, y nada del costo', async () => {
    api.role = 'ADMIN';
    api.store = { id: 'store-1', name: 'Sucursal Centro' };

    await openApp();

    expect(await screen.findByText('Cobros del día')).toBeTruthy();
    expect(screen.getByText('Productos más vendidos')).toBeTruthy();
    expect(screen.getByText('Ventas')).toBeTruthy();
    expect(screen.getByText('Sucursal Centro')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tienda: / })).toBeNull();
    expect(screen.queryByText(/costo|utilidad|margen|ganancia/i)).toBeNull();
    expect(api.dashboardQueries.every((query) => !query.get('storeId'))).toBe(true);
  });
});

describe('cargando y error', () => {
  it('mientras llega lo primero muestra el esqueleto de la portada', async () => {
    await openApp();

    expect(await screen.findByLabelText('Cargando la portada')).toBeTruthy();
  });

  it('si falla una de las tarjetas nuevas, lo dice con «Reintentar»', async () => {
    api.failDashboard = true;

    await openApp();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });
});

const RECOVERED: Record<string, string> = {
  'sales-by-period': 'Ventas de hoy por hora',
  'top-products': 'Arroz blanco 500 g',
  'cash-status': 'Total del día',
};

describe('si falla solo una tarjeta', () => {
  it.each([
    ['sales-by-period'],
    ['top-products'],
    ['cash-status'],
  ])('%s: la tarjeta lo dice y «Reintentar» la recupera', async (path) => {
    api.failedDashboardPaths.add(`/api/v1/dashboard/${path}`);

    await openApp();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.queryByLabelText(/^Cargando/)).toBeNull();

    api.failedDashboardPaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(screen.queryByText('Error interno')).toBeNull());
    expect(await screen.findByText(RECOVERED[path] ?? '')).toBeTruthy();
  });

  it.each([
    ['sales-by-period', 'Periodo de la gráfica de ventas'],
    ['top-products', 'Periodo de los productos más vendidos'],
  ])('%s: también al cambiar de periodo', async (path, tabs) => {
    await openApp();
    await screen.findByText('Arroz blanco 500 g');

    api.failedDashboardPaths.add(`/api/v1/dashboard/${path}`);
    await fireEvent.press(within(screen.getByLabelText(tabs)).getByRole('tab', { name: 'Semana' }));

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByLabelText(/^Cargando/)).toBeNull();
  });
});
