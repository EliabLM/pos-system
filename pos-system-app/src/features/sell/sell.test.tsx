import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import {
  closingShift,
  customer,
  fakeApi,
  ME,
  openShift,
  PASSWORD,
  paymentMethod,
  product,
  seller,
} from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

async function openSell() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function add(search: string, name: string) {
  await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), search);
  await fireEvent.press(await screen.findByRole('button', { name: `Agregar ${name}` }));
}

const chooseSeller = async (name: string) => fireEvent.press(await screen.findByRole('radio', { name }));

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.currentShift = openShift('Caja 1');
  api.products = [
    product('Arroz', { salePrice: 2500, currentStock: 10 }),
    product('Aceite', { salePrice: 12000, currentStock: 4 }),
    product('Panela', { salePrice: 3000, currentStock: 0 }),
  ];
  api.sellers = [seller('Laura'), seller('Pedro')];
  api.paymentMethods = [
    paymentMethod('Efectivo', 'CASH'),
    paymentMethod('Transferencia', 'TRANSFER'),
    paymentMethod('Crédito', 'CREDIT'),
  ];
  api.customers = [customer('Ana', 'Pérez')];
});

describe('productos inactivos en la venta', () => {
  it('el buscador pide solo los activos y no ofrece un producto inactivo', async () => {
    api.role = 'OWNER';
    api.products = [
      product('Arroz', { salePrice: 2500, currentStock: 10 }),
      product('Arroz viejo', { salePrice: 2000, currentStock: 5, isActive: false }),
    ];
    await openSell();
    await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), 'arr');
    await screen.findByRole('button', { name: 'Agregar Arroz' });

    expect(screen.queryByRole('button', { name: 'Agregar Arroz viejo' })).toBeNull();
    expect(api.productQueries.filter((query) => query.has('search')).every((query) => query.get('status') === 'active')).toBe(true);
  });

  it('si la API rechaza un producto que se desactivó, muestra el motivo y no registra la venta', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    api.refuseNextWrite = { status: 422, detail: 'Uno o más productos no existen o están inactivos' };
    await press('Cobrar');

    await screen.findByText('Uno o más productos no existen o están inactivos');
    expect(api.sales).toHaveLength(0);
  });
});

describe('sin turno para vender', () => {
  it('sin turno abierto pide abrirlo y lleva a la pestaña Turno', async () => {
    api.currentShift = null;
    await openSell();

    expect(await screen.findByText('Abre un turno para vender')).toBeTruthy();
    expect(screen.queryByLabelText('Buscar producto')).toBeNull();
    await press('Ir a Turno');

    expect(await screen.findByText('No tienes un turno abierto')).toBeTruthy();
  });

  it('con el turno en cierre no deja vender', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });
    await openSell();

    expect(await screen.findByText('Este turno está en cierre')).toBeTruthy();
    expect(screen.queryByLabelText('Buscar producto')).toBeNull();
  });
});

describe('carrito', () => {
  it('busca productos, ajusta cantidades y muestra el total', async () => {
    await openSell();

    await add('arr', 'Arroz');
    await press('Sumar uno de Arroz');
    await press('Sumar uno de Arroz');
    await add('ace', 'Aceite');

    expect(screen.getByLabelText('Cantidad de Arroz: 3')).toBeTruthy();
    expect(screen.getByLabelText(/^Total: \$\s?19\.500$/)).toBeTruthy();
    expect(api.productQueries.map((query) => query.get('search'))).toEqual(expect.arrayContaining(['arr', 'ace']));

    await press('Quitar uno de Aceite');
    expect(screen.queryByLabelText(/^Cantidad de Aceite/)).toBeNull();
    expect(screen.getByLabelText(/^Total: \$\s?7\.500$/)).toBeTruthy();
  });

  it('un producto agotado se marca «Sin stock», se puede agregar y dice lo que falta', async () => {
    await openSell();

    await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), 'pan');
    const panela = await screen.findByRole('button', { name: 'Agregar Panela' });
    expect(screen.getByText('Sin stock')).toBeTruthy();
    await fireEvent.press(panela);

    expect(screen.getByLabelText('Cantidad de Panela: 1')).toBeTruthy();
    expect(screen.getByText('Falta 1 (quedan 0)')).toBeTruthy();
  });

  it('deja pedir más de las unidades disponibles y dice cuántas faltan', async () => {
    await openSell();
    await add('ace', 'Aceite');
    for (let index = 0; index < 5; index++) await press('Sumar uno de Aceite');

    expect(screen.getByLabelText('Cantidad de Aceite: 6')).toBeTruthy();
    expect(screen.getByText('Faltan 2 (quedan 4)')).toBeTruthy();
  });
});

