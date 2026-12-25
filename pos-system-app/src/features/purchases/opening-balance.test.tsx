import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Purchase, SupplierPayment } from '@pos/dto-types';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, paymentMethod, PASSWORD, purchase, supplier } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const SABANA = 'su-Distribuidora La Sabana';

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const pick = async (field: string, option: string) => {
  await press(new RegExp(`^${field}:`));
  await fireEvent.press(await screen.findByRole('radio', { name: option }));
};

const payment = (id: string, amount: number, paymentDate: string): SupplierPayment => ({
  id,
  paymentDate,
  amount,
  paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo', type: 'CASH' },
  notes: null,
  createdBy: { id: 'u1', name: 'Eliab' },
  createdAt: '2026-12-12T15:00:00.000Z',
});

const openingBalance = (fields: Partial<Purchase> = {}) =>
  purchase('SALDO-20261130-0001', 'Distribuidora La Sabana', [], {
    id: 'pu-saldo-1',
    status: 'RECEIVED',
    kind: 'OPENING_BALANCE',
    balanceDate: '2026-11-30',
    total: 450_000,
    purchaseDate: '2026-11-30T17:00:00.000Z',
    receivedDate: '2026-11-30T17:00:00.000Z',
    notes: 'Factura de noviembre, antes de POS',
    paymentStatus: 'OWING',
    ...fields,
  });

const untracked = (fields: Partial<Purchase> = {}) =>
  purchase(
    'C-0198',
    'Distribuidora La Sabana',
    [
      { product: 'Aceite vegetal 1 L', quantity: 50, unitCost: 9_300 },
      { product: 'Azúcar 1 kg', quantity: 100, unitCost: 4_000 },
    ],
    { status: 'RECEIVED', paymentStatus: 'NO_PAYMENT_DATA', purchaseDate: '2026-11-28T15:05:00.000Z', receivedDate: '2026-11-28T15:05:00.000Z', ...fields },
  );

const openPurchase = async (id: string, header: string) => {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/purchases/${id}` });
  await screen.findByRole('header', { name: header });
};

const openSupplier = async () => {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/settings/suppliers/${encodeURIComponent(SABANA)}` });
  await screen.findByRole('header', { name: 'Distribuidora La Sabana' });
};

