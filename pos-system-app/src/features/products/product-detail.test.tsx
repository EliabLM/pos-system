import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, product } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

/** Opens the app signed in, with `shown` listed and its detail ready to be opened. */
async function openDetailOf(shown: ReturnType<typeof detail>) {
  api.products = [product(shown.name, { ...shown })];
  api.details.set(shown.id, shown);
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await fireEvent.press(await screen.findByLabelText(new RegExp(`^${shown.name}(,|$)`)));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('detalle del producto', () => {
  it('muestra todos los campos, y el costo al propietario', async () => {
    await openDetailOf(
      detail('Arroz', {
        description: 'Arroz blanco de 500 g',
        sku: 'ARZ-500',
        barcode: '7701234000017',
        salePrice: 2400,
        costPrice: 1800,
        currentStock: 12,
        minStock: 5,
        imageUrl: 'https://pos.test/api/images/arroz.webp',
        category: { id: 'c1', name: 'Despensa' },
        brand: { id: 'b1', name: 'La Granja' },
        unitMeasure: { id: 'u1', name: 'Kilogramo', abbreviation: 'kg' },
      }),
    );

    expect(await screen.findByText('Arroz blanco de 500 g')).toBeTruthy();
    expect(screen.getByText(/2\.400/)).toBeTruthy();
    expect(screen.getByText('Costo')).toBeTruthy();
    expect(screen.getByText(/1\.800/)).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('Despensa')).toBeTruthy();
    expect(screen.getByText('La Granja')).toBeTruthy();
    expect(screen.getByText('Kilogramo (kg)')).toBeTruthy();
    expect(screen.getByText('ARZ-500')).toBeTruthy();
    expect(screen.getByText('7701234000017')).toBeTruthy();
    expect(screen.getByLabelText('Foto de Arroz')).toBeTruthy();
  });

  it('sin costo en la respuesta (administrador) no muestra el costo', async () => {
    await openDetailOf(detail('Arroz', { salePrice: 2400 }));

    expect(await screen.findByText('Precio de venta')).toBeTruthy();
    expect(screen.queryByText('Costo')).toBeNull();
  });

  it('los datos que faltan se muestran con un guion y la imagen con un marcador', async () => {
    await openDetailOf(detail('Arroz'));

    expect(await screen.findByText('Precio de venta')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5);
    expect(screen.getByLabelText('Arroz sin foto')).toBeTruthy();
  });

  it('marca Stock bajo o Agotado', async () => {
    await openDetailOf(detail('Arroz', { currentStock: 5, minStock: 5 }));
    expect(await screen.findByText('Precio de venta')).toBeTruthy();
    expect(screen.getAllByText('Stock bajo').length).toBeGreaterThan(0);
  });

  it('marca Agotado sin stock', async () => {
    await openDetailOf(detail('Leche', { currentStock: 0 }));
    expect(await screen.findByText('Precio de venta')).toBeTruthy();
    expect(screen.getAllByText('Agotado').length).toBeGreaterThan(0);
  });

  it('si el producto ya no existe lo dice y deja volver', async () => {
    const gone = detail('Arroz');
    await openDetailOf(gone);
    api.details.delete(gone.id);
    queryClient.clear();

    expect(await screen.findByText('No existe ese producto')).toBeTruthy();
  });

  it('con error del servidor ofrece reintentar', async () => {
    const shown = detail('Arroz', { description: 'Blanco' });
    api.products = [product('Arroz', { id: shown.id })];
    api.details.set(shown.id, shown);
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/products' });
    await screen.findByText('Arroz');
    api.failProducts = true;
    await fireEvent.press(screen.getByLabelText('Arroz'));

    expect(await screen.findByText('Error interno')).toBeTruthy();

    api.failProducts = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Blanco')).toBeTruthy();
  });
});
