import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, paymentMethod, pendingSale, product, seller } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openTab(tab: RegExp) {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: tab }));
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function add(search: string, name: string) {
  await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), search);
  await fireEvent.press(await screen.findByRole('button', { name: `Agregar ${name}` }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.role = 'ADMIN';
  api.currentShift = openShift('Caja 1');
  api.products = [
    product('Arroz', { salePrice: 2500, currentStock: 10 }),
    product('Panela', { salePrice: 3000, currentStock: 1 }),
    product('Sal', { salePrice: 1000, currentStock: 0 }),
  ];
  api.sellers = [seller('Laura')];
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH')];
});

describe('enviar para aprobación', () => {
  it('el administrador agrega sin stock, ve lo que falta y envía la venta para aprobación', async () => {
    await openTab(/^Vender, tab/);
    await add('sal', 'Sal');
    await add('pan', 'Panela');
    await press('Sumar uno de Panela');
    await press('Sumar uno de Panela');
    await add('arr', 'Arroz');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Laura' }));

    expect(screen.getByText('Faltan 2 (quedan 1)')).toBeTruthy();
    expect(screen.getByText('Falta 1 (quedan 0)')).toBeTruthy();
    expect(screen.getByText(/No hay stock suficiente: el propietario debe aprobar esta venta/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull();

    await press('Enviar para aprobación');

    expect(await screen.findByText('Venta enviada para aprobación')).toBeTruthy();
    expect(screen.getByLabelText('Estado: Pendiente de aprobación')).toBeTruthy();
    expect(api.saleRequests).toEqual([]);
    expect(api.pendingRequests).toEqual([
      {
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: {
          sellerId: 'se-Laura',
          status: 'PAID',
          items: [
            { productId: 'p-Sal', quantity: 1, unitPrice: 1000 },
            { productId: 'p-Panela', quantity: 3, unitPrice: 3000 },
            { productId: 'p-Arroz', quantity: 1, unitPrice: 2500 },
          ],
          payments: [{ paymentMethodId: 'pm-Efectivo', amount: 12500 }],
        },
      },
    ]);
  });

  it('si otra caja vendió las últimas unidades, ofrece enviarla para aprobación', async () => {
    await openTab(/^Vender, tab/);
    await add('pan', 'Panela');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Laura' }));
    api.products = api.products.map((item) => (item.name === 'Panela' ? { ...item, currentStock: 0 } : item));

    await press('Cobrar');

    expect(await screen.findByText('Panela: pides 1, quedan 0')).toBeTruthy();
    await press('Enviar para aprobación');

    expect(await screen.findByText('Venta enviada para aprobación')).toBeTruthy();
    expect(api.pendingRequests).toHaveLength(1);
  });

  it('al propietario no se le ofrece enviar para aprobación: cobra y decide en el popup', async () => {
    api.role = 'OWNER';
    await openTab(/^Vender, tab/);
    await add('sal', 'Sal');

    expect(screen.getByRole('button', { name: 'Cobrar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enviar para aprobación' })).toBeNull();
  });
});

describe('ver y retirar', () => {
  it('lista sus ventas pendientes con su estado, abre el detalle y la retira', async () => {
    api.pendingSales = [
      pendingSale('ps-1', { total: 9000 }),
      pendingSale('ps-2', { status: 'REJECTED', total: 4000 }),
      pendingSale('ps-3', { status: 'APPROVED', saleId: 'v-9', total: 3000 }),
      pendingSale('ps-4', { status: 'CANCELLED', reason: 'Retirada por quien la pidió', total: 2000 }),
    ];
    await openTab(/^Vender, tab/);
    await press('Ver ventas');

    const section = await screen.findByLabelText('Ventas pendientes de aprobación');
    expect(within(section).getByRole('button', { name: /Pendiente de aprobación, \$\s?9\.000/ })).toBeTruthy();
    expect(within(section).getByRole('button', { name: /Rechazada por el propietario, \$\s?4\.000/ })).toBeTruthy();
    expect(within(section).getByRole('button', { name: /Aprobada, \$\s?3\.000/ })).toBeTruthy();
    expect(within(section).getByRole('button', { name: /Cancelada, \$\s?2\.000/ })).toBeTruthy();

    await fireEvent.press(within(section).getByRole('button', { name: /Pendiente de aprobación/ }));
    expect(await screen.findByText('Faltan 2 (quedan 1)')).toBeTruthy();
    await press('Retirar solicitud');
    await press('Sí, retirar');

    expect(await screen.findByLabelText('Estado: Cancelada')).toBeTruthy();
    expect(screen.getByText('Retirada por quien la pidió')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retirar solicitud' })).toBeNull();
    expect(api.withdrawRequests).toEqual([{ id: 'ps-1', key: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
  });

  it('una rechazada dice «Rechazada por el propietario» y no se retira', async () => {
    api.pendingSales = [pendingSale('ps-2', { status: 'REJECTED' })];
    await openTab(/^Vender, tab/);
    await press('Ver ventas');
    await fireEvent.press(await screen.findByRole('button', { name: /Rechazada por el propietario/ }));

    expect(await screen.findByLabelText('Estado: Rechazada por el propietario')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retirar solicitud' })).toBeNull();
  });

  it('el propietario no ve esta sección: su bandeja es otra', async () => {
    api.role = 'OWNER';
    api.pendingSales = [pendingSale('ps-1')];
    await openTab(/^Vender, tab/);
    await press('Ver ventas');

    expect(await screen.findByText('Todavía no hay ventas')).toBeTruthy();
    expect(screen.queryByLabelText('Ventas pendientes de aprobación')).toBeNull();
  });
});

describe('cuando no se sabe si la solicitud de aprobación se guardó', () => {
  async function requestWithoutAnswer() {
    await openTab(/^Vender, tab/);
    await add('sal', 'Sal');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Laura' }));
    api.dropNextAnswer = true;
    await press('Enviar para aprobación');
    await screen.findByText(/No sabemos si se guardó.*revisa las ventas/);
  }

  it('bloquea el carrito y reintentar repite la misma petición', async () => {
    await requestWithoutAnswer();

    await press('Sumar uno de Sal');
    expect(screen.getByLabelText('Cantidad de Sal: 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enviar para aprobación' })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Venta enviada para aprobación')).toBeTruthy();
    expect(api.pendingRequests[1]).toEqual(api.pendingRequests[0]);
    expect(api.pendingSales).toHaveLength(1);
  });

  it('descartar vuelve a leer las ventas pendientes y vacía la venta', async () => {
    await requestWithoutAnswer();
    const read = () => api.requests.filter((request) => request === 'GET /api/v1/pending-sales').length;
    const readings = read();

    api.offline = false;
    await press('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Cantidad de Sal: 1')).toBeNull());
    expect(read()).toBe(readings + 1);
  });
});
