import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, product } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const ARROZ = detail('Arroz', { currentStock: 10 });
const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

async function openArroz() {
  api.products = [product('Arroz', { currentStock: 10 })];
  api.details.set(ARROZ.id, ARROZ);
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await fireEvent.press(await screen.findByLabelText(/^Arroz(,|$)/));
  await screen.findByText('Precio de venta');
}

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('entrada de stock', () => {
  it('suma las unidades y el stock nuevo se ve en el detalle y en la lista', async () => {
    await openArroz();

    await press('Entrada');
    await type('Unidades que entran', '5');
    await type('Nota (opcional)', 'Llegó sin compra');
    await press('Guardar entrada');

    expect(await screen.findByText('15')).toBeTruthy();
    expect(screen.queryByLabelText('Unidades que entran')).toBeNull();
    expect(api.stockRequests).toEqual([
      { type: 'entries', key: KEY, body: { items: [{ productId: ARROZ.id, quantity: 5 }], reason: 'Llegó sin compra' } },
    ]);

    await act(async () => router.back());
    await waitFor(() => expect(within(screen.getByLabelText('Arroz')).getByText('15 en stock')).toBeTruthy());
  });
});

describe('ajuste de stock', () => {
  it('pide la cantidad contada y el stock queda en ese número, aunque sea 0', async () => {
    await openArroz();

    await press('Ajuste');
    await type('Cantidad contada', '0');
    await press('Guardar ajuste');

    expect(await screen.findByText('Agotado')).toBeTruthy();
    expect(screen.getByText('0')).toBeTruthy();
    expect(api.stockRequests).toEqual([
      { type: 'adjustments', key: KEY, body: { items: [{ productId: ARROZ.id, quantity: 0 }] } },
    ]);
  });
});

describe('con mala señal', () => {
  it.each([
    ['Entrada', 'Unidades que entran', 'Guardar entrada', '15'],
    ['Ajuste', 'Cantidad contada', 'Guardar ajuste', '5'],
  ])('%s: avisa y reintentar usa la misma clave, sin registrar dos veces', async (open, field, save, stock) => {
    await openArroz();
    api.dropNextStockAnswer = true;
    await press(open);
    await type(field, '5');
    await press(save);

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();
    expect(screen.getByLabelText(field).props.value).toBe('5');

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText(stock)).toBeTruthy();
    expect(screen.queryByLabelText(field)).toBeNull();
    expect(api.stockRequests).toHaveLength(2);
    expect(api.stockRequests[1]?.key).toBe(api.stockRequests[0]?.key);
    expect(api.details.get(ARROZ.id)?.currentStock).toBe(Number(stock));
  });

  it('mientras no se sepa si se guardó, no deja cambiar la cantidad ni la nota: solo reintentar o descartar', async () => {
    await openArroz();
    api.dropNextStockAnswer = true;
    await press('Entrada');
    await type('Unidades que entran', '5');
    await type('Nota (opcional)', 'Llegó sin compra');
    await press('Guardar entrada');
    await screen.findByText(OFFLINE_MESSAGE);

    await type('Nota (opcional)', 'Otra nota');
    await type('Unidades que entran', '6');

    expect(screen.getByLabelText('Nota (opcional)').props.value).toBe('Llegó sin compra');
    expect(screen.getByLabelText('Unidades que entran').props.value).toBe('5');
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('15')).toBeTruthy();
    expect(api.stockRequests[1]).toEqual(api.stockRequests[0]);
    expect(api.details.get(ARROZ.id)?.currentStock).toBe(15);
  });

  it('descartar cierra el formulario y vuelve a leer el stock, que dice si se guardó', async () => {
    await openArroz();
    api.dropNextStockAnswer = true;
    await press('Entrada');
    await type('Unidades que entran', '5');
    await press('Guardar entrada');
    await screen.findByText(OFFLINE_MESSAGE);

    api.offline = false;
    await press('Descartar');

    expect(await screen.findByText('15')).toBeTruthy();
    expect(screen.queryByLabelText('Unidades que entran')).toBeNull();
    expect(api.stockRequests).toHaveLength(1);
  });

  it('si al descartar no se puede leer el stock, sigue bloqueado y reintentar no duplica', async () => {
    await openArroz();
    api.dropNextStockAnswer = true;
    await press('Entrada');
    await type('Unidades que entran', '5');
    await press('Guardar entrada');
    await screen.findByText(OFFLINE_MESSAGE);

    await press('Descartar');
    expect(await screen.findByText(/No se pudo revisar el stock/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Unidades que entran').props.value).toBe('5');

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('15')).toBeTruthy();
    expect(api.stockRequests[1]?.key).toBe(api.stockRequests[0]?.key);
    expect(api.details.get(ARROZ.id)?.currentStock).toBe(15);
  });

  it('tras descartar y ver el stock, la misma cantidad es otra entrada y suma', async () => {
    await openArroz();
    api.dropNextStockAnswer = true;
    await press('Entrada');
    await type('Unidades que entran', '5');
    await press('Guardar entrada');
    await screen.findByText(OFFLINE_MESSAGE);
    api.offline = false;
    await press('Descartar');
    await screen.findByText('15');

    await press('Entrada');
    await type('Unidades que entran', '5');
    await press('Guardar entrada');

    expect(await screen.findByText('20')).toBeTruthy();
    expect(api.stockRequests[1]?.key).not.toBe(api.stockRequests[0]?.key);
  });

  it('salir del producto con la duda abierta avisa', async () => {
    const warning = watchLeaveWarning();
    await openArroz();
    api.dropNextStockAnswer = true;
    await press('Ajuste');
    await type('Cantidad contada', '5');
    await press('Guardar ajuste');
    await screen.findByText(OFFLINE_MESSAGE);

    await act(async () => router.back());

    expect(warning.times()).toBe(1);
    expect(screen.getByLabelText('Cantidad contada')).toBeTruthy();
  });
});

describe('cantidades que no se envían', () => {
  it.each([
    ['Entrada', 'Unidades que entran', 'Guardar entrada', '0', 'Escribe un número entero mayor que cero'],
    ['Entrada', 'Unidades que entran', 'Guardar entrada', '2.5', 'Escribe un número entero mayor que cero'],
    ['Ajuste', 'Cantidad contada', 'Guardar ajuste', '', 'Escribe un número entero, desde 0'],
  ])('%s: no envía una cantidad que no sirve', async (open, field, save, text, message) => {
    await openArroz();
    await press(open);
    await type(field, text);
    await press(save);

    expect(await screen.findByText(message)).toBeTruthy();
    expect(api.stockRequests).toEqual([]);
  });
});

describe('administrador', () => {
  it('no ve Entrada ni Ajuste', async () => {
    api.role = 'ADMIN';
    await openArroz();

    expect(screen.queryByRole('button', { name: 'Entrada' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ajuste' })).toBeNull();
  });
});
