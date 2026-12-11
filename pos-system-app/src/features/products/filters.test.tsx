import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, product, taxon } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const bebidas = taxon('Bebidas');
const aseo = taxon('Aseo');
const alpina = taxon('Alpina');
const colanta = taxon('Colanta');

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();

  api.categories = [aseo, bebidas];
  api.brands = [alpina, colanta];
  api.products = [product('Jabón'), product('Leche entera'), product('Leche deslactosada'), product('Escoba')];
  api.classification = {
    'p-Jabón': { categoryId: aseo.id, brandId: alpina.id },
    'p-Leche entera': { categoryId: bebidas.id, brandId: alpina.id },
    'p-Leche deslactosada': { categoryId: bebidas.id, brandId: colanta.id },
  };
});

/** The app opened by someone already signed in, on its list of products. */
async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await screen.findByText('Escoba');
}

/** Opens the picker of `kind`, chooses `name` and waits for the list to follow. */
async function choose(kind: 'categoría' | 'marca', name: string) {
  await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^Filtrar por ${kind}`) }));
  const picker = await screen.findByLabelText(`Elegir ${kind}`);
  await fireEvent.press(await within(picker).findByRole('button', { name }));
}

describe('filtros de la lista de productos', () => {
  it('sin filtros trae todo y no pide las listas hasta abrir un selector', async () => {
    await openApp();

    expect(api.productQueries.at(-1)?.has('categoryId')).toBe(false);
    expect(api.productQueries.at(-1)?.has('brandId')).toBe(false);
    expect(api.taxonQueries).toHaveLength(0);
  });

  it('elige una categoría y la lista pide solo esa', async () => {
    await openApp();

    await choose('categoría', 'Bebidas');

    await waitFor(() => expect(screen.queryByText('Jabón')).toBeNull());
    expect(screen.getByText('Leche entera')).toBeTruthy();
    expect(screen.getByText('Leche deslactosada')).toBeTruthy();
    expect(api.productQueries.at(-1)?.get('categoryId')).toBe(bebidas.id);
    // The chip says what is chosen.
    expect(screen.getByRole('button', { name: 'Filtrar por categoría: Bebidas' })).toBeTruthy();
  });

  it('elige una marca y la lista pide solo esa', async () => {
    await openApp();

    await choose('marca', 'Alpina');

    await waitFor(() => expect(screen.queryByText('Escoba')).toBeNull());
    expect(screen.getByText('Jabón')).toBeTruthy();
    expect(screen.getByText('Leche entera')).toBeTruthy();
    expect(api.productQueries.at(-1)?.get('brandId')).toBe(alpina.id);
  });

  it('combina categoría, marca y búsqueda', async () => {
    await openApp();
    await choose('categoría', 'Bebidas');
    await choose('marca', 'Alpina');

    await waitFor(() => expect(screen.queryByText('Leche deslactosada')).toBeNull());
    expect(screen.getByText('Leche entera')).toBeTruthy();
    const both = api.productQueries.at(-1);
    expect([both?.get('categoryId'), both?.get('brandId')]).toEqual([bebidas.id, alpina.id]);

    await fireEvent.changeText(screen.getByLabelText('Buscar productos'), 'entera');

    await waitFor(() => expect(api.productQueries.at(-1)?.get('search')).toBe('entera'));
    expect(api.productQueries.at(-1)?.get('categoryId')).toBe(bebidas.id);
    expect(api.productQueries.at(-1)?.get('brandId')).toBe(alpina.id);
  });

  it('quita un filtro con la opción de todas', async () => {
    await openApp();
    await choose('categoría', 'Bebidas');
    await waitFor(() => expect(screen.queryByText('Jabón')).toBeNull());

    await choose('categoría', 'Todas las categorías');

    expect(await screen.findByText('Jabón')).toBeTruthy();
    expect(api.productQueries.at(-1)?.has('categoryId')).toBe(false);
    expect(screen.getByRole('button', { name: 'Filtrar por categoría' })).toBeTruthy();
  });

  it('quita todos los filtros de una vez', async () => {
    await openApp();
    await choose('categoría', 'Bebidas');
    await choose('marca', 'Alpina');
    await waitFor(() => expect(screen.queryByText('Escoba')).toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: 'Quitar filtros' }));

    expect(await screen.findByText('Escoba')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Quitar filtros' })).toBeNull();
    expect(api.productQueries.at(-1)?.has('categoryId')).toBe(false);
    expect(api.productQueries.at(-1)?.has('brandId')).toBe(false);
  });

  it('un filtro sin productos lo dice', async () => {
    await openApp();

    await choose('categoría', 'Aseo');
    await choose('marca', 'Colanta');

    expect(await screen.findByText('No hay productos con estos filtros')).toBeTruthy();
  });

  it('carga más opciones al deslizar el selector', async () => {
    api.taxonPageSize = 1;
    await openApp();

    await fireEvent.press(screen.getByRole('button', { name: /^Filtrar por categoría/ }));
    const picker = await screen.findByLabelText('Elegir categoría');
    expect(await within(picker).findByRole('button', { name: 'Aseo' })).toBeTruthy();
    expect(within(picker).queryByRole('button', { name: 'Bebidas' })).toBeNull();

    await fireEvent(within(picker).getByLabelText('Lista de categorías'), 'endReached');

    expect(await within(picker).findByRole('button', { name: 'Bebidas' })).toBeTruthy();
    expect(api.taxonQueries.map((query) => query.get('cursor'))).toEqual([null, '1']);
  });

  it('sin red el selector lo dice y reintenta', async () => {
    api.taxonStatus = 500;
    await openApp();

    await fireEvent.press(screen.getByRole('button', { name: /^Filtrar por marca/ }));
    const picker = await screen.findByLabelText('Elegir marca');
    expect(await within(picker).findByRole('alert')).toBeTruthy();

    api.taxonStatus = 200;
    await fireEvent.press(within(picker).getByRole('button', { name: 'Reintentar' }));

    expect(await within(picker).findByRole('button', { name: 'Colanta' })).toBeTruthy();
  });

  it('cierra el selector sin cambiar nada', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('button', { name: /^Filtrar por marca/ }));
    await screen.findByLabelText('Elegir marca');

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(screen.queryByLabelText('Elegir marca')).toBeNull());
    expect(api.productQueries.at(-1)?.has('brandId')).toBe(false);
  });
});
