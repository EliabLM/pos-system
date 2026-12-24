import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, purchase } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await screen.findByLabelText('Buscar productos');
}

async function openMore() {
  await openApp();
  await press(/^Más/);
}

async function openPurchases() {
  await openMore();
  await press(/^Compras, /);
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.details.set('p-Arroz', detail('Arroz', { currentStock: 3 }));
  api.details.set('p-Panela', detail('Panela', { currentStock: 0 }));
  api.purchases = [
    purchase('COMP-20261210-0002', 'Distribuidora Sur', [
      { product: 'Arroz', quantity: 10, unitCost: 1800 },
      { product: 'Panela', quantity: 4, unitCost: 2500 },
    ]),
    purchase('COMP-20261209-0001', 'Molinos del Valle', [{ product: 'Arroz', quantity: 1, unitCost: 1700 }], {
      status: 'RECEIVED',
    }),
  ];
});

describe('compras en Más', () => {
  it('el propietario las abre desde Más y filtra por estado', async () => {
    await openPurchases();

    expect(await screen.findByRole('button', { name: /Distribuidora Sur/ })).toBeTruthy();
    await press('Recibidas');
    expect(await screen.findByRole('button', { name: /Molinos del Valle/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Distribuidora Sur/ })).toBeNull();
    await press('Canceladas');
    expect(await screen.findByText('No hay compras canceladas')).toBeTruthy();
    await press('Todas');
    expect(await screen.findByRole('button', { name: /Distribuidora Sur/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Molinos del Valle/ })).toBeTruthy();
  });

  it('el botón de Productos abre la misma pantalla', async () => {
    await openApp();
    await press('Compras pendientes');

    expect(await screen.findByRole('button', { name: /Distribuidora Sur/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nueva compra' })).toBeTruthy();
  });
});

describe('cancelar una compra', () => {
  it('después de confirmar queda cancelada, dice que no movió el inventario y sale de las pendientes', async () => {
    await openPending();

    await press('Cancelar compra');
    expect(screen.getByRole('header', { name: '¿Cancelar compra?' })).toBeTruthy();
    expect(screen.getByText(/COMP-20261210-0002 de Distribuidora Sur por \$\s?28\.000/)).toBeTruthy();
    expect(api.cancelPurchaseRequests).toEqual([]);
    await press('Sí, cancelar');

    expect(await screen.findByLabelText('Estado: Cancelada')).toBeTruthy();
    expect(screen.getByText('Esta compra se canceló. No movió el inventario.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Recibir|Cancelar compra)$/ })).toBeNull();
    expect(api.cancelPurchaseRequests).toEqual([
      { id: 'pu-COMP-20261210-0002', body: { reason: 'Cancelada por el usuario' } },
    ]);
    expect(api.details.get('p-Arroz')?.currentStock).toBe(3);

    await act(async () => router.back());
    await press('Pendientes');
    expect(await screen.findByText('No hay compras pendientes')).toBeTruthy();
  });

  it('«No, mantener» no cancela', async () => {
    await openPending();

    await press('Cancelar compra');
    await press('No, mantener');

    expect(screen.queryByRole('header', { name: '¿Cancelar compra?' })).toBeNull();
    expect(api.cancelPurchaseRequests).toEqual([]);
  });

  it('si ya no está pendiente dice por qué y muestra cómo quedó', async () => {
    await openPending();
    await press('Cancelar compra');
    api.purchases = api.purchases.map((item) => ({ ...item, status: 'RECEIVED', paymentStatus: 'OWING' }));
    await press('Sí, cancelar');

    expect(await screen.findByText('No se puede cancelar una compra recibida')).toBeTruthy();
    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancelar compra' })).toBeNull();
  });
});

describe('compras pendientes', () => {
  it('el propietario ve solo las pendientes y en una, el proveedor, los productos y el total', async () => {
    await openPurchases();
    await press('Pendientes');

    const row = await screen.findByRole('button', { name: /Distribuidora Sur, \$\s?28\.000/ });
    expect(screen.queryByText(/Molinos del Valle/)).toBeNull();

    await fireEvent.press(row);

    expect(await screen.findByRole('header', { name: 'Compra COMP-20261210-0002' })).toBeTruthy();
    expect(screen.getByLabelText('Proveedor: Distribuidora Sur')).toBeTruthy();
    expect(screen.getByText('Arroz')).toBeTruthy();
    expect(screen.getByText(/10 × \$\s?1\.800/)).toBeTruthy();
    expect(screen.getByText('Panela')).toBeTruthy();
    expect(screen.getByText(/4 × \$\s?2\.500/)).toBeTruthy();
    expect(screen.getByLabelText(/^Total: \$\s?28\.000$/)).toBeTruthy();
  });
});

const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

async function openPending() {
  await openPurchases();
  await press(/Distribuidora Sur/);
  await screen.findByRole('header', { name: 'Compra COMP-20261210-0002' });
}

async function receiveOwing() {
  await press('Recibir');
  fireEvent.press(await screen.findByRole('radio', { name: /^Queda debiendo/ }));
  await press('Recibir compra');
}

describe('recibir una compra', () => {
  it('después de confirmar, queda recibida, dice el stock nuevo y sale de las pendientes', async () => {
    await openPending();

    await press('Recibir');
    expect(await screen.findByText(/su costo promedio se recalcula/)).toBeTruthy();
    expect(api.receiveRequests).toEqual([]);
    fireEvent.press(await screen.findByRole('radio', { name: /^Queda debiendo/ }));
    await press('Recibir compra');
    await press('Listo');

    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(await screen.findByLabelText('Arroz, stock nuevo: 13')).toBeTruthy();
    expect(await screen.findByLabelText('Panela, stock nuevo: 4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recibir' })).toBeNull();
    expect(api.receiveRequests).toEqual([{ id: 'pu-COMP-20261210-0002', key: KEY, body: null }]);

    await act(async () => router.back());
    await press('Pendientes');
    expect(await screen.findByText('No hay compras pendientes')).toBeTruthy();
  });

  it('si se corta la señal, avisa y reintentar usa la misma clave sin sumar dos veces', async () => {
    await openPending();
    api.dropNextReceiveAnswer = true;

    await receiveOwing();

    expect(await screen.findByText(/No hubo respuesta del servidor/)).toBeTruthy();

    api.offline = false;
    await press('Reintentar');
    await press('Listo');

    expect(await screen.findByLabelText('Arroz, stock nuevo: 13')).toBeTruthy();
    expect(screen.queryByText(/No hubo respuesta del servidor/)).toBeNull();
    expect(api.receiveRequests).toHaveLength(2);
    expect(api.receiveRequests[1]?.key).toBe(api.receiveRequests[0]?.key);
    expect(api.details.get('p-Arroz')?.currentStock).toBe(13);
  });

  it('mientras no se sabe si se recibió, Cancelar no deja salir y la clave no cambia', async () => {
    await openPending();
    api.offlinePaths.add('/api/v1/purchases/pu-COMP-20261210-0002/receive');
    await receiveOwing();
    await screen.findByText(/No hubo respuesta del servidor/);

    expect(screen.getByRole('button', { name: 'Cancelar' }).props.accessibilityState.disabled).toBe(true);
    api.offlinePaths.clear();
    await press('Reintentar');
    await press('Listo');

    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[1]).toBe(api.sentKeys[0]);
  });

  it('si ya no está pendiente dice por qué y muestra cómo quedó', async () => {
    await openPending();
    await press('Recibir');
    fireEvent.press(await screen.findByRole('radio', { name: /^Queda debiendo/ }));
    api.purchases = api.purchases.map((item) => ({ ...item, status: 'CANCELLED' }));
    await press('Recibir compra');

    expect(await screen.findByText('Solo se pueden recibir compras pendientes')).toBeTruthy();
    expect(await screen.findByLabelText('Estado: Cancelada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Recibir|Reintentar/ })).toBeNull();
  });
});

describe('lista de compras', () => {
  it('sin red lo dice y reintentar la trae', async () => {
    await openMore();
    api.offlinePaths.add('/api/v1/purchases');
    await press(/^Compras, /);

    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 3000 })).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: /Distribuidora Sur/ })).toBeTruthy();
  });
});

describe('administrador', () => {
  it('no ve las compras ni en Productos ni en Más, y la ruta lo devuelve al inicio', async () => {
    api.role = 'ADMIN';
    await openApp();

    expect(screen.queryByRole('button', { name: 'Compras pendientes' })).toBeNull();
    await press(/^Más/);
    await screen.findByRole('button', { name: 'Cerrar sesión' });
    expect(screen.queryByRole('button', { name: /^Compras, / })).toBeNull();

    for (const path of ['/purchases', '/purchases/new'] as const) {
      await act(async () => router.push(path));
      expect(screen.queryByRole('header', { name: 'Productos' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Guardar pendiente|Nueva compra/ })).toBeNull();
    }
    expect(api.requests.filter((request) => request.includes('/purchases'))).toEqual([]);
  });
});
