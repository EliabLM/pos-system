import { beforeEach, describe, expect, it } from '@jest/globals';
import type { AccountsReceivable } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

const receivable = (
  total: number,
  overdue: number,
  overdueCustomers: number,
  fields: Partial<AccountsReceivable['summary']> = {},
  store: AccountsReceivable['store'] = null,
): AccountsReceivable => ({
  store,
  summary: {
    total,
    overdue,
    customers: overdueCustomers + 2,
    overdueCustomers,
    withoutCustomer: null,
    openingBalances: null,
    upcoming: { amount: 620_000, count: 3, from: '2026-12-28', to: '2027-01-04' },
    ...fields,
  },
  customers: [],
});

const requests = () => api.receivableQueries;

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('la tarjeta Cuentas por cobrar de Inicio', () => {
  it('muestra el total y lo vencido con sus clientes, con las cifras de la API', async () => {
    api.receivable = receivable(2_100_000, 1_280_000, 4);

    await openApp();

    expect(
      await screen.findByRole('button', { name: 'Cuentas por cobrar. Total por cobrar $ 2.100.000. Vencido $ 1.280.000, 4 clientes' }),
    ).toBeTruthy();
    expect(screen.getByText('Total por cobrar')).toBeTruthy();
    expect(screen.getByText('Vencido')).toBeTruthy();
    expect(screen.getByText('4 clientes')).toBeTruthy();
    expect(screen.getByText('Lo que te deben tus clientes.')).toBeTruthy();
  });

  it('con un cliente vencido lo dice en singular', async () => {
    api.receivable = receivable(300_000, 80_000, 1);

    await openApp();

    expect(await screen.findByText('1 cliente')).toBeTruthy();
  });

  it('aclara cuando lo vencido cuenta las ventas de Sin cliente', async () => {
    api.receivable = receivable(500_000, 200_000, 2, { withoutCustomer: { balance: 100_000, overdue: 50_000 } });

    await openApp();

    expect(await screen.findByText('2 clientes, contando «Sin cliente»')).toBeTruthy();
  });

  it('sin nada por cobrar la tarjeta sigue y dice Nada vencido', async () => {
    api.receivable = receivable(0, 0, 0);

    await openApp();

    expect(await screen.findByRole('button', { name: 'Cuentas por cobrar. Total por cobrar $ 0. Vencido $ 0, nada vencido' })).toBeTruthy();
    expect(screen.getByText('Nada vencido')).toBeTruthy();
  });

  it('tocarla abre Cuentas por cobrar', async () => {
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Cuentas por cobrar\. Total por cobrar/ }));

    expect(await screen.findByLabelText('Total por cobrar: $ 2.100.000')).toBeTruthy();
  });

  it('el propietario pide todas las tiendas y, al escoger una, pide solo esa', async () => {
    api.stores = [{ id: 'store-1', name: 'Sucursal Norte' }];
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    await openApp();
    await screen.findByText('4 clientes');
    expect(requests().map((query) => query.get('storeId'))).toEqual([null]);

    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Sucursal Norte/ }));
    await screen.findByRole('button', { name: 'Tienda: Sucursal Norte. Cambiar' });

    await waitFor(() => expect(requests().map((query) => query.get('storeId'))).toContain('store-1'));
  });

  it('mientras llega lo de la tienda escogida muestra la carga y no las cifras de la anterior', async () => {
    api.stores = [{ id: 'store-1', name: 'Sucursal Norte' }];
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    await openApp();
    await screen.findByText('4 clientes');

    let release: () => void = () => undefined;
    api.holdReceivable = new Promise<void>((resolve) => {
      release = resolve;
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Sucursal Norte/ }));

    expect(await screen.findByLabelText('Cargando lo que te deben')).toBeTruthy();
    expect(screen.queryByText('4 clientes')).toBeNull();

    api.receivable = receivable(1_100_000, 900_000, 3, {}, { id: 'store-1', name: 'Sucursal Norte' });
    await act(async () => release());

    expect(await screen.findByText('3 clientes')).toBeTruthy();
  });

  it('el administrador la ve con lo de su tienda y no manda tienda', async () => {
    api.role = 'ADMIN';
    api.store = { id: 'store-1', name: 'Sucursal Centro' };
    api.receivable = receivable(1_100_000, 900_000, 3, {}, { id: 'store-1', name: 'Sucursal Centro' });

    await openApp();

    expect(await screen.findByRole('button', { name: 'Cuentas por cobrar. Total por cobrar $ 1.100.000. Vencido $ 900.000, 3 clientes' })).toBeTruthy();
    expect(requests().every((query) => !query.has('storeId'))).toBe(true);
  });

  it('muestra la carga mientras llegan las cifras', async () => {
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    let release: () => void = () => undefined;
    api.holdReceivable = new Promise<void>((resolve) => {
      release = resolve;
    });

    await openApp();

    expect(await screen.findByLabelText('Cargando lo que te deben')).toBeTruthy();
    expect(await screen.findByText('Alertas de stock')).toBeTruthy();

    await act(async () => release());
    expect(await screen.findByText('4 clientes')).toBeTruthy();
  });

  it('si falla, Inicio sigue entero, la tarjeta lo dice y Reintentar la pide otra vez', async () => {
    api.failReceivable = 500;
    await openApp();

    expect(await screen.findByText('No se pudo cargar lo que te deben.')).toBeTruthy();
    expect(await screen.findByText('Alertas de stock')).toBeTruthy();
    expect(screen.getByText('Hoy · Ventas del día')).toBeTruthy();

    api.failReceivable = null;
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('4 clientes')).toBeTruthy();
    expect(screen.queryByText('No se pudo cargar lo que te deben.')).toBeNull();
  });

  it('si ya mostraba cifras y una relectura falla, la tarjeta cambia al aviso con Reintentar', async () => {
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    await openApp();
    await screen.findByText('4 clientes');

    api.failReceivable = 500;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['accounts-receivable'] });
    });

    expect(await screen.findByText('No se pudo cargar lo que te deben.')).toBeTruthy();
    expect(screen.queryByText('4 clientes')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('al volver a Inicio después de abonar, trae las cifras nuevas', async () => {
    api.receivable = receivable(2_100_000, 1_280_000, 4);
    await openApp();
    await screen.findByText('4 clientes');

    api.receivable = receivable(1_000_000, 0, 0);
    await fireEvent.press(await screen.findByRole('button', { name: /^Cuentas por cobrar\. Total por cobrar/ }));
    await screen.findByLabelText(/^Total por cobrar: /);
    await act(async () => router.back());

    expect(await screen.findByText('Nada vencido')).toBeTruthy();
  });
});