const fillBalance = async () => {
  await type('Monto', '450.000');
  await type('Fecha', '30/11/2026');
  await type('Nota (opcional)', 'Factura de noviembre, antes de POS');
};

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
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Transferencia', 'TRANSFER')];
  api.suppliers = [supplier('Distribuidora La Sabana')];
  api.purchases = [];
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('anotar un saldo inicial', () => {
  it('desde el proveedor manda el monto, la fecha y la nota, y abre el detalle del saldo', async () => {
    await openSupplier();
    await press('Anotar saldo inicial');

    expect(await screen.findByRole('header', { name: 'Anotar saldo inicial' })).toBeTruthy();
    expect(screen.getByText('Lo que debías en esa fecha. No mueve el stock ni el costo.')).toBeTruthy();
    await fillBalance();
    await press('Guardar');

    expect(await screen.findByRole('header', { name: 'Saldo inicial · 30 nov' })).toBeTruthy();
    expect(api.payableRequests).toEqual([
      {
        method: 'POST',
        path: 'opening-balances',
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: { supplierId: SABANA, amount: 450_000, date: '2026-11-30', notes: 'Factura de noviembre, antes de POS' },
      },
    ]);
    expect(await screen.findByText(/Saldo inicial anotado: suma \$\s?450\.000 a lo que debes\./)).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?450\.000$/)).toBeTruthy();
  });

  it('con plan manda la cuota, la frecuencia y la primera fecha, y muestra las cuotas antes de guardar', async () => {
    await openSupplier();
    await press('Anotar saldo inicial');
    await type('Monto', '450.000');
    await type('Fecha', '30/11/2026');
    await fireEvent(await screen.findByRole('switch', { name: 'Definir un plan de pagos' }), 'valueChange', true);
    await type('Cuota', '150.000');
    await type('Primera fecha', '07/12/2026');

    expect(await screen.findByText('3 cuotas · cubren $ 450.000')).toBeTruthy();
    await press('Guardar');

    expect(await screen.findByRole('header', { name: 'Saldo inicial · 30 nov' })).toBeTruthy();
    expect(api.payableRequests[0]?.body).toEqual({
      supplierId: SABANA,
      amount: 450_000,
      date: '2026-11-30',
      plan: { frequency: 'WEEKLY', installmentAmount: 150_000, firstDate: '2026-12-07' },
    });
    expect(await screen.findByLabelText(/^Cuota 1: 7 dic 2026, \$\s?150\.000, Vencida$/)).toBeTruthy();
  });

  it('un monto en 0 y una fecha futura no se mandan y dicen por qué', async () => {
    await openSupplier();
    await press('Anotar saldo inicial');
    await type('Monto', '0');
    await type('Fecha', '30/12/2026');
    await press('Guardar');

    expect(await screen.findByText('Escribe un monto mayor que 0.')).toBeTruthy();
    expect(screen.getByText('La fecha no puede ser futura.')).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
  });

  it('un envío sin respuesta no crea el saldo dos veces: Reintentar manda la misma clave', async () => {
    await openSupplier();
    await press('Anotar saldo inicial');
    await fillBalance();
    api.dropNextPayableAnswer = true;
    await press('Guardar');

    expect(await screen.findByText(/No hubo respuesta del servidor\. Lo que escribiste sigue aquí\./)).toBeTruthy();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.editable).toBe(false);
    expect(api.purchases).toHaveLength(1);

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByRole('header', { name: 'Saldo inicial · 30 nov' })).toBeTruthy();
    expect(api.payableRequests).toHaveLength(2);
    expect(api.payableRequests[1]?.key).toBe(api.payableRequests[0]?.key);
    expect(api.purchases.filter((item) => item.kind === 'OPENING_BALANCE')).toHaveLength(1);
  });

  it('si el servidor lo rechaza dice por qué y conserva lo escrito', async () => {
    await openSupplier();
    await press('Anotar saldo inicial');
    await type('Monto', '450.000');
    await type('Fecha', '24/12/2026');
    api.suppliers = [];
    await press('Guardar');

    expect(await screen.findByText('El proveedor especificado no existe')).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('450.000');
  });

  it('el proveedor lista sus saldos iniciales con lo que falta y su estado', async () => {
    api.purchases = [openingBalance({ payments: [payment('sp-1', 100_000, '2026-12-01')] })];
    await openSupplier();

    expect(await screen.findByRole('button', { name: /^Saldo inicial · 30 nov, Saldo por pagar \$\s?350\.000, Con saldo/ })).toBeTruthy();
    expect(screen.getByText(/Monto \$\s?450\.000 · pagado \$\s?100\.000/)).toBeTruthy();
  });

  it('el proveedor sin saldos explica para qué sirve', async () => {
    await openSupplier();

    expect(await screen.findByText(/¿Le debías algo antes de usar POS\?/)).toBeTruthy();
  });
});

describe('detalle de un saldo inicial', () => {
  it('se ve como una compra sin productos: pagos, rebajas, plan y el saldo', async () => {
    api.purchases = [
      openingBalance({
        payments: [payment('sp-1', 100_000, '2026-12-01')],
        discounts: [{ id: 'sd-1', discountDate: '2026-12-02', amount: 50_000, reason: 'Producto dañado', createdBy: { id: 'u1', name: 'Eliab' }, createdAt: '2026-12-02T15:00:00.000Z' }],
        plan: { frequency: 'WEEKLY', installmentAmount: 150_000, firstDate: '2026-12-07' },
      }),
    ];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');

    expect(screen.queryByText(/SALDO-/)).toBeNull();
    expect(screen.getByLabelText('Estado: Vencida')).toBeTruthy();
    expect(screen.getByText('Factura de noviembre, antes de POS')).toBeTruthy();
    expect(screen.getByLabelText(/^Monto: \$\s?450\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Pagado: \$\s?100\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Rebajas: \$\s?50\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?300\.000$/)).toBeTruthy();
    expect(screen.getByText('Efectivo')).toBeTruthy();
    expect(screen.getByText('Producto dañado')).toBeTruthy();
    expect(screen.getByLabelText(/^Cuota 1: 7 dic 2026, \$\s?150\.000, Vencida$/)).toBeTruthy();
    expect(screen.getByText(/No mueve el stock\. Se borra solo si no tiene pagos ni rebajas; al editarlo, no puede bajar de lo ya pagado y rebajado\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar saldo inicial' })).toBeNull();
    expect(screen.queryByText(/Aceite|× /)).toBeNull();
  });

  it('sin pagos pide anotar los pagos con su fecha real y deja definir el plan', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');

    expect(screen.getByText('Si ya le pagaste algo, anótalo con su fecha real.')).toBeTruthy();
    expect(screen.getByText('Sin plan: nunca sale vencido.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ Definir plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rebaja' })).toBeTruthy();
  });

  it('anota un pago que ya hizo con fecha pasada y el saldo baja', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Registrar pago');
    await type('Monto', '100.000');
    await type('Fecha', '01/12/2026');
    await pick('Medio de pago', 'Efectivo');
    await press('Guardar pago');

    expect(await screen.findByText(/Pago registrado\. Saldo: \$\s?350\.000\./)).toBeTruthy();
    expect(api.payableRequests[0]).toEqual({
      method: 'POST',
      path: 'payments',
      key: expect.stringMatching(/^[0-9a-f-]{36}$/),
      body: { amount: 100_000, paymentDate: '2026-12-01', paymentMethodId: 'pm-Efectivo' },
    });
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?350\.000$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar saldo inicial' })).toBeNull();
  });

  it('borrar un pago nombra el saldo inicial y no su número SALDO-…', async () => {
    api.purchases = [openingBalance({ payments: [payment('sp-1', 100_000, '2026-12-01')] })];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press(/^Borrar pago del 1 dic/);

    expect(await screen.findByText(/Lo que falta del saldo inicial del 30 nov vuelve a \$\s?450\.000\./)).toBeTruthy();
    expect(screen.queryByText(/SALDO-/)).toBeNull();
  });

  it('quitar el plan lo dice con el nombre del saldo inicial', async () => {
    api.purchases = [openingBalance({ plan: { frequency: 'WEEKLY', installmentAmount: 150_000, firstDate: '2026-12-07' } })];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Cambiar plan');
    await press('Quitar plan');

    expect(await screen.findByText('Plan de pagos quitado. El saldo inicial sigue sumando a lo que debes, sin vencer.')).toBeTruthy();
  });
});

