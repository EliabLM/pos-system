import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, pendingSale, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openSell() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.role = 'OWNER';
  api.currentShift = openShift('Caja 1');
  api.pendingSales = [
    pendingSale('ps-1', { requestedBy: { id: 'u9', name: 'Pedro Admin' }, total: 9000 }),
    pendingSale('ps-2', { requestedBy: { id: 'u8', name: 'Ana Admin' }, total: 4000 }),
    pendingSale('ps-3', { status: 'REJECTED', requestedBy: { id: 'u9', name: 'Pedro Admin' }, total: 1000 }),
  ];
});

describe('ventas por aprobar', () => {
  it('el propietario ve el contador y en cada venta quién la pidió, la tienda, los productos, lo que falta y el total', async () => {
    await openSell();
    await fireEvent.press(await screen.findByRole('button', { name: 'Ventas por aprobar (2)' }));

    const pedro = await screen.findByRole('button', { name: /Pedro Admin, \$\s?9\.000/ });
    expect(screen.getByRole('button', { name: /Ana Admin, \$\s?4\.000/ })).toBeTruthy();
    // Only the ones that wait.
    expect(screen.queryByRole('button', { name: /\$\s?1\.000/ })).toBeNull();
    expect(screen.getAllByText(/Centro/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('3 Panela')).toHaveLength(2);
    expect(screen.getAllByText('Panela: faltan 2 (quedan 1)')).toHaveLength(2);

    await fireEvent.press(pedro);
    expect(await screen.findByText('Faltan 2 (quedan 1)')).toBeTruthy();
  });

  it('aprueba una venta, después de confirmar, y el contador baja', async () => {
    await openSell();
    await fireEvent.press(await screen.findByRole('button', { name: 'Ventas por aprobar (2)' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Pedro Admin/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Aprobar' }));
    expect(api.decisionRequests).toEqual([]);
    await press('Sí, aprobar');

    expect(await screen.findByLabelText('Estado: Aprobada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aprobar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rechazar' })).toBeNull();
    expect(api.decisionRequests).toEqual([{ id: 'ps-1', decision: 'approve', key: KEY }]);
  });

  it('rechaza una venta', async () => {
    await openSell();
    await fireEvent.press(await screen.findByRole('button', { name: 'Ventas por aprobar (2)' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Ana Admin/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Rechazar' }));
    await press('Sí, rechazar');

    expect(await screen.findByLabelText('Estado: Rechazada por el propietario')).toBeTruthy();
    expect(api.decisionRequests).toEqual([{ id: 'ps-2', decision: 'reject', key: KEY }]);
  });

  it('si el turno ya está en cierre, dice por qué no se aprobó', async () => {
    api.approvalRefusal = 'No se puede aprobar: el turno de quien la pidió está en cierre';
    await openSell();
    await fireEvent.press(await screen.findByRole('button', { name: 'Ventas por aprobar (2)' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Pedro Admin/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Aprobar' }));
    await press('Sí, aprobar');

    expect(await screen.findByText('No se puede aprobar: el turno de quien la pidió está en cierre')).toBeTruthy();
    expect(screen.getByLabelText('Estado: Pendiente de aprobación')).toBeTruthy();
  });

  it('el contador se actualiza solo', async () => {
    await openSell();
    expect(await screen.findByRole('button', { name: 'Ventas por aprobar (2)' })).toBeTruthy();
    api.pendingSales.unshift(pendingSale('ps-4'));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });

    expect(await screen.findByRole('button', { name: 'Ventas por aprobar (3)' })).toBeTruthy();
  });

  it('el administrador no tiene la bandeja ni el contador', async () => {
    api.role = 'ADMIN';
    await openSell();
    expect(await screen.findByRole('button', { name: 'Ver ventas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ventas por aprobar/ })).toBeNull();
  });
});

it('el detalle de una venta aprobada sin stock lo dice', async () => {
  api.sales = [sale('A-000001', { approvedWithoutStock: true })];
  await openSell();
  await press('Ver ventas');
  const row = await screen.findByRole('button', { name: /Venta A-000001/ });
  expect(screen.getByText('Aprobada sin stock')).toBeTruthy();
  await fireEvent.press(row);
  expect(await screen.findByRole('header', { name: 'Venta A-000001' })).toBeTruthy();
  expect(screen.getAllByText('Aprobada sin stock').length).toBeGreaterThan(0);
});
