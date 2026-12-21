import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, product } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const HUEVOS = detail('Huevos', { currentStock: 2, minStock: 10 });
const ARROZ = detail('Arroz', { currentStock: 10, sku: 'ARR-500' });
const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const text = (value: string | RegExp) => screen.findByText(value);
const saveButton = (name: string) => screen.getByRole('button', { name });

type Node = ReturnType<typeof screen.toJSON> | string;

function titles(node: Node): string[] {
  if (!node || typeof node === 'string') return [];
  const list = Array.isArray(node) ? node : [node];
  return list.flatMap((item) => {
    if (!item || typeof item === 'string') return [];
    if (Array.isArray(item)) return titles(item as unknown as Node);
    const { title } = item.props as { title?: unknown };
    return [...(typeof title === 'string' ? [title] : []), ...titles(item.children as unknown as Node)];
  });
}

const header = () => titles(screen.toJSON());

async function openInventory() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await press(/^Más, tab/);
  await press(/^Inventario, /);
}

async function pick(name: string) {
  await press(/^Producto: /);
  await press(new RegExp(`^Elegir ${name}`));
  await text('Stock actual');
}

async function openForm(open: 'Entrada' | 'Salida' | 'Ajuste', name = 'Arroz') {
  await openInventory();
  await press(open);
  await pick(name);
}

async function openDetail() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await fireEvent.press(await screen.findByLabelText(/^Arroz(,|$)/));
  await screen.findByText('Precio de venta');
}

beforeEach(async () => {
  clearNotice();
  api = fakeApi();
  api.details.set(ARROZ.id, ARROZ);
  api.details.set(HUEVOS.id, HUEVOS);
  api.products = [product('Arroz', { currentStock: 10, sku: 'ARR-500' }), product('Huevos', { currentStock: 2 })];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('registrar desde Inventario', () => {
  it('una salida con su motivo resta del stock y queda en la lista de movimientos', async () => {
    await openForm('Salida', 'Huevos');
    expect(header()).toContain('Registrar salida');
    expect(screen.getByLabelText('Stock actual 2 unidades, mínimo 10')).toBeTruthy();

    await type('Unidades que salen', '1');
    expect(screen.getByLabelText('Stock proyectado · 2 − 1 = 1 unidad')).toBeTruthy();
    await type('Motivo', 'Bandeja rota');
    await type('Referencia (opcional)', 'Acta 12');
    await press('Guardar salida');

    expect(await text('Salida registrada')).toBeTruthy();
    expect(await text('Bandeja rota')).toBeTruthy();
    expect(screen.queryByLabelText('Unidades que salen')).toBeNull();
    expect(api.stockRequests).toEqual([
      {
        type: 'exits',
        key: KEY,
        body: { items: [{ productId: HUEVOS.id, quantity: 1 }], reason: 'Bandeja rota', reference: 'Acta 12' },
      },
    ]);
    expect(api.details.get(HUEVOS.id)?.currentStock).toBe(1);
  });

  it('una entrada suma, sin exigir nota', async () => {
    await openForm('Entrada');

    await type('Unidades que entran', '24');
    expect(screen.getByLabelText('Stock proyectado · 10 + 24 = 34 unidades')).toBeTruthy();
    await press('Guardar entrada');

    expect(await text('Entrada registrada')).toBeTruthy();
    expect(api.stockRequests).toEqual([
      { type: 'entries', key: KEY, body: { items: [{ productId: ARROZ.id, quantity: 24 }] } },
    ]);
  });

  it('un ajuste deja el stock en lo contado, aunque sea 0', async () => {
    await openForm('Ajuste');

    await type('Cantidad contada', '0');
    expect(screen.getByLabelText('Stock proyectado 0 unidades')).toBeTruthy();
    await press('Guardar ajuste');

    expect(await text('Ajuste registrado')).toBeTruthy();
    expect(api.stockRequests).toEqual([
      { type: 'adjustments', key: KEY, body: { items: [{ productId: ARROZ.id, quantity: 0 }] } },
    ]);
    expect(api.details.get(ARROZ.id)?.currentStock).toBe(0);
  });

  it('cambiar el tipo conserva el producto y cambia el título', async () => {
    await openForm('Entrada');

    await radio('Ajuste');

    expect(header()).toContain('Registrar ajuste');
    expect(screen.getByText('El stock queda en la cantidad que contaste.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Producto: Arroz' })).toBeTruthy();
  });

  it('el buscador de producto filtra por lo escrito y solo pide activos', async () => {
    await openInventory();
    await press('Salida');
    await press(/^Producto: /);
    await type('Buscar producto', 'ARR');

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Elegir Huevos/ })).toBeNull());
    expect(screen.getByRole('button', { name: 'Elegir Arroz, ARR-500 · 10 en stock' })).toBeTruthy();
    expect(api.productQueries.at(-1)?.get('search')).toBe('ARR');
    expect(api.productQueries.at(-1)?.get('status')).toBeNull();
  });
});