describe('textos del saldo inicial', () => {
  it('un pago sin respuesta habla del saldo inicial, no de la compra', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Registrar pago');
    await type('Monto', '100.000');
    await pick('Medio de pago', 'Efectivo');
    api.dropNextPayableAnswer = true;
    await press('Guardar pago');

    expect(await screen.findByText(/revisa los pagos del saldo inicial antes de registrarlo otra vez/)).toBeTruthy();
    expect(screen.queryByText(/de la compra/)).toBeNull();
  });

  it('sin rebajas, el saldo inicial y la compra marcada no muestran la tarjeta Rebajas (Design 778-03 y 778-06); una compra con saldo sí (#775)', async () => {
    api.purchases = [
      openingBalance(),
      untracked({ id: 'pu-C-0300', purchaseNumber: 'C-0300', stillOwed: true, paymentStatus: 'OWING' }),
      untracked({ id: 'pu-C-0301', purchaseNumber: 'C-0301', paymentStatus: 'OWING' }),
    ];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    expect(screen.queryByText('Rebajas')).toBeNull();
  });

  it('una compra con saldo sin rebajas sigue mostrando la tarjeta Rebajas vacía', async () => {
    api.purchases = [untracked({ id: 'pu-C-0301', purchaseNumber: 'C-0301', paymentStatus: 'OWING' })];
    await openPurchase('pu-C-0301', 'Compra C-0301');
    expect(screen.getByText(/Ninguna todavía\. Si el proveedor te descuenta algo/)).toBeTruthy();
  });

  it('una compra marcada con Todavía la debo no muestra la tarjeta Rebajas vacía', async () => {
    api.purchases = [untracked({ id: 'pu-C-0300', purchaseNumber: 'C-0300', stillOwed: true, paymentStatus: 'OWING' })];
    await openPurchase('pu-C-0300', 'Compra C-0300');
    expect(screen.queryByText('Rebajas')).toBeNull();
  });
});

