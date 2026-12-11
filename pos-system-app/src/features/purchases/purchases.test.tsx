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

/** Signed in, on the Productos tab. */
async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await screen.findByLabelText('Buscar productos');
}

async function openPurchases() {
  await openApp();
  await press('Compras pendientes');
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

describe('compras pendientes', () => {
  it('el propietario ve solo las pendientes y en una, el proveedor, los productos y el total', async () => {
    await openPurchases();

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

describe('recibir una compra', () => {
  it('después de confirmar, queda recibida, dice el stock nuevo y sale de las pendientes', async () => {
    await openPending();

    await press('Recibir');
    expect(api.receiveRequests).toEqual([]);
    await press('Sí, recibir');

    expect(await screen.findByLabelText('Estado: Recibida')).toBeTruthy();
    expect(await screen.findByLabelText('Arroz, stock nuevo: 13')).toBeTruthy();
    expect(await screen.findByLabelText('Panela, stock nuevo: 4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recibir' })).toBeNull();
    expect(api.receiveRequests).toEqual([{ id: 'pu-COMP-20261210-0002', key: KEY }]);

    await act(async () => router.back());
    expect(await screen.findByText('No hay compras pendientes')).toBeTruthy();
  });

  it('si se corta la señal, avisa y reintentar usa la misma clave sin sumar dos veces', async () => {
    await openPending();
    api.dropNextReceiveAnswer = true;

    await press('Recibir');
    await press('Sí, recibir');

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByLabelText('Arroz, stock nuevo: 13')).toBeTruthy();
    expect(screen.queryByText(OFFLINE_MESSAGE)).toBeNull();
    expect(api.receiveRequests).toHaveLength(2);
    expect(api.receiveRequests[1]?.key).toBe(api.receiveRequests[0]?.key);
    expect(api.details.get('p-Arroz')?.currentStock).toBe(13);
  });

  it('«Todavía no» después del corte no cambia la clave del siguiente intento', async () => {
    await openPending();
    api.offlinePaths.add('/api/v1/purchases/pu-COMP-20261210-0002/receive');
    await press('Recibir');
    await press('Sí, recibir');
    await screen.findByText(OFFLINE_MESSAGE);

    await press('Todavía no');
    api.offlinePaths.clear();
    await press('Recibir');
    await press('Reintentar');

    expect(await screen.findByLabelText('Estado: Recibida')).toBeTruthy();
    // The first one never arrived; both were sent with the same key.
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[1]).toBe(api.sentKeys[0]);
  });

  it('si ya no está pendiente dice por qué y muestra cómo quedó', async () => {
    await openPending();
    await press('Recibir');
    // Someone cancelled it from the web meanwhile.
    api.purchases = api.purchases.map((item) => ({ ...item, status: 'CANCELLED' }));
    await press('Sí, recibir');

    expect(await screen.findByText('Solo se pueden recibir compras pendientes')).toBeTruthy();
    expect(await screen.findByLabelText('Estado: Cancelada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Recibir|Reintentar/ })).toBeNull();
  });
});

describe('lista de compras', () => {
  it('sin red lo dice y reintentar la trae', async () => {
    await openApp();
    api.offlinePaths.add('/api/v1/purchases');
    await press('Compras pendientes');

    // A read is tried once more, a second later, before saying so.
    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 3000 })).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: /Distribuidora Sur/ })).toBeTruthy();
  });
});

describe('administrador', () => {
  it('no ve las compras pendientes', async () => {
    api.role = 'ADMIN';
    await openApp();

    expect(screen.queryByRole('button', { name: 'Compras pendientes' })).toBeNull();
  });
});
