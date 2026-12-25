import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Purchase, SupplierPayment } from '@pos/dto-types';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, paymentMethod, PASSWORD, purchase } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const togglePlan = async () => fireEvent(await screen.findByRole('switch', { name: 'Plan de pagos' }), 'valueChange', true);
const choose = async (name: string) => fireEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }));
const pick = async (field: string, option: string) => {
  await press(new RegExp(`^${field}:`));
  fireEvent.press(await screen.findByRole('radio', { name: option }));
};

const advancePayment = (amount: number): SupplierPayment => ({
  id: 'sp-9',
  paymentDate: '2026-12-20',
  amount,
  paymentMethod: { id: 'pm-Transferencia', name: 'Transferencia', type: 'TRANSFER' },
  notes: 'Anticipo',
  createdBy: { id: 'u1', name: 'Eliab' },
  createdAt: '2026-12-20T15:00:00.000Z',
});

const LINES = [
  { product: 'Atún en lata 170 g', quantity: 24, unitCost: 6800 },
  { product: 'Aceite vegetal 1 L', quantity: 24, unitCost: 9300 },
  { product: 'Arroz blanco 500 g', quantity: 48, unitCost: 2600 },
];

const pending = (fields: Partial<Purchase> = {}) =>
  purchase('C-0221', 'Distribuidora La Sabana', LINES, { payments: [advancePayment(200_000)], ...fields });

