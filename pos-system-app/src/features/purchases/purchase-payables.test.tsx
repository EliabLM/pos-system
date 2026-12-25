import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { Purchase, SupplierDiscount, SupplierPayment } from '@pos/dto-types';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, paymentMethod, PASSWORD, purchase } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const pick = async (field: string, option: string) => {
  await press(new RegExp(`^${field}:`));
  fireEvent.press(await screen.findByRole('radio', { name: option }));
};

const payment = (id: string, method: string, amount: number, paymentDate: string, notes: string | null): SupplierPayment => ({
  id,
  paymentDate,
  amount,
  paymentMethod: { id: `pm-${method}`, name: method, type: method === 'Efectivo' ? 'CASH' : 'TRANSFER' },
  notes,
  createdBy: { id: 'u1', name: 'Eliab' },
  createdAt: '2026-12-12T15:00:00.000Z',
  receipts: [],
});

const discount: SupplierDiscount = {
  id: 'sd-1',
  discountDate: '2026-12-20',
  amount: 280_000,
  reason: '2 bultos de arroz mojados',
  createdBy: { id: 'u1', name: 'Eliab' },
  createdAt: '2026-12-20T15:00:00.000Z',
};

const LINES = [
  { product: 'Arroz blanco 500 g', quantity: 600, unitCost: 2600 },
  { product: 'Fríjol cargamanto 500 g', quantity: 200, unitCost: 5800 },
  { product: 'Lenteja 500 g', quantity: 200, unitCost: 3400 },
];

const owing = (fields: Partial<Purchase> = {}) =>
  purchase('C-0214', 'Distribuidora La Sabana', LINES, {
    status: 'RECEIVED',
    paymentStatus: 'OWING',
    purchaseDate: '2026-12-12T14:20:00.000Z',
    receivedDate: '2026-12-12T14:20:00.000Z',
    payments: [payment('sp-0', 'Transferencia', 1_000_000, '2026-12-12', 'Pago inicial')],
    discounts: [discount],
    plan: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' },
    ...fields,
  });

const advance = () =>
  purchase(
    'C-0221',
    'Distribuidora La Sabana',
    [
      { product: 'Atún en lata 170 g', quantity: 24, unitCost: 6800 },
      { product: 'Aceite vegetal 1 L', quantity: 24, unitCost: 9300 },
      { product: 'Arroz blanco 500 g', quantity: 48, unitCost: 2600 },
    ],
    { payments: [payment('sp-9', 'Transferencia', 200_000, '2026-12-20', 'Anticipo')] },
  );