describe('editar y borrar un saldo inicial', () => {
  it('editar manda solo lo que cambió y el saldo se actualiza', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Editar');
    expect(screen.getByLabelText('Monto').props.value).toBe('450.000');
    expect(screen.getByLabelText('Fecha').props.value).toBe('30/11/2026');
    await type('Monto', '400.000');
    await press('Guardar');

    expect(await screen.findByText(/Saldo inicial actualizado\. Saldo: \$\s?400\.000\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([{ method: 'PATCH', path: 'opening-balances/pu-saldo-1', key: null, body: { amount: 400_000 } }]);
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?400\.000$/)).toBeTruthy();
  });

  it('sin cambios no manda nada', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Editar');
    await press('Guardar');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Editar saldo inicial' })).toBeNull());
    expect(api.payableRequests).toEqual([]);
  });

  it('el monto no baja de lo ya pagado: lo dice antes de mandar', async () => {
    api.purchases = [openingBalance({ payments: [payment('sp-1', 100_000, '2026-12-01')] })];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Editar');

    expect(screen.getByText(/Ya pagado: \$\s?100\.000\. No puede bajar de ahí\./)).toBeTruthy();
    await type('Monto', '90.000');
    await press('Guardar');

    expect(await screen.findByText(/No puede bajar de lo ya pagado: \$\s?100\.000\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
  });

  it('muestra el mensaje de la API si lo rechaza', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Editar');
    api.purchases = [openingBalance({ discounts: [{ id: 'sd-1', discountDate: '2026-12-02', amount: 100_000, reason: 'Dañado', createdBy: { id: 'u1', name: 'Eliab' }, createdAt: '2026-12-02T15:00:00.000Z' }] })];
    await type('Monto', '50.000');
    await press('Guardar');

    expect(await screen.findByText(/El saldo inicial no puede quedar por debajo de lo ya pagado y rebajado: \$ 100\.000/)).toBeTruthy();
  });

  it('borrar pide confirmación, borra y vuelve al proveedor', async () => {
    api.purchases = [openingBalance()];
    await openSupplier();
    await press(/^Saldo inicial · 30 nov/);
    await screen.findByRole('header', { name: 'Saldo inicial · 30 nov' });
    await press('Borrar saldo inicial');

    expect(await screen.findByText('¿Borrar este saldo inicial?')).toBeTruthy();
    expect(screen.getByText(/Deja de sumar \$\s?450\.000 a lo que le debes a Distribuidora La Sabana\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
    await press('Sí, borrar');

    expect(await screen.findByText('Saldo inicial borrado. Ya no suma a lo que debes.')).toBeTruthy();
    expect(api.payableRequests).toEqual([{ method: 'DELETE', path: 'opening-balances/pu-saldo-1', key: null, body: null }]);
    expect(api.purchases).toEqual([]);
    expect(await screen.findByRole('header', { name: 'Distribuidora La Sabana' })).toBeTruthy();
  });

  it('si ya tiene rebajas muestra el mensaje de la API y no lo borra', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Borrar saldo inicial');
    api.purchases = [openingBalance({ discounts: [{ id: 'sd-1', discountDate: '2026-12-02', amount: 20_000, reason: 'Dañado', createdBy: { id: 'u1', name: 'Eliab' }, createdAt: '2026-12-02T15:00:00.000Z' }] })];
    await press('Sí, borrar');

    expect(await screen.findByText('El saldo inicial tiene rebajas registradas. Para borrarlo, primero borra sus rebajas')).toBeTruthy();
    expect(api.purchases).toHaveLength(1);
  });

  it('si ya tiene pagos muestra el mensaje de la API', async () => {
    api.purchases = [openingBalance()];
    await openPurchase('pu-saldo-1', 'Saldo inicial · 30 nov');
    await press('Borrar saldo inicial');
    api.purchases = [openingBalance({ payments: [payment('sp-1', 100_000, '2026-12-01')] })];
    await press('Sí, borrar');

    expect(await screen.findByText('El saldo inicial tiene pagos registrados. Para borrarlo, primero borra sus pagos')).toBeTruthy();
  });
});