describe('cobrar', () => {
  it('vende pagada con dos medios de pago y muestra el número de la venta', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await press('Sumar uno de Arroz');
    await add('ace', 'Aceite');
    await chooseSeller('Laura');

    await fireEvent.changeText(screen.getByLabelText('Monto del pago 1'), '10.000');
    await press('Agregar medio de pago');
    await fireEvent.press(screen.getByRole('radio', { name: 'Transferencia, pago 2' }));
    await fireEvent.changeText(screen.getByLabelText('Monto del pago 2'), '7000');
    await press('Cobrar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests).toEqual([
      {
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: {
          sellerId: 'se-Laura',
          status: 'PAID',
          items: [
            { productId: 'p-Arroz', quantity: 2, unitPrice: 2500 },
            { productId: 'p-Aceite', quantity: 1, unitPrice: 12000 },
          ],
          payments: [
            { paymentMethodId: 'pm-Efectivo', amount: 10000 },
            { paymentMethodId: 'pm-Transferencia', amount: 7000 },
          ],
        },
      },
    ]);

    await press('Nueva venta');
    expect(await screen.findByLabelText('Buscar producto')).toBeTruthy();
    expect(screen.queryByLabelText(/^Cantidad de/)).toBeNull();
  });

  it('con un solo medio y el monto vacío cobra el total', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Pedro');
    await press('Cobrar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests[0]?.body.payments).toEqual([{ paymentMethodId: 'pm-Efectivo', amount: 2500 }]);
  });

  it('si el medio elegido se desactiva en Configuración, pide elegir otro y no envía la venta', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Pedro');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Transferencia, pago 1' }));

    api.paymentMethods = api.paymentMethods.filter((method) => method.name !== 'Transferencia');
    await queryClient.invalidateQueries({ queryKey: ['payment-methods'] });
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Transferencia, pago 1' })).toBeNull());
    await press('Cobrar');

    expect(screen.getByText('Elige el medio de cada pago')).toBeTruthy();
    expect(api.saleRequests).toEqual([]);
  });

  it('no ofrece el medio de pago «Crédito»: la venta a crédito se elige aparte', async () => {
    await openSell();
    await add('arr', 'Arroz');

    expect(await screen.findByRole('radio', { name: 'Efectivo, pago 1' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Crédito, pago 1' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'A crédito' })).toBeTruthy();
  });

  it('deja una venta a crédito con cliente, vencimiento y sin pagos: la fila de pago vacía no estorba', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'ana');
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir Ana Pérez' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '15/01/2027');
    await press('Dejar a crédito');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por cobrar: \$\s?2\.500$/)).toBeTruthy();
    expect(api.saleRequests[0]?.body).toEqual({
      sellerId: 'se-Laura',
      customerId: 'c-Ana-Pérez',
      status: 'CREDIT',
      dueDate: '2027-01-15',
      items: [{ productId: 'p-Arroz', quantity: 1, unitPrice: 2500 }],
      payments: [],
    });
  });

  it('dice qué falta sin enviar nada: vendedor, pagos que no suman y vencimiento', async () => {
    await openSell();
    await add('arr', 'Arroz');

    await press('Cobrar');
    expect(await screen.findByText('Elige el vendedor')).toBeTruthy();

    await chooseSeller('Laura');
    await fireEvent.changeText(screen.getByLabelText('Monto del pago 1'), '1000');
    await press('Cobrar');
    expect(await screen.findByText(/^Los pagos deben sumar el total: faltan \$\s?1\.500$/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await press('Dejar a crédito');
    expect(
      await screen.findByText('Elige el cliente: una venta a crédito necesita saber a quién cobrarle'),
    ).toBeTruthy();
    expect(screen.getByText('Cliente (obligatorio a crédito)')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'ana');
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir Ana Pérez' }));
    await press('Dejar a crédito');
    expect(await screen.findByText('Escribe la fecha de vencimiento (DD/MM/AAAA)')).toBeTruthy();
    expect(api.saleRequests).toEqual([]);
  });

  it('una venta pagada no pide cliente y a crédito sin cliente no pierde lo escrito', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    expect(screen.getByText('Cliente (opcional)')).toBeTruthy();
    await press('Cobrar');
    await screen.findByText('Venta A-000001');
    expect(api.saleRequests[0]?.body).not.toHaveProperty('customerId');
  });

  it('a crédito sin cliente deja el carrito, el vendedor y el vencimiento como estaban', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '15/01/2027');
    await press('Dejar a crédito');

    expect(
      await screen.findByText('Elige el cliente: una venta a crédito necesita saber a quién cobrarle'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Cantidad de Arroz: 1')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Laura' })).toBeChecked();
    expect(screen.getByLabelText('Vencimiento').props.value).toBe('15/01/2027');
    expect(api.saleRequests).toEqual([]);
  });

  it('con el turno en cierre al confirmar, lo dice', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });
    await press('Cobrar');

    expect((await screen.findAllByText('Este turno está en cierre')).length).toBeGreaterThan(0);
  });
});

