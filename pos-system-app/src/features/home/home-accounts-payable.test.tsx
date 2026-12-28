import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import type { AccountsPayableSummary } from '@pos/dto-types';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

const summary = (overdue: number, overdueSuppliers: number, amount: number, count: number): AccountsPayableSummary => ({
  total: overdue + amount + 500_000,
  overdue,
  overdueSuppliers,
  suppliers: overdueSuppliers + 1,
  upcoming: { amount, count, from: '2026-12-24', to: '2026-12-31' },
});

const payableRequests = () => api.requests.filter((request) => request.includes('/api/v1/accounts-payable'));

const payablesCard = () => screen.getByRole('button', { name: /^Cuentas por pagar\. / });

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('la tarjeta Cuentas por pagar de Inicio', () => {
  it('muestra lo vencido con sus proveedores y lo de los próximos 7 días con sus cuotas', async () => {
    api.payablesSummary = summary(880_000, 2, 1_100_000, 2);

    await openApp();

    expect(await screen.findByRole('button', { name: 'Cuentas por pagar. Vencido $ 880.000, 2 proveedores. Próximos 7 días $ 1.100.000, 2 cuotas' })).toBeTruthy();
    expect(within(payablesCard()).getByText('Vencido')).toBeTruthy();
    expect(screen.getByText('2 proveedores')).toBeTruthy();
    expect(screen.getByText('Próximos 7 días')).toBeTruthy();
    expect(screen.getByText('2 cuotas')).toBeTruthy();
    expect(screen.getByText('Lo que debes a proveedores. No depende de la tienda.')).toBeTruthy();
  });

  it('con un proveedor y una cuota lo dice en singular', async () => {
    api.payablesSummary = summary(280_000, 1, 600_000, 1);

    await openApp();

    expect(await screen.findByText('1 proveedor')).toBeTruthy();
    expect(screen.getByText('1 cuota')).toBeTruthy();
  });

  it('sin nada vencido solo muestra los próximos 7 días y dice Nada vencido', async () => {
    api.payablesSummary = summary(0, 0, 1_100_000, 2);

    await openApp();

    expect(await screen.findByRole('button', { name: 'Cuentas por pagar. Próximos 7 días $ 1.100.000, nada vencido' })).toBeTruthy();
    expect(within(payablesCard()).queryByText('Vencido')).toBeNull();
    expect(within(payablesCard()).getByText('Nada vencido')).toBeTruthy();
  });

  it('con solo lo vencido y nada por vencer en 7 días muestra ambas cifras', async () => {
    api.payablesSummary = summary(500_000, 1, 0, 0);

    await openApp();

    expect(await screen.findByRole('button', { name: 'Cuentas por pagar. Vencido $ 500.000, 1 proveedor. Próximos 7 días $ 0, ninguna cuota' })).toBeTruthy();
    expect(screen.getByText('Ninguna cuota')).toBeTruthy();
  });

  it('sin nada vencido ni por vencer en 7 días no aparece', async () => {
    api.payablesSummary = summary(0, 0, 0, 0);

    await openApp();

    await screen.findByText('Alertas de stock');
    await waitFor(() => expect(payableRequests()).toHaveLength(1));
    expect(screen.queryByText('Cuentas por pagar')).toBeNull();
  });

  it('tocarla abre Cuentas por pagar', async () => {
    api.payablesSummary = summary(880_000, 2, 1_100_000, 2);
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Cuentas por pagar\. Vencido/ }));

    expect(await screen.findByLabelText('Total por pagar: $ 2.480.000')).toBeTruthy();
  });

  it('el filtro de tienda no la cambia ni se lo manda a la API', async () => {
    api.stores = [{ id: 'store-1', name: 'Sucursal Norte' }];
    api.payablesSummary = summary(880_000, 2, 1_100_000, 2);
    await openApp();
    await screen.findByText('2 proveedores');

    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Sucursal Norte/ }));
    await screen.findByRole('button', { name: 'Tienda: Sucursal Norte. Cambiar' });

    expect(await screen.findByText('2 proveedores')).toBeTruthy();
    expect(screen.getByText('2 cuotas')).toBeTruthy();
    expect(payableRequests()).toHaveLength(1);
    expect(payableRequests().every((request) => !request.includes('storeId'))).toBe(true);
  });

  it('al volver a Inicio después de pagar, trae las cifras nuevas', async () => {
    api.payablesSummary = summary(880_000, 2, 1_100_000, 2);
    await openApp();
    await screen.findByText('2 proveedores');

    api.payablesSummary = summary(0, 0, 600_000, 1);
    await fireEvent.press(await screen.findByRole('button', { name: /^Cuentas por pagar\. Vencido/ }));
    await screen.findByLabelText(/^Total por pagar: /);
    await act(async () => router.back());

    await screen.findByRole('button', { name: /^Cuentas por pagar\. / });
    await waitFor(() => expect(within(payablesCard()).getByText('Nada vencido')).toBeTruthy());
  });

  it('el administrador no la ve ni la pide', async () => {
    api.role = 'ADMIN';
    api.store = { id: 'store-1', name: 'Sucursal Centro' };
    api.payablesSummary = summary(880_000, 2, 1_100_000, 2);

    await openApp();

    await screen.findByText('Alertas de stock');
    expect(screen.queryByText('Cuentas por pagar')).toBeNull();
    expect(payableRequests()).toEqual([]);
  });

  it('si falla al cargar, lo dice y Reintentar la pide otra vez', async () => {
    api.failPayables = true;
    await openApp();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.queryByText('Cuentas por pagar')).toBeNull();

    api.failPayables = false;
    api.payablesSummary = summary(880_000, 2, 1_100_000, 2);
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('2 proveedores')).toBeTruthy();
  });
});
