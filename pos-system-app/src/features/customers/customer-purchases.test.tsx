import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import { customer, customerDetail, fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;
const ana = customer('Ana', 'Ruiz');

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const purchase = (saleNumber: string, status: 'PAID' | 'CREDIT' | 'CANCELLED', days: number, overdue = false) => ({
  id: `v-${saleNumber}`,
  saleNumber,
  status,
  overdue,
  saleDate: daysAgo(days),
  total: 10000,
});

async function openCustomer() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Clientes, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ana Ruiz' }));
}

const stat = (label: string, value: string) => screen.findByLabelText(`${label}: ${value}`);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  api.customers = [ana];
  api.customerDetails.set(ana.id, customerDetail('Ana', 'Ruiz', { city: 'Medellín', department: 'Antioquia' }));
  await signOut();
  queryClient.clear();
});

describe('estadísticas e historial del cliente', () => {
  it('muestra las cifras de compras y la última en tiempo relativo', async () => {
    api.customerStatistics.set(ana.id, {
      totalPurchases: 9,
      totalSpent: 1_284_500,
      averagePurchase: 142_722.22,
      lastPurchaseDate: daysAgo(2),
      favoriteProducts: [],
    });

    await openCustomer();

    expect(await stat('Total compras', '9')).toBeTruthy();
    expect(await stat('Total gastado', money.format(1_284_500))).toBeTruthy();
    expect(await stat('Compra promedio', money.format(142_722))).toBeTruthy();
    expect(await stat('Última compra', 'hace 2 días')).toBeTruthy();
    expect(screen.getByText('Medellín · Antioquia')).toBeTruthy();
  });

  it('lista las cinco compras recientes con el estado de la web', async () => {
    api.customerPurchases.set(ana.id, [
      purchase('V-6', 'CREDIT', 2),
      purchase('V-5', 'PAID', 9),
      purchase('V-4', 'CREDIT', 21, true),
      purchase('V-3', 'CANCELLED', 30),
      purchase('V-2', 'PAID', 40),
      purchase('V-1', 'PAID', 50),
    ]);

    await openCustomer();

    const row = async (number: string) => within(await screen.findByLabelText(new RegExp(`^Venta ${number},`)));
    expect((await row('V-6')).getByText('Pendiente')).toBeTruthy();
    expect((await row('V-6')).getByText('hace 2 días')).toBeTruthy();
    expect((await row('V-6')).getByText(money.format(10000))).toBeTruthy();
    expect((await row('V-5')).getByText('Pagado')).toBeTruthy();
    expect((await row('V-4')).getByText('Vencido')).toBeTruthy();
    expect((await row('V-3')).getByText('Cancelado')).toBeTruthy();
    expect(screen.queryByLabelText(/^Venta V-1,/)).toBeNull();
  });

  it('sin compras lo dice y deja las cifras en cero', async () => {
    await openCustomer();

    expect(await stat('Total compras', '0')).toBeTruthy();
    expect(await stat('Total gastado', money.format(0))).toBeTruthy();
    expect(await stat('Última compra', 'Sin compras')).toBeTruthy();
    expect(await screen.findByText('No hay compras registradas')).toBeTruthy();
  });

  it('el administrador no las ve ni las pide', async () => {
    api.role = 'ADMIN';

    await openCustomer();

    expect(await screen.findByLabelText(`Saldo por cobrar: ${money.format(0)}`)).toBeTruthy();
    expect(screen.queryByText('Estadísticas de compras')).toBeNull();
    expect(screen.queryByText('Compras recientes')).toBeNull();
    expect(api.purchaseHistoryReads).toEqual([]);
  });

  it('si no se pueden leer lo dice y deja reintentar, sin ocultar el resto', async () => {
    api.failPurchaseHistory = true;

    await openCustomer();

    expect(await screen.findAllByText('Error interno')).toHaveLength(2);
    expect(screen.getByLabelText(`Saldo por cobrar: ${money.format(0)}`)).toBeTruthy();
    expect(screen.queryByText('No hay compras registradas')).toBeNull();

    api.failPurchaseHistory = false;
    for (const retry of screen.getAllByRole('button', { name: 'Reintentar' })) await fireEvent.press(retry);

    expect(await stat('Total compras', '0')).toBeTruthy();
    expect(await screen.findByText('No hay compras registradas')).toBeTruthy();
  });

  it('si al volver a leer falla, conserva lo que se veía y avisa', async () => {
    api.customerPurchases.set(ana.id, [purchase('V-1', 'PAID', 1)]);
    await openCustomer();
    await screen.findByLabelText(/^Venta V-1,/);

    api.failPurchaseHistory = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['customer'] });
    });

    expect(await screen.findAllByText('Error interno')).toHaveLength(2);
    expect(screen.getByLabelText(/^Venta V-1,/)).toBeTruthy();
    expect(screen.getByLabelText('Total compras: 0')).toBeTruthy();
  });
});
