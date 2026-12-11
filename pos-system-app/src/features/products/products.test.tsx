import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, product } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

/** The app opened by someone already signed in. */
async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await render();
}

/** The app's real routes (the router turns on jest's fake timers; `findBy…` advances them). */
async function render() {
  await renderRouter('./src/app', { initialUrl: '/products' });
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('pestañas', () => {
  it('muestra Productos y Perfil', async () => {
    api.products = [product('Arroz')];

    await openApp();

    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Productos, tab/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Perfil, tab/ })).toBeTruthy();
  });

  it('Perfil muestra quién soy y cierra sesión', async () => {
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Perfil, tab/ }));

    expect(await screen.findByText(ME.user.name)).toBeTruthy();
    expect(screen.getByText(ME.organization.name)).toBeTruthy();
    expect(screen.getByText('Propietario')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByText('Bienvenido')).toBeTruthy();
  });
});

describe('lista de productos', () => {
  it('muestra precio y stock de cada producto', async () => {
    api.products = [product('Arroz', { salePrice: 2400, currentStock: 12 })];

    await openApp();

    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.getByText(/2\.400/)).toBeTruthy();
    expect(screen.getByText('12 en stock')).toBeTruthy();
  });

  it('carga más productos al deslizar', async () => {
    // Short pages, so that both fit on the screen of the test.
    api.pageSize = 3;
    api.products = ['Arroz', 'Café', 'Leche', 'Panela', 'Sal'].map((name) => product(name));

    await openApp();
    expect(await screen.findByText('Leche')).toBeTruthy();
    expect(screen.queryByText('Panela')).toBeNull();

    await fireEvent(screen.getByLabelText('Lista de productos'), 'endReached');

    expect(await screen.findByText('Sal')).toBeTruthy();
    expect(screen.getByText('Arroz')).toBeTruthy();
    expect(api.productQueries.map((query) => query.get('cursor'))).toEqual([null, '3']);
  });

  it('busca en la API por nombre, SKU o código de barras', async () => {
    api.products = [product('Arroz', { sku: 'ARZ-500' }), product('Café', { barcode: '7709876' })];

    await openApp();
    expect(await screen.findByText('Arroz')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Buscar productos'), '7709876');

    await waitFor(() => expect(screen.queryByText('Arroz')).toBeNull());
    expect(screen.getByText('Café')).toBeTruthy();
    expect(api.productQueries.at(-1)?.get('search')).toBe('7709876');
  });

  it('sin resultados lo dice', async () => {
    api.products = [product('Arroz')];

    await openApp();
    await screen.findByText('Arroz');
    await fireEvent.changeText(screen.getByLabelText('Buscar productos'), 'nada');

    expect(await screen.findByText('Sin resultados para la búsqueda')).toBeTruthy();
  });

  it('marca Stock bajo en el mínimo o por debajo, y Agotado en 0, sin quitarlos de la lista', async () => {
    api.products = [
      product('Arroz', { currentStock: 3, minStock: 5 }),
      product('Café', { currentStock: 5, minStock: 5 }),
      product('Leche', { currentStock: 0, minStock: 5 }),
      product('Sal', { currentStock: 6, minStock: 5 }),
    ];

    await openApp();
    await screen.findByText('Sal');

    expect(screen.getAllByText('Stock bajo')).toHaveLength(2);
    expect(screen.getAllByText('Agotado')).toHaveLength(1);
    expect(screen.getByLabelText('Arroz, Stock bajo')).toBeTruthy();
    expect(screen.getByLabelText('Café, Stock bajo')).toBeTruthy();
    expect(screen.getByLabelText('Leche, Agotado')).toBeTruthy();
    expect(screen.getByLabelText('Sal')).toBeTruthy();
  });

  it('muestra la miniatura o, sin imagen, un marcador', async () => {
    api.products = [product('Arroz', { imageUrl: 'https://pos.test/api/images/arroz.webp' }), product('Café')];

    await openApp();
    await screen.findByText('Café');

    expect(screen.getByLabelText('Foto de Arroz')).toBeTruthy();
    expect(screen.getByLabelText('Café sin foto')).toBeTruthy();
  });

  it('deslizar hacia abajo trae los cambios', async () => {
    api.products = [product('Arroz')];
    await openApp();
    await screen.findByText('Arroz');

    api.products = [product('Arroz'), product('Café')];
    await fireEvent(screen.getByLabelText('Lista de productos'), 'refresh');

    expect(await screen.findByText('Café')).toBeTruthy();
  });

  it('sin red muestra el mensaje y reintenta', async () => {
    api.products = [product('Arroz')];
    await signIn(ME.user.email, PASSWORD);
    api.offline = true;

    await render();

    // The app asks once more before giving up, for /me and for the list.
    const offline = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';
    expect(await screen.findByText(offline, {}, { timeout: 5000 })).toBeTruthy();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Arroz')).toBeTruthy();
  });
});

describe('un fallo con productos ya cargados', () => {
  it('al refrescar muestra el error y un reintento, sin quitar la lista', async () => {
    api.products = [product('Arroz')];
    await openApp();
    await screen.findByText('Arroz');

    api.failProducts = true;
    await fireEvent(screen.getByLabelText('Lista de productos'), 'refresh');

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByText('Arroz')).toBeTruthy();

    api.failProducts = false;
    api.products = [product('Arroz'), product('Café')];
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Café')).toBeTruthy();
    expect(screen.queryByText('Error interno')).toBeNull();
  });

  it('al cargar la página siguiente muestra el error y reintenta esa página', async () => {
    api.pageSize = 2;
    api.products = ['Arroz', 'Café', 'Leche'].map((name) => product(name));
    await openApp();
    await screen.findByText('Café');

    api.failProducts = true;
    await fireEvent(screen.getByLabelText('Lista de productos'), 'endReached');
    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.queryByText('Leche')).toBeNull();

    api.failProducts = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Leche')).toBeTruthy();
    expect(screen.queryByText('Error interno')).toBeNull();
  });
});

describe('un 401 vuelve al inicio de sesión', () => {
  it('desde Productos', async () => {
    api.products = [product('Arroz')];
    await openApp();
    await screen.findByText('Arroz');

    api.revokeAll();
    await fireEvent.changeText(screen.getByLabelText('Buscar productos'), 'ar');

    expect(await screen.findByText('Bienvenido')).toBeTruthy();
  });

  it('desde Perfil', async () => {
    await openApp();
    await fireEvent.press(await screen.findByRole('button', { name: /^Perfil, tab/ }));
    await screen.findByText(ME.user.name);

    api.revokeAll();
    await act(async () => {
      await queryClient.refetchQueries();
    });

    expect(await screen.findByText('Bienvenido')).toBeTruthy();
  });
});