async function openDetail(number: string) {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/purchases/pu-${number}` });
  await screen.findByRole('header', { name: `Compra ${number}` });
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
  api.purchases = [owing()];
  serveWith(api);
  await signOut();
  queryClient.clear();
  clearNotice();
});

describe('detalle de una compra con saldo', () => {
  it('muestra lo pagado, las rebajas, el saldo, lo vencido, las cuotas y las rebajas', async () => {
    await openDetail('C-0214');

    expect(await screen.findByLabelText('Estado: Vencida')).toBeTruthy();
    expect(screen.getByLabelText(/^Total: \$\s?3\.400\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Pagado: \$\s?1\.000\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Rebajas: \$\s?280\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?2\.120\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Vencido: \$\s?600\.000$/)).toBeTruthy();
    expect(screen.getByText(/\$\s?600\.000 cada semana desde el 19 dic 2026\. La última cuota es lo que reste\./)).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 1: 19 dic 2026, \$\s?600\.000, Vencida$/)).toBeTruthy();
    expect(screen.getByText('Venció hace 5 días')).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 2: 26 dic 2026, \$\s?600\.000, Por venir$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 3: 2 ene 2027, \$\s?600\.000, Por venir$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 4: 9 ene 2027, \$\s?320\.000, Por venir$/)).toBeTruthy();
    expect(screen.getByText('Última: lo que reste')).toBeTruthy();
    expect(screen.getByText('2 bultos de arroz mojados')).toBeTruthy();
    expect(screen.getByText('Transferencia')).toBeTruthy();
    expect(screen.getByText('12 dic 2026 · Pago inicial')).toBeTruthy();
  });

  it('registrar un pago manda el monto, la fecha de hoy y el medio, y la cuota vencida queda pagada', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');

    expect(await screen.findByText(/Saldo por pagar: \$\s?2\.120\.000/)).toBeTruthy();
    expect(screen.getByLabelText('Fecha').props.value).toBe('24/12/2026');
    await type('Monto', '600.000');
    await pick('Medio de pago', 'Efectivo');
    await type('Nota (opcional)', 'Cuota del 19 dic');
    await press('Guardar pago');

    expect(await screen.findByText(/Pago registrado\. Saldo: \$\s?1\.520\.000\./)).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Registrar pago' })).toBeNull();
    expect(api.payableRequests).toEqual([
      {
        method: 'POST',
        path: 'payments',
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: { amount: 600_000, paymentDate: '2026-12-24', paymentMethodId: 'pm-Efectivo', notes: 'Cuota del 19 dic' },
      },
    ]);
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?1\.520\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Pagado: \$\s?1\.600\.000$/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Vencido:/)).toBeNull();
    expect(screen.getByLabelText(/^Cuota 1: 19 dic 2026, \$\s?600\.000, Pagada$/)).toBeTruthy();
    expect(screen.getByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(screen.getByText('Efectivo')).toBeTruthy();
  });

  it('un monto mayor que el saldo y una fecha futura no se mandan', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');
    await type('Monto', '2.500.000');
    await type('Fecha', '27/12/2026');
    await pick('Medio de pago', 'Efectivo');
    await press('Guardar pago');

    expect(await screen.findByText(/No puede pasar del saldo: \$\s?2\.120\.000\./)).toBeTruthy();
    expect(screen.getByText('La fecha no puede ser futura.')).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
  });

  it('el medio de pago de tipo crédito no aparece', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');
    await press(/^Medio de pago:/);

    expect(await screen.findByRole('radio', { name: 'Efectivo' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Transferencia' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
  });

  it('si el servidor rechaza el pago dice por qué y conserva lo escrito', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');
    await type('Monto', '600.000');
    await pick('Medio de pago', 'Efectivo');
    api.purchases = [owing({ discounts: [{ ...discount, amount: 2_000_000 }] })];
    await press('Guardar pago');

    expect(await screen.findByText(/El pago supera el saldo por pagar de la compra: \$\s?400\.000/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('600.000');
    expect(api.payableRequests).toHaveLength(1);
  });

  it('un envío sin respuesta conserva el intento: reintentar usa la misma clave y no duplica el pago', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');
    await type('Monto', '600.000');
    await pick('Medio de pago', 'Efectivo');
    api.dropNextPayableAnswer = true;
    await press('Guardar pago');

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.editable).toBe(false);

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText(/Pago registrado\. Saldo: \$\s?1\.520\.000\./)).toBeTruthy();
    expect(api.payableRequests).toHaveLength(2);
    expect(api.payableRequests[1]?.key).toBe(api.payableRequests[0]?.key);
    expect(api.purchases[0]?.payments).toHaveLength(2);
  });

  it('un reintento que el servidor rechaza se trata como el envío original y conserva lo escrito', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');
    await type('Monto', '600.000');
    await pick('Medio de pago', 'Efectivo');
    api.offline = true;
    await press('Guardar pago');
    await screen.findByText(/No sabemos si se guardó/);

    api.offline = false;
    api.purchases = [owing({ discounts: [{ ...discount, amount: 2_000_000 }] })];
    await press('Reintentar');

    expect(await screen.findByText(/El pago supera el saldo por pagar de la compra: \$\s?400\.000/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('600.000');
    expect(screen.getByLabelText('Monto').props.editable).not.toBe(false);
  });

  it('descartar un envío sin respuesta relee la compra antes de dejar escribir otra vez', async () => {
    await openDetail('C-0214');
    await press('Registrar pago');
    await type('Monto', '600.000');
    await pick('Medio de pago', 'Efectivo');
    api.dropNextPayableAnswer = true;
    await press('Guardar pago');
    await screen.findByText(/No sabemos si se guardó/);

    api.offline = false;
    await press('Descartar');

    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?1\.520\.000$/)).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Registrar pago' })).toBeNull();
  });
});

describe('editar y borrar un pago', () => {
  beforeEach(() => {
    api.purchases = [
      owing({
        payments: [
          payment('sp-0', 'Transferencia', 1_000_000, '2026-12-12', 'Pago inicial'),
          payment('sp-1', 'Efectivo', 600_000, '2026-12-24', 'Cuota del 19 dic'),
        ],
      }),
    ];
  });

  it('editar manda solo lo que cambia y las cuotas se recalculan', async () => {
    await openDetail('C-0214');
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?1\.520\.000$/)).toBeTruthy();

    await press('Editar pago del 24 dic 2026');
    expect(await screen.findByText(/Máximo: \$\s?2\.120\.000/)).toBeTruthy();
    await type('Monto', '400.000');
    await press('Guardar cambios');

    expect(await screen.findByText(/Pago corregido\. Saldo: \$\s?1\.720\.000\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([
      { method: 'PATCH', path: 'payments/sp-1', key: null, body: { amount: 400_000 } },
    ]);
    expect(await screen.findByText(/^Faltan \$\s?200\.000 · venció hace 5 días$/)).toBeTruthy();
    expect(screen.getByLabelText('Estado: Vencida')).toBeTruthy();
  });

  it('borrar pide confirmación, dice a cuánto vuelve el saldo y qué cuota queda vencida', async () => {
    await openDetail('C-0214');
    await press('Borrar pago del 24 dic 2026');

    expect(await screen.findByRole('header', { name: '¿Borrar este pago?' })).toBeTruthy();
    expect(
      screen.getByText(/El saldo de C-0214 vuelve a \$\s?2\.120\.000 y la cuota del 19 dic 2026 queda vencida otra vez\. El borrado queda en la Bitácora\./),
    ).toBeTruthy();
    expect(api.payableRequests).toEqual([]);

    await press('Borrar');

    expect(await screen.findByText(/Pago borrado\. Saldo: \$\s?2\.120\.000\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([{ method: 'DELETE', path: 'payments/sp-1', key: null, body: null }]);
    expect(await screen.findByLabelText(/^Vencido: \$\s?600\.000$/)).toBeTruthy();
  });

  it('«No» no borra nada', async () => {
    await openDetail('C-0214');
    await press('Borrar pago del 24 dic 2026');
    await press('No');

    expect(screen.queryByRole('header', { name: '¿Borrar este pago?' })).toBeNull();
    expect(api.payableRequests).toEqual([]);
  });

  it('el pago conserva su medio aunque ya esté inactivo', async () => {
    api.paymentMethods = [paymentMethod('Transferencia', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
    await openDetail('C-0214');
    await press('Editar pago del 24 dic 2026');

    expect(await screen.findByRole('button', { name: 'Medio de pago: Efectivo (inactivo)' })).toBeTruthy();
    await type('Nota (opcional)', 'Cuota 1');
    await press('Guardar cambios');

    expect(await screen.findByText(/Pago corregido/)).toBeTruthy();
    expect(api.payableRequests[0]?.body).toEqual({ notes: 'Cuota 1' });
  });
});

describe('rebajas', () => {
  it('registrar una rebaja baja el saldo sin ser un pago', async () => {
    await openDetail('C-0214');
    await press('Rebaja');

    expect(await screen.findByText(/No puede pasar del saldo: \$\s?2\.120\.000/)).toBeTruthy();
    await type('Monto', '100.000');
    await type('Motivo', '1 caja de lenteja con fecha corta');
    await press('Guardar rebaja');

    expect(await screen.findByText(/Rebaja registrada\. Saldo: \$\s?2\.020\.000\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([
      {
        method: 'POST',
        path: 'discounts',
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: { amount: 100_000, reason: '1 caja de lenteja con fecha corta' },
      },
    ]);
    expect(await screen.findByLabelText(/^Rebajas: \$\s?380\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Pagado: \$\s?1\.000\.000$/)).toBeTruthy();
  });

  it('un envío sin respuesta: reintentar la guarda una vez, avisa y cierra la hoja', async () => {
    await openDetail('C-0214');
    await press('Rebaja');
    await type('Monto', '100.000');
    await type('Motivo', '1 caja de lenteja con fecha corta');
    api.dropNextPayableAnswer = true;
    await press('Guardar rebaja');
    await screen.findByText(/No sabemos si se guardó/);

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText(/Rebaja registrada\. Saldo: \$\s?2\.020\.000\./)).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Registrar rebaja' })).toBeNull();
    expect(api.payableRequests).toHaveLength(2);
    expect(api.payableRequests[1]?.key).toBe(api.payableRequests[0]?.key);
    expect(api.purchases[0]?.discounts).toHaveLength(2);
  });

  it('pide el motivo y no deja pasar del saldo', async () => {
    await openDetail('C-0214');
    await press('Rebaja');
    await type('Monto', '3.000.000');
    await press('Guardar rebaja');

    expect(await screen.findByText(/No puede pasar del saldo: \$\s?2\.120\.000\./)).toBeTruthy();
    expect(screen.getByText('Escribe el motivo de la rebaja.')).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
  });

  it('editar y borrar una rebaja', async () => {
    await openDetail('C-0214');
    await press('Editar rebaja del 20 dic 2026');
    await type('Monto', '300.000');
    await press('Guardar cambios');

    expect(await screen.findByText(/Rebaja corregida\. Saldo: \$\s?2\.100\.000\./)).toBeTruthy();
    expect(api.payableRequests[0]).toEqual({ method: 'PATCH', path: 'discounts/sd-1', key: null, body: { amount: 300_000 } });

    await press('Borrar rebaja del 20 dic 2026');
    expect(await screen.findByText(/El saldo de C-0214 vuelve a \$\s?2\.400\.000\./)).toBeTruthy();
    await press('Borrar');

    expect(await screen.findByText(/Rebaja borrada\. Saldo: \$\s?2\.400\.000\./)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('2 bultos de arroz mojados')).toBeNull());
  });
});

describe('plan de pagos', () => {
  it('cambiar el plan muestra las cuotas antes de guardar y manda la regla', async () => {
    await openDetail('C-0214');
    await press('Cambiar plan');

    expect(await screen.findByText(/Cubre el saldo de hoy: \$\s?2\.120\.000/)).toBeTruthy();
    expect(screen.getByLabelText('Valor de la cuota').props.value).toBe('600.000');
    expect(screen.getByLabelText('Primera fecha').props.value).toBe('19/12/2026');
    const preview = within(screen.getByTestId('plan-preview'));
    expect(preview.getByText(/^4 cuotas · cubren \$\s?2\.120\.000$/)).toBeTruthy();
    expect(preview.getByText(/^\$\s?320\.000$/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Quincenal' }));
    await type('Valor de la cuota', '1.000.000');
    await type('Primera fecha', '30/12/2026');
    expect(within(screen.getByTestId('plan-preview')).getByText(/^3 cuotas · cubren/)).toBeTruthy();
    await press('Guardar plan');

    expect(await screen.findByText('Plan de pagos cambiado.')).toBeTruthy();
    expect(api.payableRequests).toEqual([
      { method: 'POST', path: 'payment-plan', key: null, body: { frequency: 'BIWEEKLY', firstDate: '2026-12-30', installmentAmount: 1_000_000 } },
    ]);
    expect(await screen.findByText(/cada 15 días desde el 30 dic 2026/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Vencido:/)).toBeNull();
  });

  it('un solo pago pide solo la fecha y un valor de cuota que daría más de 120 cuotas se rechaza', async () => {
    await openDetail('C-0214');
    await press('Cambiar plan');
    await type('Valor de la cuota', '1.000');
    await press('Guardar plan');

    expect(await screen.findByText('Serían más de 120 cuotas: sube el valor de la cuota.')).toBeTruthy();
    expect(api.payableRequests).toEqual([]);

    await fireEvent.press(screen.getByRole('radio', { name: 'Una vez' }));
    await waitFor(() => expect(screen.queryByLabelText('Valor de la cuota')).toBeNull());
    await type('Fecha de pago', '15/01/2027');
    expect(within(screen.getByTestId('plan-preview')).getByText(/^1 cuota · cubren \$\s?2\.120\.000$/)).toBeTruthy();
    await press('Guardar plan');

    expect(await screen.findByText('Plan de pagos cambiado.')).toBeTruthy();
    expect(api.payableRequests[0]?.body).toEqual({ frequency: 'ONCE', firstDate: '2027-01-15' });
    expect(await screen.findByText('Todo el saldo en una sola fecha: el 15 ene 2027.')).toBeTruthy();
  });

  it('sin plan suma al saldo pero nunca sale vencida, y se puede definir uno', async () => {
    api.purchases = [owing({ plan: null })];
    await openDetail('C-0214');

    expect(await screen.findByText(/Sin plan: la pagas cuando puedas\. Suma a lo que debes, pero nunca sale vencida\./)).toBeTruthy();
    expect(screen.getByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(screen.queryByLabelText(/^Vencido:/)).toBeNull();

    await press('+ Definir plan');
    await type('Valor de la cuota', '600.000');
    await type('Primera fecha', '26/12/2026');
    await press('Guardar plan');

    expect(await screen.findByText('Plan de pagos guardado.')).toBeTruthy();
    expect(api.payableRequests[0]?.body).toEqual({ frequency: 'WEEKLY', firstDate: '2026-12-26', installmentAmount: 600_000 });
  });

  it('quitar el plan deja la compra sin vencer', async () => {
    await openDetail('C-0214');
    await press('Cambiar plan');
    await press('Quitar plan');

    expect(await screen.findByText(/Plan de pagos quitado\. C-0214 sigue sumando a lo que debes, sin vencer\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([{ method: 'DELETE', path: 'payment-plan', key: null, body: null }]);
    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
  });
});

describe('compra pendiente con anticipos', () => {
  beforeEach(() => {
    api.purchases = [advance()];
  });

  it('muestra los anticipos y lo que faltará al recibirla, sin contarla como deuda', async () => {
    await openDetail('C-0221');

    expect(await screen.findByLabelText('Estado: Pendiente')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Anticipos' })).toBeTruthy();
    expect(screen.getByLabelText(/^Total: \$\s?511\.200$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Anticipos: \$\s?200\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Faltará al recibirla: \$\s?311\.200$/)).toBeTruthy();
    expect(screen.getByText('Una compra pendiente no cuenta como deuda: todavía la puedes cancelar.')).toBeTruthy();
    expect(screen.queryByText('Plan de pagos')).toBeNull();
  });

  it('registrar un anticipo dice lo que faltará al recibirla', async () => {
    await openDetail('C-0221');
    await press('Anticipo');
    expect(await screen.findByText(/Falta por pagar: \$\s?311\.200/)).toBeTruthy();
    await type('Monto', '100.000');
    await pick('Medio de pago', 'Efectivo');
    await press('Guardar anticipo');

    expect(await screen.findByText(/Anticipo registrado\. Faltará al recibirla: \$\s?211\.200\./)).toBeTruthy();
    expect(await screen.findByLabelText(/^Anticipos: \$\s?300\.000$/)).toBeTruthy();
  });

  it('cancelar con anticipos explica que primero hay que borrarlos', async () => {
    await openDetail('C-0221');
    await press('Cancelar compra');

    expect(await screen.findByRole('header', { name: 'Todavía no se puede cancelar' })).toBeTruthy();
    expect(
      screen.getByText(/La C-0221 tiene un anticipo de \$\s?200\.000\. Bórralo primero \(o pide la devolución al proveedor\) y después cancela la compra\./),
    ).toBeTruthy();
    expect(api.cancelPurchaseRequests).toEqual([]);
    await press('Entendido');
    expect(screen.queryByRole('header', { name: 'Todavía no se puede cancelar' })).toBeNull();

    await press('Borrar anticipo del 20 dic 2026');
    expect(await screen.findByRole('header', { name: '¿Borrar este anticipo?' })).toBeTruthy();
    expect(screen.getByText(/Lo que falta por pagar de C-0221 vuelve a \$\s?511\.200\./)).toBeTruthy();
    await press('Borrar');
    expect(await screen.findByText(/Anticipo borrado\. Faltará al recibirla: \$\s?511\.200\./)).toBeTruthy();
    expect(await screen.findByText('Todavía no hay anticipos.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('header', { name: '¿Borrar este anticipo?' })).toBeNull());

    await press('Cancelar compra');
    expect(await screen.findByRole('header', { name: '¿Cancelar compra?' })).toBeTruthy();
  });

  it('con varios anticipos habla en plural', async () => {
    api.purchases = [
      purchase('C-0221', 'Distribuidora La Sabana', [{ product: 'Atún', quantity: 10, unitCost: 10_000 }], {
        payments: [payment('a', 'Efectivo', 10_000, '2026-12-20', null), payment('b', 'Efectivo', 20_000, '2026-12-21', null)],
      }),
    ];
    await openDetail('C-0221');
    await press('Cancelar compra');

    expect(await screen.findByText(/La C-0221 tiene anticipos por \$\s?30\.000\. Bórralos primero/)).toBeTruthy();
  });
});

describe('compra pagada o sin datos de pago', () => {
  it('una pagada muestra el saldo en 0 y ya no ofrece pagar, rebajar ni plan', async () => {
    api.purchases = [
      owing({ payments: [payment('sp-0', 'Efectivo', 3_120_000, '2026-12-12', null)], plan: null }),
    ];
    await openDetail('C-0214');

    expect(await screen.findByLabelText('Estado: Pagada')).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?0$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registrar pago' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rebaja' })).toBeNull();
    expect(screen.queryByText('Plan de pagos')).toBeNull();
    expect(screen.getByText('2 bultos de arroz mojados')).toBeTruthy();
  });

  it('una recibida antes de Cuentas por pagar dice que no tiene datos de pago y no admite pagos', async () => {
    api.purchases = [owing({ paymentStatus: 'NO_PAYMENT_DATA', payments: [], discounts: [], plan: null })];
    await openDetail('C-0214');

    expect(await screen.findByLabelText('Estado: Sin datos de pago')).toBeTruthy();
    expect(screen.getByText('Esta compra se recibió antes de usar Cuentas por pagar. No suma a lo que debes.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Todavía la debo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registrar pago' })).toBeNull();
    expect(screen.queryByLabelText(/^Saldo por pagar:/)).toBeNull();
  });
});

describe('lista de compras', () => {
  beforeEach(() => {
    api.purchases = [
      advance(),
      owing(),
      purchase('C-0209', 'Empaques del Valle', [{ product: 'Bolsas', quantity: 10, unitCost: 64_000 }], {
        status: 'RECEIVED',
        paymentStatus: 'OWING',
        payments: [payment('x', 'Efectivo', 100_000, '2026-12-05', null)],
      }),
      purchase('C-0205', 'Distribuidora La Sabana', [{ product: 'Atún', quantity: 72, unitCost: 10_000 }], {
        status: 'RECEIVED',
        paymentStatus: 'OWING',
        payments: [payment('y', 'Efectivo', 720_000, '2026-12-02', null)],
      }),
      purchase('C-0198', 'Distribuidora La Sabana', [{ product: 'Atún', quantity: 1, unitCost: 865_000 }], {
        status: 'RECEIVED',
        paymentStatus: 'NO_PAYMENT_DATA',
      }),
    ];
  });

  async function openList() {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/purchases' });
    await screen.findByRole('button', { name: /C-0221/ });
  }

  it('marca cada compra: pendiente, vencida, con saldo, pagada y sin datos de pago', async () => {
    await openList();

    const row = (number: string) => within(screen.getByRole('button', { name: new RegExp(number) }));
    expect(row('C-0221').getByText('Pendiente')).toBeTruthy();
    expect(row('C-0214').getByText('Vencida')).toBeTruthy();
    expect(row('C-0209').getByText('Con saldo')).toBeTruthy();
    expect(row('C-0205').getByText('Pagada')).toBeTruthy();
    expect(row('C-0198').getByText('Sin datos de pago')).toBeTruthy();
    expect(row('C-0214').getByText(/^C-0214 · 12 dic 2026$/)).toBeTruthy();
  });

  it('los filtros Con saldo y Vencidas piden lo suyo a la API', async () => {
    await openList();

    await press('Con saldo');
    expect(await screen.findByRole('button', { name: /C-0209/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /C-0214/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /C-0205/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /C-0221/ })).toBeNull();

    await press('Vencidas');
    expect(await screen.findByRole('button', { name: /C-0214/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /C-0209/ })).toBeNull();
  });
});
