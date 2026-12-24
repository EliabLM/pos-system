import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, purchase } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

async function receive() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/purchases/pu-COMP-20261210-0002' });
  await screen.findByRole('header', { name: 'Compra COMP-20261210-0002' });
  await press('Recibir');
  fireEvent.press(await screen.findByRole('radio', { name: /^Queda debiendo/ }));
  await press('Recibir compra');
  await press('Listo');
  await screen.findByLabelText('Estado: Con saldo');
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.details.set('p-Arroz', detail('Arroz', { currentStock: 3, costPrice: 1900, salePrice: 1700, lossPerUnit: 200 }));
  api.details.set('p-Panela', detail('Panela', { currentStock: 0, costPrice: 2500, salePrice: 2300, lossPerUnit: 200 }));
  api.purchases = [
    purchase('COMP-20261210-0002', 'Distribuidora Sur', [
      { product: 'Arroz', quantity: 10, unitCost: 1800 },
      { product: 'Panela', quantity: 4, unitCost: 2500 },
    ]),
  ];
});

describe('aviso de precio bajo el costo al recibir una compra', () => {
  it('lista los productos que quedaron bajo el costo con su costo, su precio y la pérdida por unidad', async () => {
    api.receiveBelowCost = [
      { id: 'p-Arroz', name: 'Arroz', previousCost: 1500, costPrice: 1900, salePrice: 1700, lossPerUnit: 200, alreadyBelowCost: false },
      { id: 'p-Panela', name: 'Panela', previousCost: 2400, costPrice: 2500, salePrice: 2300, lossPerUnit: 200, alreadyBelowCost: true },
    ];
    await receive();

    expect(await screen.findByText('2 productos de esta compra quedaron con el precio bajo el costo')).toBeTruthy();
    expect(screen.getByText(/Sube el precio antes de vender/)).toBeTruthy();
    expect(screen.getByLabelText(/^Arroz, pierde \$\s?200 por unidad, costo promedio de \$\s?1\.500 a \$\s?1\.900, precio \$\s?1\.700$/)).toBeTruthy();
    expect(screen.getByText(/Costo promedio \$\s?1\.500 → \$\s?1\.900 · Precio \$\s?1\.700/)).toBeTruthy();
    expect(screen.getAllByText('Ya estaba bajo el costo antes de esta compra.')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Editar precio de Arroz' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar precio de Panela' })).toBeTruthy();
    expect(screen.getByLabelText('Arroz, stock nuevo: 13')).toBeTruthy();
  });

  it('con un solo producto habla en singular', async () => {
    api.receiveBelowCost = [
      { id: 'p-Arroz', name: 'Arroz', previousCost: 1500, costPrice: 1900, salePrice: 1700, lossPerUnit: 200, alreadyBelowCost: false },
    ];
    await receive();

    expect(await screen.findByText('1 producto de esta compra quedó con el precio bajo el costo')).toBeTruthy();
  });

  it('sin productos bajo el costo no hay aviso', async () => {
    await receive();

    expect(await screen.findByLabelText('Arroz, stock nuevo: 13')).toBeTruthy();
    expect(screen.queryByText(/bajo el costo/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar precio/ })).toBeNull();
  });

  it('no frena la recepción: la compra queda recibida aunque haya productos bajo el costo', async () => {
    api.receiveBelowCost = [
      { id: 'p-Arroz', name: 'Arroz', previousCost: 1500, costPrice: 1900, salePrice: 1700, lossPerUnit: 200, alreadyBelowCost: false },
    ];
    await receive();

    expect(api.receiveRequests).toHaveLength(1);
    expect(api.details.get('p-Arroz')?.currentStock).toBe(13);
    expect(screen.queryByRole('button', { name: 'Recibir' })).toBeNull();
  });

  it('«Editar precio» abre el producto con el editor del precio listo, y al subirlo sale de la lista', async () => {
    api.receiveBelowCost = [
      { id: 'p-Arroz', name: 'Arroz', previousCost: 1500, costPrice: 1900, salePrice: 1700, lossPerUnit: 200, alreadyBelowCost: false },
      { id: 'p-Panela', name: 'Panela', previousCost: 2400, costPrice: 2500, salePrice: 2300, lossPerUnit: 200, alreadyBelowCost: true },
    ];
    await receive();

    await press('Editar precio de Arroz');
    const input = await screen.findByLabelText('Nuevo precio de venta');
    fireEvent.changeText(input, '2400');
    await press('Guardar');
    await screen.findByRole('button', { name: 'Editar' });
    expect(api.productChanges).toEqual([{ id: 'p-Arroz', body: { salePrice: 2400 } }]);

    await act(async () => router.back());

    expect(await screen.findByText('1 producto de esta compra quedó con el precio bajo el costo')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar precio de Arroz' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar precio de Panela' })).toBeTruthy();
  });

  it('si no se puede releer el producto, la fila se queda y no se pierde el aviso', async () => {
    api.receiveBelowCost = [
      { id: 'p-Arroz', name: 'Arroz', previousCost: 1500, costPrice: 1900, salePrice: 1700, lossPerUnit: 200, alreadyBelowCost: false },
    ];
    api.offlinePaths.add('/api/v1/products/p-Arroz');
    await receive();

    expect(await screen.findByText('1 producto de esta compra quedó con el precio bajo el costo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar precio de Arroz' })).toBeTruthy();
  });
});
