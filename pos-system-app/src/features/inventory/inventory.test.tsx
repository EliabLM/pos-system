import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { dayKey } from '@/features/audit/format';
import { periodRange } from '@/features/expenses/format';
import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, member, PASSWORD, product, stockMovement } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const today = () => dayKey(new Date());
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const tap = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const radio = (name: string | RegExp) => fireEvent.press(screen.getByRole('radio', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const lastQuery = () => Object.fromEntries(api.movementQueries.at(-1) ?? []);
const text = (value: string | RegExp) => screen.findByText(value);

async function openMore() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
}

async function openInventory() {
  await openMore();
  await tap(/^Inventario, /);
}

const entrada = () => stockMovement('sm-1', { reason: 'Llegó sin compra' });
const salida = () =>
  stockMovement('sm-2', {
    type: 'OUT',
    quantity: 2,
    previousStock: 4,
    newStock: 2,
    reason: 'Dos bandejas rotas',
    product: { id: 'p-Huevos', name: 'Huevos', sku: null, imageUrl: null },
    user: { id: 'u2', name: 'Beto Vendedor', email: 'beto@pos.test' },
    createdAt: daysAgo(1),
  });
const venta = () =>
  stockMovement('sm-3', {
    type: 'OUT',
    quantity: 1,
    previousStock: 118,
    newStock: 117,
    reason: 'Venta SC-000052',
    reference: '0f0e0d0c-0000-4000-8000-000000000001',
    product: { id: 'p-Arroz', name: 'Arroz', sku: null, imageUrl: null },
    source: { type: 'sale', id: '0f0e0d0c-0000-4000-8000-000000000001', number: 'SC-000052' },
    deletion: {
      allowed: false,
      reason: 'Este movimiento viene de una venta y no se puede eliminar. Para corregir el stock, registra un Ajuste',
    },
  });
const ajuste = () =>
  stockMovement('sm-4', {
    type: 'ADJUSTMENT',
    quantity: 12,
    previousStock: 14,
    newStock: 12,
    reason: 'Conteo',
    createdAt: daysAgo(2),
  });

beforeEach(async () => {
  clearNotice();
  api = fakeApi();
  api.movementLog = [entrada(), salida()];
  api.products = [product('Huevos'), product('Aceite')];
  api.members = [member('u1', 'Ana Propietaria'), member('u2', 'Beto Vendedor')];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Inventario en la app: quién lo ve', () => {
  it('el propietario lo abre desde Más', async () => {
    await openInventory();

    expect(await text(/lo que entra, sale o se ajusta/)).toBeTruthy();
  });

  it('el administrador no ve Inventario en Más', async () => {
    api.role = 'ADMIN';

    await openMore();

    expect(await screen.findByRole('button', { name: /^Mi perfil/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Inventario, / })).toBeNull();
  });

  it.each(['/inventory', '/inventory/sm-1'])(
    'el administrador que llega a %s no ve nada ni pide movimientos',
    async (initialUrl) => {
      api.role = 'ADMIN';
      await signIn(ME.user.email, PASSWORD);

      await renderRouter('./src/app', { initialUrl });

      await waitFor(() => expect(screen.queryByRole('button', { name: /^Filtrar|^Borrar/ })).toBeNull());
      expect(api.requests.filter((request) => request.includes('/api/v1/stock-movements'))).toEqual([]);
    },
  );
});

describe('lista de movimientos', () => {
  it('abre en los últimos 7 días, agrupados por día, con el cambio de stock de cada uno', async () => {
    api.movementLog = [entrada(), salida(), ajuste(), stockMovement('sm-old', { createdAt: daysAgo(30) })];

    await openInventory();

    expect(await screen.findByRole('header', { name: /^Hoy, / })).toBeTruthy();
    expect(screen.getByRole('header', { name: /^Ayer, / })).toBeTruthy();
    expect(screen.getByText('+6 unidades')).toBeTruthy();
    expect(screen.getAllByText('-2 unidades')).toHaveLength(2);
    expect(screen.getByText('8 → 14')).toBeTruthy();
    expect(screen.getByText(/Beto Vendedor/)).toBeTruthy();
    expect(screen.getByText('Dos bandejas rotas')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Ajuste, Aceite/ })).toBeTruthy();
    expect(lastQuery()).toMatchObject(periodRange('week', today()));
  });

  it('filtra por período, tipo, producto, usuario y texto, y se quitan de a uno', async () => {
    await openInventory();
    await tap(/^Filtrar/);

    await radio('Este mes');
    await radio('Salida');
    await type('Producto', 'hue');
    await tap('Elegir Huevos');
    await press('Usuario: Todos los usuarios');
    await radio('Beto Vendedor');
    await type('Razón o referencia', 'bandejas');
    await tap('Ver 1 movimiento');

    expect(await screen.findByRole('button', { name: 'Filtrar (5)' })).toBeTruthy();
    expect(lastQuery()).toMatchObject({
      ...periodRange('month', today()),
      type: 'OUT',
      productId: 'p-Huevos',
      userId: 'u2',
      search: 'bandejas',
    });

    for (const chip of ['Salida', 'Huevos', 'Beto Vendedor', '“bandejas”', 'Este mes']) {
      await tap(`Quitar filtro ${chip}`);
    }

    expect(await screen.findByRole('button', { name: 'Filtrar' })).toBeTruthy();
    await waitFor(() => expect(lastQuery()).not.toHaveProperty('type'));
    expect(lastQuery()).not.toHaveProperty('productId');
  });

  it('un rango escrito a mano usa esas fechas y rechaza uno al revés', async () => {
    await openInventory();
    await tap(/^Filtrar/);
    await radio('Rango');

    await type('Desde', '10/12/2026');
    await type('Hasta', '01/12/2026');

    expect(screen.getByText('No puede ser anterior a la fecha inicial')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ver \d/ })).toBeNull();

    await type('Hasta', '15/12/2026');
    await tap(/^Ver \d/);

    await waitFor(() => expect(lastQuery()).toMatchObject({ from: '2026-12-10', to: '2026-12-15' }));
  });

  it('sin resultados lo dice y deja quitar los filtros', async () => {
    api.movementLog = [];

    await openInventory();

    expect(await text('No hay movimientos en los últimos 7 días.')).toBeTruthy();
    await tap(/^Filtrar/);
    await radio('Ajuste');
    await tap('Ver 0 movimientos');

    expect(await text('No hay movimientos con estos filtros.')).toBeTruthy();
    await press('Quitar filtros');
    expect(await text('No hay movimientos en los últimos 7 días.')).toBeTruthy();
  });

  it('carga la siguiente página', async () => {
    api.pageSize = 1;

    await openInventory();
    await tap('Cargar más');

    expect(await text('Dos bandejas rotas')).toBeTruthy();
  });

  it('si falla la carga lo dice y deja reintentar', async () => {
    api.failMovements = true;
    await openInventory();

    expect(await text(/No se pudieron cargar los movimientos/)).toBeTruthy();
    api.failMovements = false;
    await press('Reintentar');

    expect(await text('Llegó sin compra')).toBeTruthy();
  });
});

