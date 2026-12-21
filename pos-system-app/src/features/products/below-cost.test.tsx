import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, lossOf, ME, PASSWORD, pricedProduct, product } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const ATUN = pricedProduct('Atún', 6200, 5700);
const HUEVOS = pricedProduct('Huevos', 16450, 16000);
const LECHE = pricedProduct('Leche', 4300, 3900);
const ARROZ = pricedProduct('Arroz', 2000, 2400);

const seed = () => {
  api.products = [ARROZ, ATUN, LECHE, HUEVOS];
};

async function openProducts(url = '/products') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: url });
}

const names = () => screen.getAllByRole('button', { name: /^(Atún|Huevos|Leche|Arroz)/ }).map((row) => String(row.props.accessibilityLabel).split(',')[0]);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('la marca en la lista', () => {
  it('marca solo los productos bajo el costo y dice cuánto pierden por unidad', async () => {
    seed();

    await openProducts();

    expect(await screen.findByLabelText(/^Atún, Bajo el costo, pierde .*500 por unidad/)).toBeTruthy();
    expect(screen.getByLabelText(/^Leche, Bajo el costo, pierde .*400 por unidad/)).toBeTruthy();
    expect(screen.getByText(/^Pierde .*500 por unidad$/)).toBeTruthy();
    expect(screen.getAllByText(/^Pierde /)).toHaveLength(3);
    expect(screen.getByLabelText('Arroz')).toBeTruthy();
  });

  it('un producto con el precio igual al costo no lleva marca', async () => {
    api.products = [pricedProduct('Panela', 4400, 4400)];

    await openProducts();

    expect(await screen.findByLabelText('Panela')).toBeTruthy();
    expect(screen.queryByText(/^Pierde /)).toBeNull();
  });
});

describe('el filtro Bajo el costo', () => {
  it('muestra solo los que pierden, los que más pierden primero, y lo pide a la API', async () => {
    seed();
    await openProducts();
    await screen.findByLabelText('Arroz');

    await fireEvent.press(screen.getByRole('button', { name: 'Filtrar por precio bajo el costo' }));

    await waitFor(() => expect(screen.queryByLabelText('Arroz')).toBeNull());
    expect(names()).toEqual(['Atún', 'Huevos', 'Leche']);
    expect(screen.getByText(/^3 productos con precio bajo el costo/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filtrar por precio bajo el costo', selected: true })).toBeTruthy();
    expect(api.productQueries.at(-1)?.get('belowCost')).toBe('true');
  });

  it('Quitar vuelve a la lista completa', async () => {
    seed();
    await openProducts('/products?belowCost=true');

    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar el filtro Bajo el costo' }));

    expect(await screen.findByLabelText('Arroz')).toBeTruthy();
    expect(api.productQueries.at(-1)?.has('belowCost')).toBe(false);
  });

  it('con una página más no inventa el total', async () => {
    seed();
    api.pageSize = 2;
    await openProducts('/products?belowCost=true');

    expect(await screen.findByText('Productos con precio bajo el costo · los que más pierden primero')).toBeTruthy();
  });

  it('sin ninguno lo dice', async () => {
    api.products = [ARROZ];

    await openProducts('/products?belowCost=true');

    expect(await screen.findByText('Ningún producto tiene el precio bajo el costo')).toBeTruthy();
  });

  it('el Administrador no ve el filtro ni la marca, y un enlace con el filtro no lo pide', async () => {
    seed();
    api.role = 'ADMIN';

    await openProducts('/products?belowCost=true');

    expect(await screen.findByLabelText('Atún')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /precio bajo el costo/ })).toBeNull();
    expect(screen.queryByText(/^Pierde /)).toBeNull();
    expect(api.productQueries.every((query) => !query.has('belowCost'))).toBe(true);
  });
});

async function openDetail(name: string, fields: Parameters<typeof detail>[1]) {
  const shown = detail(name, fields);
  api.products = [product(name, { id: shown.id })];
  api.details.set(shown.id, shown);
  await openProducts();
  await fireEvent.press(await screen.findByLabelText(new RegExp(`^${name}(,|$)`)));
  await screen.findByText('Precio de venta');
}

const underCost = { costPrice: 6200, salePrice: 5700, lossPerUnit: lossOf(6200, 5700) };

describe('el detalle', () => {
  it('con precio bajo el costo lleva la marca y dice cuánto se pierde en cada venta', async () => {
    await openDetail('Atún', underCost);

    expect(await screen.findByText(/^Cada venta da pérdida de .*500$/)).toBeTruthy();
    expect(screen.getByText(/es menor que el costo promedio/)).toBeTruthy();
    expect(screen.getByText('Bajo el costo')).toBeTruthy();
    expect(screen.getByText('Margen por unidad')).toBeTruthy();
    expect(screen.getByText(/^-.*500 \(-8,1 %\)$/)).toBeTruthy();
  });

  it('sobre el costo no lleva aviso y el margen es ganancia', async () => {
    await openDetail('Atún', { costPrice: 6200, salePrice: 6900, lossPerUnit: null });

    expect(screen.queryByText(/Cada venta da pérdida/)).toBeNull();
    expect(screen.queryByText('Bajo el costo')).toBeNull();
    expect(screen.getByText(/^.*700 \(11,3 %\)$/)).toBeTruthy();
  });

  it('sin costo no hay margen que calcular', async () => {
    await openDetail('Atún', { costPrice: 0, salePrice: 6900, lossPerUnit: null });

    expect(screen.queryByText('Margen por unidad')).toBeNull();
  });

  it('el Administrador no ve nada de esto', async () => {
    api.role = 'ADMIN';
    await openDetail('Atún', { salePrice: 5700 });

    expect(screen.queryByText('Margen por unidad')).toBeNull();
    expect(screen.queryByText(/Cada venta da pérdida/)).toBeNull();
    expect(screen.queryByText('Bajo el costo')).toBeNull();
  });
});

describe('el editor del precio de venta', () => {
  const type = async (value: string) => fireEvent.changeText(await screen.findByLabelText('Nuevo precio de venta'), value);

  it('muestra el costo promedio y avisa si el precio nuevo sigue bajo el costo, pero deja guardar', async () => {
    await openDetail('Atún', underCost);
    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));

    await type('6000');

    expect(await screen.findByText(/^Costo promedio .*6\.200$/)).toBeTruthy();
    expect(screen.getByText(/Cada venta da pérdida de .*200\. Puedes guardarlo así/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.productChanges).toEqual([{ id: 'p-Atún', body: { salePrice: 6000 } }]));
  });

  it('no avisa con un precio sobre el costo ni igual al costo', async () => {
    await openDetail('Atún', underCost);
    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));

    await type('6900');
    expect(screen.queryByText(/Puedes guardarlo así/)).toBeNull();
    expect(screen.getByText(/^Costo promedio .*6\.200$/)).toBeTruthy();

    await type('6200');
    expect(screen.queryByText(/Puedes guardarlo así/)).toBeNull();
  });

  it('al subir el precio sobre el costo el aviso del detalle se va solo', async () => {
    await openDetail('Atún', underCost);
    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));
    await type('6900');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(screen.queryByText(/^Cada venta da pérdida de .*500$/)).toBeNull());
    expect(screen.queryByText('Bajo el costo')).toBeNull();
    expect(screen.getByText(/^.*700 \(11,3 %\)$/)).toBeTruthy();
  });

  it('sin costo no avisa', async () => {
    await openDetail('Atún', { costPrice: 0, salePrice: 5700, lossPerUnit: null });
    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));

    await type('1');

    expect(screen.queryByText(/Puedes guardarlo así/)).toBeNull();
  });
});