describe('el propietario vende sin stock', () => {
  async function chargeWithoutStock() {
    await openSell();
    await add('pan', 'Panela');
    await press('Sumar uno de Panela');
    await press('Sumar uno de Panela');
    await chooseSeller('Laura');
    await press('Cobrar');
    await screen.findByRole('header', { name: 'Falta stock para esta venta' });
  }

  it('un popup lista cada producto sin stock, lo que falta y la entrada que se creará', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await press('Sumar uno de Arroz');
    await add('pan', 'Panela');
    await add('ace', 'Aceite');
    await chooseSeller('Laura');
    const rice = api.products.find((item) => item.name === 'Arroz');
    if (rice) rice.currentStock = 0;

    await press('Cobrar');

    expect(await screen.findByRole('header', { name: 'Falta stock para esta venta' })).toBeTruthy();
    expect(screen.getByLabelText('Arroz: faltan 2 (quedan 0)')).toBeTruthy();
    expect(screen.getByText('Se creará una entrada automática de 2 unidades para poder venderlo')).toBeTruthy();
    expect(screen.getByLabelText('Panela: falta 1 (quedan 0)')).toBeTruthy();
    expect(screen.getByText('Se creará una entrada automática de 1 unidad para poder venderlo')).toBeTruthy();
    expect(screen.queryByLabelText(/^Aceite: falta/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Aprobar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeTruthy();
    expect(api.sales).toEqual([]);
  });

  it('«Rechazar» vuelve al carrito sin registrar nada', async () => {
    await chargeWithoutStock();

    await press('Rechazar');

    expect(screen.queryByRole('header', { name: 'Falta stock para esta venta' })).toBeNull();
    expect(screen.getByLabelText('Cantidad de Panela: 3')).toBeTruthy();
    expect(screen.getByText('Faltan 3 (quedan 0)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cobrar' })).toBeTruthy();
    expect(api.saleRequests).toHaveLength(1);
    expect(api.sales).toEqual([]);
  });

  it('«Aprobar» registra la venta con la aprobación y otra Idempotency-Key', async () => {
    await chargeWithoutStock();

    await press('Aprobar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests.map((request) => request.body.approveWithoutStock)).toEqual([undefined, true]);
    expect(api.saleRequests[1]?.key).not.toBe(api.saleRequests[0]?.key);
    expect(api.sales).toMatchObject([{ approvedWithoutStock: true }]);
  });

  it('sin red al aprobar, el reintento repite la aprobación con la misma clave', async () => {
    await chargeWithoutStock();
    api.dropNextSaleAnswer = true;
    await press('Aprobar');

    expect(await screen.findByText(OFFLINE)).toBeTruthy();
    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests).toHaveLength(3);
    expect(api.saleRequests[2]).toEqual(api.saleRequests[1]);
    expect(api.sales).toHaveLength(1);
  });
});

describe('sin conexión', () => {
  it('avisa sin red, no guarda nada y el reintento usa la misma clave', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    api.dropNextSaleAnswer = true;
    await press('Cobrar');

    expect(await screen.findByText(OFFLINE)).toBeTruthy();
    expect(screen.getByLabelText('Cantidad de Arroz: 1')).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    await waitFor(() => expect(api.saleRequests).toHaveLength(2));
    expect(api.saleRequests[1]?.key).toBe(api.saleRequests[0]?.key);
    expect(api.sales).toHaveLength(1);
  });
});