describe('lo que no se envía', () => {
  it('una salida mayor que el stock lo dice y bloquea Guardar', async () => {
    await openForm('Salida', 'Huevos');

    await type('Unidades que salen', '5');

    expect(screen.getByLabelText('Stock proyectado · 2 − 5 = -3 unidades')).toBeTruthy();
    expect(
      screen.getByText('Stock insuficiente para Huevos. Disponible: 2, Requerido: 5. Revisa la cantidad.'),
    ).toBeTruthy();
    expect(saveButton('Guardar salida').props.accessibilityState).toMatchObject({ disabled: true });
    expect(api.stockRequests).toEqual([]);
  });

  it('vacía, dice qué falta en cada campo de una salida', async () => {
    await openInventory();
    await press('Salida');

    await press('Guardar salida');

    expect(screen.getByText('El producto es requerido')).toBeTruthy();
    expect(screen.getByText('La cantidad debe ser mayor a 0')).toBeTruthy();
    expect(screen.getByText('Escribe el motivo de la salida')).toBeTruthy();
    expect(api.stockRequests).toEqual([]);
  });

  it.each([
    ['Entrada', 'Unidades que entran', 'Guardar entrada', '0', 'La cantidad debe ser mayor a 0'],
    ['Entrada', 'Unidades que entran', 'Guardar entrada', '2.5', 'Escribe un número entero'],
    ['Ajuste', 'Cantidad contada', 'Guardar ajuste', '', 'Escribe la cantidad contada'],
  ] as const)('%s: no envía "%s" = %s', async (open, field, save, quantity, message) => {
    await openForm(open);
    await type(field, quantity);
    await press(save);

    expect(screen.getByText(message)).toBeTruthy();
    expect(api.stockRequests).toEqual([]);
  });

  it('si el stock cambió y la API rechaza la salida, muestra el motivo y el stock vuelto a leer', async () => {
    await openForm('Salida');
    await type('Unidades que salen', '8');
    await type('Motivo', 'Consumo');
    api.details.set(ARROZ.id, { ...ARROZ, currentStock: 3 });

    await press('Guardar salida');

    expect(await text('Stock insuficiente para Arroz. Disponible: 3, Requerido: 8. Revisa la cantidad.')).toBeTruthy();
    expect(await screen.findByLabelText('Stock actual 3 unidades, mínimo 2')).toBeTruthy();
    expect(screen.getByLabelText('Unidades que salen').props.value).toBe('8');
  });
});

