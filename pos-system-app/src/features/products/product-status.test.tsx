import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, openShift, PASSWORD, product } from '../../../test/stubs/fake-api';

const REFUSAL =
  'No se puede eliminar el producto porque tiene 2 compras o ventas asociadas. Puedes desactivarlo para que deje de aparecer en las ventas.';

let api: ReturnType<typeof fakeApi>;

function stock(name: string, isActive = true) {
  const shown = detail(name, { isActive });
  api.products.push(product(name, { id: shown.id, isActive }));
  api.details.set(shown.id, shown);
  return shown;
}

async function openProducts() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
}

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

async function openDetailOf(name: string) {
  await openProducts();
  await press(new RegExp(`^${name}(,|$)`));
}

async function filterBy(option: string) {
  await press('Filtrar por estado: Activos');
  await press(option);
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('desactivar y reactivar', () => {
  it('pide confirmar, desactiva y lo dice en el detalle', async () => {
    const shown = stock('Arroz');
    await openDetailOf('Arroz');
    await press('Desactivar producto');

    expect(screen.getByRole('header', { name: '¿Desactivar Arroz?' })).toBeTruthy();
    expect(api.productChanges).toEqual([]);
    await press('Sí, desactivar');

    expect(await screen.findByText(/Producto desactivado\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reactivar producto' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desactivar producto' })).toBeNull();
    expect(screen.queryByRole('header', { name: '¿Desactivar Arroz?' })).toBeNull();
    expect(api.productChanges).toEqual([{ id: shown.id, body: { isActive: false } }]);
  });

  it('cancelar no cambia nada', async () => {
    stock('Arroz');
    await openDetailOf('Arroz');
    await press('Desactivar producto');
    await press('Cancelar');

    expect(screen.queryByRole('header', { name: '¿Desactivar Arroz?' })).toBeNull();
    expect(api.productChanges).toEqual([]);
  });

  it('reactiva un producto desactivado', async () => {
    const shown = stock('Velas', false);
    await openProducts();
    await filterBy('Desactivados');
    await press('Velas, Desactivado');
    await press('Reactivar producto');

    expect(await screen.findByRole('button', { name: 'Desactivar producto' })).toBeTruthy();
    expect(screen.queryByText(/Producto desactivado\./)).toBeNull();
    expect(api.productChanges).toEqual([{ id: shown.id, body: { isActive: true } }]);
  });

  it('sin conexión lo dice y deja intentar de nuevo', async () => {
    stock('Arroz');
    await openDetailOf('Arroz');
    await press('Desactivar producto');
    api.offline = true;
    await press('Sí, desactivar');

    expect(await screen.findByRole('alert')).toBeTruthy();
    api.offline = false;
    await press('Sí, desactivar');

    expect(await screen.findByText(/Producto desactivado\./)).toBeTruthy();
  });

  it('un producto desactivado deja de salir al vender', async () => {
    stock('Velas blancas');
    stock('Velas rojas');
    api.currentShift = openShift('Caja 1');
    await openDetailOf('Velas blancas');
    await press('Desactivar producto');
    await press('Sí, desactivar');
    await screen.findByText(/Producto desactivado\./);

    await act(async () => router.back());
    await press(/^Vender, tab/);
    await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), 'velas');

    expect(await screen.findByRole('button', { name: 'Agregar Velas rojas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Agregar Velas blancas' })).toBeNull();
  });
});

describe('filtro de desactivados', () => {
  it('abre en Activos y deja ver los desactivados o todos', async () => {
    stock('Arroz');
    stock('Velas', false);
    await openProducts();

    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.queryByText('Velas')).toBeNull();

    await filterBy('Desactivados');
    expect(await screen.findByText('Velas')).toBeTruthy();
    expect(screen.getByText('Desactivado')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Arroz')).toBeNull());

    await press('Filtrar por estado: Desactivados');
    await press('Todos');
    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.getByText('Velas')).toBeTruthy();

    await press('Quitar filtros');
    await waitFor(() => expect(screen.queryByText('Velas')).toBeNull());
    expect(screen.getByRole('button', { name: 'Filtrar por estado: Activos' })).toBeTruthy();
  });

  it('sin desactivados lo dice', async () => {
    stock('Arroz');
    await openProducts();
    await filterBy('Desactivados');

    expect(await screen.findByText('No hay productos desactivados')).toBeTruthy();
  });
});

describe('eliminar', () => {
  it('pide confirmar, elimina y vuelve a la lista con el aviso', async () => {
    const shown = stock('Arroz');
    stock('Panela');
    await openDetailOf('Arroz');
    await press('Eliminar producto');

    expect(screen.getByText('¿Estás seguro de eliminar "Arroz"?')).toBeTruthy();
    expect(api.productDeletes).toEqual([]);
    await press('Sí, eliminar');

    expect(await screen.findByText('Producto eliminado exitosamente')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Arroz')).toBeNull());
    expect(screen.getByText('Panela')).toBeTruthy();
    expect(api.productDeletes).toEqual([shown.id]);
  });

  it('con compras o ventas muestra el aviso de la web y ofrece desactivar', async () => {
    const shown = stock('Arroz');
    api.productDeleteRefusal = REFUSAL;
    await openDetailOf('Arroz');
    await press('Eliminar producto');
    await press('Sí, eliminar');

    expect(await screen.findByRole('header', { name: 'No se puede eliminar el producto' })).toBeTruthy();
    expect(screen.getByText(REFUSAL)).toBeTruthy();
    await press('Desactivar producto, desde el aviso');

    expect(await screen.findByText(/Producto desactivado\./)).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'No se puede eliminar el producto' })).toBeNull();
    expect(api.productChanges).toEqual([{ id: shown.id, body: { isActive: false } }]);
  });

  it('en uno ya desactivado el aviso solo se cierra', async () => {
    stock('Velas', false);
    api.productDeleteRefusal = REFUSAL;
    await openProducts();
    await filterBy('Desactivados');
    await press('Velas, Desactivado');
    await press('Eliminar producto');
    await press('Sí, eliminar');

    expect(await screen.findByText(REFUSAL)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desactivar producto, desde el aviso' })).toBeNull();
    await press('Entendido');

    expect(screen.queryByText(REFUSAL)).toBeNull();
  });

  it('si la respuesta se perdió, al reintentar lo da por eliminado', async () => {
    stock('Arroz');
    api.dropNextDeleteAnswer = true;
    await openDetailOf('Arroz');
    await press('Eliminar producto');
    await press('Sí, eliminar');

    expect(await screen.findByRole('alert')).toBeTruthy();
    await press('Sí, eliminar');

    expect(await screen.findByText('Producto eliminado exitosamente')).toBeTruthy();
  });
});

describe('administrador', () => {
  it('no ve el filtro de estado ni las acciones', async () => {
    api.role = 'ADMIN';
    stock('Arroz');
    await openDetailOf('Arroz');

    expect(await screen.findByText('Precio de venta')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desactivar producto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar producto' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Filtrar por estado/, includeHiddenElements: true })).toBeNull();
  });
});