describe('Todavía la debo', () => {
  it('una compra sin datos de pago explica que no suma y ofrece marcarla; no hay pagos ni plan', async () => {
    api.purchases = [untracked()];
    await openPurchase('pu-C-0198', 'Compra C-0198');

    expect(screen.getByLabelText('Estado: Sin datos de pago')).toBeTruthy();
    expect(screen.getByText('¿Ya la pagaste?')).toBeTruthy();
    expect(screen.getByText('Esta compra se recibió antes de usar Cuentas por pagar. No suma a lo que debes.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registrar pago' })).toBeNull();
    expect(screen.queryByText('Plan de pagos')).toBeNull();
    expect(screen.getByText('Aceite vegetal 1 L')).toBeTruthy();
  });

  it('pide confirmación con lo que va a sumar y a quién, y no manda nada hasta confirmar', async () => {
    api.purchases = [untracked()];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Todavía la debo');

    expect(await screen.findByText('¿Todavía debes la C-0198?')).toBeTruthy();
    expect(screen.getByText(/Pasa a sumar \$\s?865\.000 a lo que le debes a Distribuidora La Sabana\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
    await press('Cancelar');
    await waitFor(() => expect(screen.queryByText('¿Todavía debes la C-0198?')).toBeNull());
    expect(api.payableRequests).toEqual([]);
  });

  it('confirmar la marca: suma el total, ya admite pagos y se puede deshacer', async () => {
    api.purchases = [untracked()];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Todavía la debo');
    await press('Sí, todavía la debo');

    expect(await screen.findByText(/Marcada: suma \$\s?865\.000 a lo que debes\./)).toBeTruthy();
    expect(api.payableRequests).toEqual([{ method: 'POST', path: 'still-owed', key: null, body: null }]);
    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?865\.000$/)).toBeTruthy();
    expect(screen.getByText('Anota los pagos que ya hiciste, con su fecha real.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar pago' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ya no la debo' })).toBeTruthy();
    expect(screen.getByText('Se puede deshacer mientras no tenga pagos ni rebajas.')).toBeTruthy();
    expect(screen.queryByText('¿Ya la pagaste?')).toBeNull();
  });

  it('Ya no la debo la devuelve a Sin datos de pago', async () => {
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING' })];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Ya no la debo');

    expect(await screen.findByText('Listo: la compra volvió a Sin datos de pago y ya no suma a lo que debes.')).toBeTruthy();
    expect(api.payableRequests).toEqual([{ method: 'DELETE', path: 'still-owed', key: null, body: null }]);
    expect(await screen.findByLabelText('Estado: Sin datos de pago')).toBeTruthy();
    expect(screen.getByText('¿Ya la pagaste?')).toBeTruthy();
  });

  it('con pagos o rebajas no ofrece Ya no la debo', async () => {
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING', payments: [payment('sp-1', 100_000, '2026-12-01')] })];
    await openPurchase('pu-C-0198', 'Compra C-0198');

    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?765\.000$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ya no la debo' })).toBeNull();
  });

  it('si al deshacer ya hay rebajas muestra el mensaje de la API', async () => {
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING' })];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING', discounts: [{ id: 'sd-1', discountDate: '2026-12-02', amount: 20_000, reason: 'Dañado', createdBy: { id: 'u1', name: 'Eliab' }, createdAt: '2026-12-02T15:00:00.000Z' }] })];
    await press('Ya no la debo');

    expect(await screen.findByText('La compra tiene rebajas registradas. Para deshacer la marca, primero borra sus rebajas')).toBeTruthy();
  });

  it('si la API rechaza la marca cierra la confirmación y muestra su mensaje en el detalle', async () => {
    api.purchases = [untracked()];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Todavía la debo');
    api.purchases = [untracked({ paymentStatus: 'OWING' })];
    await press('Sí, todavía la debo');

    expect(await screen.findByText('Esta compra ya lleva sus pagos en POS')).toBeTruthy();
    expect(screen.queryByText('¿Todavía debes la C-0198?')).toBeNull();
  });
});

describe('Todavía la debo con la API lenta', () => {
  beforeEach(() => {
    api.delayMs = 30;
  });

  it('el aviso de la marca sale aunque la tarjeta ya se haya cambiado', async () => {
    api.purchases = [untracked()];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Todavía la debo');
    await press('Sí, todavía la debo');

    expect(await screen.findByText(/Marcada: suma \$\s?865\.000 a lo que debes\./)).toBeTruthy();
  });

  it('el aviso de deshacer sale aunque el enlace ya se haya cambiado', async () => {
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING' })];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Ya no la debo');

    expect(await screen.findByText('Listo: la compra volvió a Sin datos de pago y ya no suma a lo que debes.')).toBeTruthy();
  });

  it('el bloqueo de deshacer sale aunque el detalle se relea', async () => {
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING' })];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    api.purchases = [untracked({ stillOwed: true, paymentStatus: 'OWING', payments: [payment('sp-1', 100_000, '2026-12-01')] })];
    await press('Ya no la debo');

    expect(await screen.findByText('La compra tiene pagos registrados. Para deshacer la marca, primero borra sus pagos')).toBeTruthy();
  });

  it('el bloqueo de marcar sale aunque el detalle se relea', async () => {
    api.purchases = [untracked()];
    await openPurchase('pu-C-0198', 'Compra C-0198');
    await press('Todavía la debo');
    api.purchases = [untracked({ paymentStatus: 'OWING' })];
    await press('Sí, todavía la debo');

    expect(await screen.findByText('Esta compra ya lleva sus pagos en POS')).toBeTruthy();
  });
});

describe('solo el propietario', () => {
  it('el administrador no entra al detalle de un saldo inicial', async () => {
    api.role = 'ADMIN';
    api.purchases = [openingBalance()];
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/purchases/pu-saldo-1' });

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Saldo inicial · 30 nov' })).toBeNull());
    expect(api.requests.filter((request) => request.includes('purchases'))).toEqual([]);
  });
});