async function openReceive(number = 'C-0221') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/purchases/pu-${number}` });
  await screen.findByRole('header', { name: `Compra ${number}` });
  await press('Recibir');
  await screen.findByRole('header', { name: `Recibir ${number}` });
}

beforeEach(async () => {
  jest.useFakeTimers({
    now: new Date('2026-12-24T15:00:00Z'),
    doNotFake: [
      'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval',
      'setTimeout', 'clearTimeout',
    ],
  });
  api = fakeApi();
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Transferencia', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
  for (const line of LINES) api.details.set(`p-${line.product}`, detail(line.product, { currentStock: 0 }));
  api.purchases = [pending()];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('recibir una compra pregunta cómo se paga', () => {
  it('muestra lo que falta y propone pagarla completa con el medio en efectivo', async () => {
    await openReceive();

    const balance = within(await screen.findByTestId('receive-balance'));
    expect(balance.getByLabelText(/^Anticipos: \$\s?200\.000$/)).toBeTruthy();
    expect(balance.getByLabelText(/^Falta por pagar: \$\s?311\.200$/)).toBeTruthy();
    expect(screen.getByText(/Total \$\s?511\.200/)).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Pagada completa/, checked: true })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /^Medio de pago: Efectivo/ })).toBeTruthy();
    expect(screen.getByText(/Registra un pago de \$\s?311\.200 con fecha de hoy\./)).toBeTruthy();
    expect(api.receiveRequests).toEqual([]);
  });

  it('pagada completa envía solo el medio de pago y la compra queda pagada', async () => {
    await openReceive();
    await pick('Medio de pago', 'Transferencia');
    await press('Recibir compra');

    expect(await screen.findByRole('header', { name: 'Compra recibida' })).toBeTruthy();
    expect(api.receiveRequests).toEqual([{ id: 'pu-C-0221', key: KEY, body: { payment: { paymentMethodId: 'pm-Transferencia' } } }]);
    expect(screen.getByText(/La compra quedó pagada\./)).toBeTruthy();
    await press('Listo');
    expect(await screen.findByLabelText('Estado: Pagada')).toBeTruthy();
    expect(screen.getByLabelText(/^Pagado: \$\s?511\.200$/)).toBeTruthy();
    expect(screen.getByLabelText('Atún en lata 170 g, stock nuevo: 24')).toBeTruthy();
  });

  it('queda debiendo con pago inicial y plan muestra el resumen y envía los dos', async () => {
    await openReceive();
    await choose('Queda debiendo');
    await press('Agregar pago inicial');
    await type('Monto', '111.200');
    await pick('Medio de pago', 'Transferencia');
    await togglePlan();
    await type('Cuota', '100.000');
    await type('Primera fecha', '31/12/2026');

    expect(await screen.findByText(/Quedas debiendo \$\s?200\.000 en 2 cuotas/)).toBeTruthy();
    expect(screen.getByText('31 dic')).toBeTruthy();
    expect(screen.getByText('7 ene 2027')).toBeTruthy();
    await press('Recibir compra');

    expect(await screen.findByText(/Quedas debiendo \$\s?200\.000 en 2 cuotas; la primera el 31 dic\./)).toBeTruthy();
    expect(api.receiveRequests).toEqual([
      {
        id: 'pu-C-0221',
        key: KEY,
        body: {
          payment: { paymentMethodId: 'pm-Transferencia', amount: 111_200 },
          plan: { frequency: 'WEEKLY', installmentAmount: 100_000, firstDate: '2026-12-31' },
        },
      },
    ]);
    await press('Listo');
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?200\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 1: 31 dic 2026, \$\s?100\.000, Por venir$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 2: 7 ene 2027, \$\s?100\.000, Por venir$/)).toBeTruthy();
  });

  it('queda debiendo sin pago inicial ni plan no envía nada y suma a lo que debes sin plan', async () => {
    await openReceive();
    await choose('Queda debiendo');

    expect(await screen.findByText(/Sin plan: suma a lo que debes, nunca sale vencida\./)).toBeTruthy();
    await press('Recibir compra');

    expect(await screen.findByText(/Quedas debiendo \$\s?311\.200\./)).toBeTruthy();
    expect(api.receiveRequests).toEqual([{ id: 'pu-C-0221', key: KEY, body: null }]);
    await press('Listo');
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?311\.200$/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Vencido:/)).toBeNull();
  });

  it('un pago inicial mayor que lo que falta no se envía y dice cuánto falta', async () => {
    await openReceive();
    await choose('Queda debiendo');
    await press('Agregar pago inicial');
    await type('Monto', '400.000');
    await pick('Medio de pago', 'Transferencia');
    await press('Recibir compra');

    expect(await screen.findByText(/No puede pasar de lo que falta: \$\s?311\.200\./)).toBeTruthy();
    expect(api.receiveRequests).toEqual([]);
  });

  it('un plan sin cuota ni fecha no se envía y marca los dos campos', async () => {
    await openReceive();
    await choose('Queda debiendo');
    await togglePlan();
    await press('Recibir compra');

    expect(await screen.findByText('Escribe un valor de cuota mayor a 0.')).toBeTruthy();
    expect(screen.getByText('Escoge la primera fecha.')).toBeTruthy();
    expect(api.receiveRequests).toEqual([]);
  });

  it('si el servidor rechaza el pago, lo dice y lo escrito sigue ahí', async () => {
    api.purchases = [pending({ payments: [advancePayment(200_000)] })];
    await openReceive();
    await choose('Queda debiendo');
    await press('Agregar pago inicial');
    await type('Monto', '100.000');
    await pick('Medio de pago', 'Efectivo');
    api.paymentMethods = [paymentMethod('Transferencia', 'TRANSFER')];
    await press('Recibir compra');

    expect(await screen.findByText('El medio de pago no existe o está inactivo')).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('100.000');
    expect(screen.queryByRole('header', { name: 'Compra recibida' })).toBeNull();
  });
});

describe('anticipos que cubren el total', () => {
  it('no pregunta, avisa que queda pagada y recibe sin enviar nada', async () => {
    api.purchases = [pending({ payments: [advancePayment(511_200)] })];
    await openReceive();

    expect(await screen.findByText(/Los anticipos cubren el total\. Al recibirla queda pagada\./)).toBeTruthy();
    expect(within(screen.getByTestId('receive-balance')).getByLabelText(/^Falta por pagar: \$\s?0$/)).toBeTruthy();
    expect(screen.queryByText('¿Cómo la pagas?')).toBeNull();
    expect(screen.queryByRole('radio', { name: /Queda debiendo/ })).toBeNull();
    await press('Recibir compra');

    expect(await screen.findByRole('header', { name: 'Compra recibida' })).toBeTruthy();
    expect(api.receiveRequests).toEqual([{ id: 'pu-C-0221', key: KEY, body: null }]);
    await press('Listo');
    expect(await screen.findByLabelText('Estado: Pagada')).toBeTruthy();
  });
});

describe('aviso de precio bajo el costo', () => {
  it('sigue saliendo al terminar, también cuando queda debiendo', async () => {
    api.receiveBelowCost = [
      { id: 'p-Atún en lata 170 g', name: 'Atún en lata 170 g', previousCost: 6000, costPrice: 6800, salePrice: 6500, lossPerUnit: 300, alreadyBelowCost: false },
      { id: 'p-Aceite vegetal 1 L', name: 'Aceite vegetal 1 L', previousCost: 9000, costPrice: 9300, salePrice: 9000, lossPerUnit: 300, alreadyBelowCost: false },
    ];
    api.details.set('p-Atún en lata 170 g', detail('Atún en lata 170 g', { currentStock: 0, costPrice: 6800, salePrice: 6500, lossPerUnit: 300 }));
    api.details.set('p-Aceite vegetal 1 L', detail('Aceite vegetal 1 L', { currentStock: 0, costPrice: 9300, salePrice: 9000, lossPerUnit: 300 }));
    await openReceive();
    await choose('Queda debiendo');
    await press('Recibir compra');

    expect(await screen.findByRole('header', { name: 'Compra recibida' })).toBeTruthy();
    expect(screen.getByText('2 productos quedaron bajo el costo')).toBeTruthy();
    expect(screen.getByText('Atún en lata 170 g · Aceite vegetal 1 L')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver los productos' })).toBeTruthy();
    await press('Listo');
    expect(await screen.findByText('2 productos de esta compra quedaron con el precio bajo el costo')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Editar precio de Atún en lata 170 g' })).toBeTruthy();
  });
});

describe('envío sin respuesta', () => {
  it('conserva lo escrito, no recibe dos veces y reintentar usa la misma clave', async () => {
    await openReceive();
    await choose('Queda debiendo');
    await press('Agregar pago inicial');
    await type('Monto', '111.200');
    await pick('Medio de pago', 'Transferencia');
    api.dropNextReceiveAnswer = true;
    await press('Recibir compra');

    expect(await screen.findByText(/No hubo respuesta del servidor\. Lo que escribiste sigue aquí/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('111.200');
    expect(screen.queryByRole('button', { name: 'Recibir compra' })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByRole('header', { name: 'Compra recibida' })).toBeTruthy();
    expect(api.receiveRequests).toHaveLength(2);
    expect(api.receiveRequests[1]?.key).toBe(api.receiveRequests[0]?.key);
    expect(api.receiveRequests[1]?.body).toEqual(api.receiveRequests[0]?.body);
    expect(api.details.get('p-Arroz blanco 500 g')?.currentStock).toBe(48);
    await press('Listo');
    expect(await screen.findByLabelText(/^Pagado: \$\s?311\.200$/)).toBeTruthy();
  });

  it('descartar relee las compras y cierra sin enviar otra vez', async () => {
    await openReceive();
    await choose('Queda debiendo');
    api.dropNextReceiveAnswer = true;
    await press('Recibir compra');
    await screen.findByText(/No hubo respuesta del servidor/);

    api.offline = false;
    await press('Descartar');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Recibir C-0221' })).toBeNull());
    expect(api.receiveRequests).toHaveLength(1);
    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
  });

  it('sin conexión desde el primer intento no pierde lo escrito ni cambia la clave', async () => {
    await openReceive();
    await screen.findByRole('button', { name: /^Medio de pago: Efectivo/ });
    api.offlinePaths.add('/api/v1/purchases/pu-C-0221/receive');
    await press('Recibir compra');
    expect(await screen.findByText(/No hubo respuesta del servidor\. Lo que escribiste sigue aquí/)).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('header', { name: 'Compra recibida' })).toBeTruthy();
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[1]).toBe(api.sentKeys[0]);
  });
});
