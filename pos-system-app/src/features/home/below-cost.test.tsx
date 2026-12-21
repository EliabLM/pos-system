import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, pricedProduct } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

const sevenBelowCost = () => [
  pricedProduct('Azúcar', 4950, 4600),
  pricedProduct('Atún', 6200, 5700),
  pricedProduct('Aceite', 9120, 8750),
  pricedProduct('Huevos', 16450, 16000),
  pricedProduct('Leche', 4300, 3900),
  pricedProduct('Café', 11800, 11550),
  pricedProduct('Chocolate', 7100, 6990),
];

const shown = () =>
  screen
    .getAllByRole('button', { name: /, Bajo el costo, pierde / })
    .map((row) => String(row.props.accessibilityLabel).split(',')[0]);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('la tarjeta Precio bajo el costo', () => {
  it('muestra 5, los que más pierden por unidad primero, con costo, precio y pérdida', async () => {
    api.products = sevenBelowCost();

    await openApp();

    expect(await screen.findByText('Precio bajo el costo')).toBeTruthy();
    expect(screen.getByText('7 productos dan pérdida en cada venta')).toBeTruthy();
    expect(shown()).toEqual(['Atún', 'Huevos', 'Leche', 'Aceite', 'Azúcar']);
    expect(screen.getByText(/^Costo .*6\.200 · Precio .*5\.700$/)).toBeTruthy();
    expect(screen.getByText(/^-.*500$/)).toBeTruthy();
    expect(screen.getAllByText('por unidad')).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Ver todos (7)' })).toBeTruthy();
    const query = api.productQueries.find((candidate) => candidate.get('belowCost') === 'true');
    expect(query?.get('limit')).toBe('100');
  });

  it('con un solo producto lo dice en singular', async () => {
    api.products = [pricedProduct('Atún', 6200, 5700)];

    await openApp();

    expect(await screen.findByText('1 producto da pérdida en cada venta')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver todos (1)' })).toBeTruthy();
  });

  it('si hay más de los que trae una página no inventa el total', async () => {
    api.products = sevenBelowCost();
    api.pageSize = 6;

    await openApp();

    expect(await screen.findByRole('button', { name: 'Ver todos' })).toBeTruthy();
    expect(screen.getByText('Hay productos que dan pérdida en cada venta')).toBeTruthy();
    expect(shown()).toHaveLength(5);
  });

  it('Ver todos abre Productos con el filtro puesto', async () => {
    api.products = sevenBelowCost();
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: 'Ver todos (7)' }));

    expect(await screen.findByRole('button', { name: 'Filtrar por precio bajo el costo', selected: true })).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/^7 productos con precio bajo el costo/)).toBeTruthy());
  });

  it('tocar un producto abre su detalle', async () => {
    const atun = pricedProduct('Atún', 6200, 5700);
    api.products = [atun];
    api.details.set(atun.id, detail('Atún', { costPrice: 6200, salePrice: 5700, lossPerUnit: 500 }));
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Atún, Bajo el costo/ }));

    expect(await screen.findByText(/^Cada venta da pérdida de/)).toBeTruthy();
  });

  it('sin productos bajo el costo no aparece', async () => {
    api.products = [pricedProduct('Arroz', 2000, 2400)];

    await openApp();

    expect(await screen.findByText('Alertas de stock')).toBeTruthy();
    expect(screen.queryByText('Precio bajo el costo')).toBeNull();
  });

  it('si no se pudo leer lo dice y deja reintentar sin ocultar el resto del Inicio', async () => {
    api.products = sevenBelowCost();
    api.failProducts = true;
    await openApp();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByText('Alertas de stock')).toBeTruthy();

    api.failProducts = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Ver todos (7)' })).toBeTruthy();
  });

  it('el Inicio del Administrador no cambia: ni tarjeta ni petición', async () => {
    api.role = 'ADMIN';
    api.store = { id: 's1', name: 'Tienda Centro' };
    api.products = sevenBelowCost();

    await openApp();

    expect(await screen.findByText('Alertas de stock')).toBeTruthy();
    expect(screen.queryByText('Precio bajo el costo')).toBeNull();
    expect(api.productQueries).toHaveLength(0);
  });
});