describe('detalle de un movimiento', () => {
  it('dice quién, cuándo, cuánto y por qué', async () => {
    await openInventory();
    await tap(/^Salida, Huevos/);

    expect(await text('Razón del movimiento')).toBeTruthy();
    expect(screen.getAllByText('Beto Vendedor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Dos bandejas rotas').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Stock anterior 4')).toBeTruthy();
    expect(screen.getByLabelText('Cantidad movida -2')).toBeTruthy();
    expect(screen.getByLabelText('Stock nuevo 2')).toBeTruthy();
    expect(screen.getByText(/, \d{1,2}:\d{2}\s[ap]\.\s?m\.$/)).toBeTruthy();
  });

  it('en un Ajuste muestra además la cantidad contada', async () => {
    api.movementLog = [ajuste()];
    await openInventory();
    await tap(/^Ajuste, Aceite/);

    expect(await text('Cantidad contada')).toBeTruthy();
    expect(screen.getByText('12 unidades')).toBeTruthy();
  });

  it('el de una venta no se puede borrar, dice por qué y abre la venta', async () => {
    api.movementLog = [venta()];
    await openInventory();
    await tap(/^Salida, Arroz/);

    expect(await text(/viene de una venta/)).toBeTruthy();
    expect(screen.getAllByText('Venta SC-000052')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Borrar movimiento' })).toBeNull();

    await press('Ver la venta');

    await waitFor(() =>
      expect(api.requests).toContainEqual(expect.stringContaining('/api/v1/sales/0f0e0d0c-0000-4000-8000-000000000001')),
    );
  });

  it('borra el último hecho a mano solo con confirmación y vuelve a la lista', async () => {
    await openInventory();
    await tap(/^Salida, Huevos/);
    expect(await text(/al borrarlo, el stock vuelve a 4/)).toBeTruthy();

    await press('Borrar movimiento');
    expect(await text('¿Borrar este movimiento?')).toBeTruthy();
    await press('Cancelar');
    expect(api.movementDeletes).toEqual([]);

    await press('Borrar movimiento');
    await tap('Sí, borrar');

    expect(await text('Movimiento borrado')).toBeTruthy();
    expect(api.movementDeletes).toEqual(['sm-2']);
    await waitFor(() => expect(screen.queryByText('Dos bandejas rotas')).toBeNull());
  });

  it('si la API ya no lo deja borrar, muestra el motivo y no sale', async () => {
    api.movementRefusal = { status: 409, detail: 'Solo se puede eliminar el último movimiento de stock del producto' };
    await openInventory();
    await tap(/^Salida, Huevos/);
    await tap('Borrar movimiento');

    await tap('Sí, borrar');

    expect(await text(/Solo se puede eliminar el último movimiento/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sí, borrar' })).toBeTruthy();
  });

  it('si el movimiento no existe lo dice', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/inventory/no-existe' });

    expect(await text(/Movimiento de stock no encontrado/)).toBeTruthy();
  });
});