describe('desde el detalle del producto', () => {
  it.each([
    ['Entrada', 'Unidades que entran', 'Guardar entrada', '15'],
    ['Salida', 'Unidades que salen', 'Guardar salida', '5'],
    ['Ajuste', 'Cantidad contada', 'Guardar ajuste', '5'],
  ] as const)('%s abre el registro con ese producto y vuelve con el stock nuevo', async (open, field, save, stock) => {
    await openDetail();

    await press(open);
    expect(await screen.findByRole('button', { name: 'Producto: Arroz' })).toBeTruthy();
    await type(field, '5');
    if (open === 'Salida') await type('Motivo', 'Vencido');
    await press(save);

    expect(await text(stock)).toBeTruthy();
    expect(screen.queryByLabelText(field)).toBeNull();
  });

  it('el stock nuevo también se ve en la lista de productos', async () => {
    await openDetail();
    await press('Entrada');
    await screen.findByRole('button', { name: 'Producto: Arroz' });
    await type('Unidades que entran', '5');
    await press('Guardar entrada');
    await text('15');

    await act(async () => router.back());

    await waitFor(() => expect(within(screen.getByLabelText('Arroz')).getByText('15 en stock')).toBeTruthy());
  });

  it('el administrador no tiene Entrada, Salida ni Ajuste', async () => {
    api.role = 'ADMIN';
    await openDetail();

    expect(screen.queryByRole('button', { name: /^(Entrada|Salida|Ajuste)$/ })).toBeNull();
  });

  it('el administrador que llega a /inventory/new no ve el formulario', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl: '/inventory/new?type=OUT' });

    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Salida' })).toBeNull());
    expect(screen.queryByRole('button', { name: /^Guardar/ })).toBeNull();
  });
});

describe('con mala señal', () => {
  async function sendAndLose() {
    await openForm('Salida');
    await type('Unidades que salen', '5');
    await type('Motivo', 'Vencido');
    api.dropNextStockAnswer = true;
    await press('Guardar salida');
    await text(OFFLINE_MESSAGE);
  }

  it('bloquea los datos y reintentar usa la misma clave, sin restar dos veces', async () => {
    await sendAndLose();

    await type('Unidades que salen', '6');
    await radio('Entrada');
    expect(screen.getByLabelText('Unidades que salen').props.value).toBe('5');
    expect(screen.getByLabelText('Motivo').props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: /^Guardar/ })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await text('Salida registrada')).toBeTruthy();
    expect(api.stockRequests).toHaveLength(2);
    expect(api.stockRequests[1]).toEqual(api.stockRequests[0]);
    expect(api.details.get(ARROZ.id)?.currentStock).toBe(5);
  });

  it('si al descartar no se puede leer el stock, sigue bloqueado; si se puede, sale', async () => {
    await sendAndLose();

    await press('Descartar');
    expect(await screen.findByText(/No se pudo revisar el stock/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Unidades que salen').props.value).toBe('5');

    api.offline = false;
    await press('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Unidades que salen')).toBeNull());
    expect(api.stockRequests).toHaveLength(1);
  });

  it('tras descartar, la misma cantidad es otro movimiento con otra clave', async () => {
    await sendAndLose();
    api.offline = false;
    await press('Descartar');
    await press('Salida');
    await pick('Arroz');
    await type('Unidades que salen', '5');
    await type('Motivo', 'Vencido');

    await press('Guardar salida');

    expect(await text('Salida registrada')).toBeTruthy();
    expect(api.stockRequests[1]?.key).not.toBe(api.stockRequests[0]?.key);
    expect(api.details.get(ARROZ.id)?.currentStock).toBe(0);
  });

  it('salir con la duda abierta avisa', async () => {
    const warning = watchLeaveWarning();
    await sendAndLose();

    await act(async () => router.back());

    expect(warning.times()).toBe(1);
    expect(screen.getByLabelText('Unidades que salen')).toBeTruthy();
  });

  it('un doble toque en Guardar registra una sola vez', async () => {
    await openForm('Entrada');
    await type('Unidades que entran', '5');
    const save = screen.getByRole('button', { name: 'Guardar entrada' });

    await fireEvent.press(save);
    await fireEvent.press(save);

    expect(await text('Entrada registrada')).toBeTruthy();
    expect(api.stockRequests).toHaveLength(1);
  });
});