describe('cuando no se sabe si la venta se guardó', () => {
  async function chargeWithoutAnswer() {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    api.dropNextAnswer = true;
    await press('Cobrar');
    await screen.findByText(OFFLINE);
  }

  it('bloquea el carrito, el vendedor, el cliente y los pagos, y reintentar repite la misma petición', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'ana');
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir Ana Pérez' }));
    await fireEvent.changeText(screen.getByLabelText('Monto del pago 1'), '2500');
    api.dropNextAnswer = true;
    await press('Cobrar');
    await screen.findByText(OFFLINE);

    await press('Sumar uno de Arroz');
    await press('Agregar Arroz');
    await fireEvent.press(screen.getByRole('radio', { name: 'Pedro' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Transferencia, pago 1' }));
    await fireEvent.changeText(screen.getByLabelText('Monto del pago 1'), '1000');

    expect(screen.queryByRole('button', { name: 'Quitar cliente' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Agregar medio de pago' })).toBeNull();
    expect(screen.getByLabelText('Cantidad de Arroz: 1')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Laura' })).toBeChecked();
    expect(screen.getByText('Cliente: Ana Pérez')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Pagada' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Efectivo, pago 1' })).toBeChecked();
    expect(screen.getByLabelText('Monto del pago 1').props.value).toBe('2500');
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests).toHaveLength(2);
    expect(api.saleRequests[1]).toEqual(api.saleRequests[0]);
    expect(api.sales).toHaveLength(1);
  });

  it('descartar vuelve a leer las ventas y deja una venta nueva, con otra clave', async () => {
    await chargeWithoutAnswer();
    expect(screen.getByText(/No sabemos si se guardó.*revisa las ventas/)).toBeTruthy();
    const readings = api.saleQueries.length;

    api.offline = false;
    await press('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Cantidad de Arroz: 1')).toBeNull());
    expect(api.saleQueries.length).toBe(readings + 1);

    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    await press('Cobrar');
    expect(await screen.findByText('Venta A-000002')).toBeTruthy();
    expect(api.saleRequests[1]?.key).not.toBe(api.saleRequests[0]?.key);
  });

  it('si al descartar no se pueden leer las ventas, la venta sigue bloqueada y conserva su clave', async () => {
    await chargeWithoutAnswer();

    await press('Descartar');

    expect(await screen.findByText(/No se pudo revisar/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Cantidad de Arroz: 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull();

    api.offline = false;
    await press('Reintentar');
    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests[1]?.key).toBe(api.saleRequests[0]?.key);
    expect(api.sales).toHaveLength(1);
  });

  it('un reintento frenado por el límite de peticiones no resuelve la duda: sigue con la misma clave', async () => {
    await chargeWithoutAnswer();
    api.offline = false;
    api.refuseNextWrite = { status: 429, detail: 'Espera un momento antes de volver a intentar' };

    await press('Reintentar');
    expect(await screen.findByText('Espera un momento antes de volver a intentar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull();

    await press('Reintentar');
    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(new Set(api.sentKeys).size).toBe(1);
    expect(api.sales).toHaveLength(1);
  });

  it('un rechazo de la API deja corregir la venta y enviarla con otra clave', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await chooseSeller('Laura');
    api.refuseNextWrite = { status: 422, detail: 'Método de pago no válido' };
    await press('Cobrar');
    await screen.findByText('Método de pago no válido');
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull();

    await press('Sumar uno de Arroz');
    await press('Cobrar');

    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests[0]?.body.items[0]?.quantity).toBe(2);
    expect(new Set(api.sentKeys).size).toBe(2);
  });

  it('cerrar sesión avisa antes de perder el intento', async () => {
    const warning = watchLeaveWarning();
    await chargeWithoutAnswer();
    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: /^Más, tab/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    expect(warning.times()).toBe(1);
    expect(screen.queryByText('Bienvenido')).toBeNull();

    await warning.choose('Salir');
    expect(await screen.findByText('Bienvenido')).toBeTruthy();
  });
});
