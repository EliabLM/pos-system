import { beforeEach, describe, expect, it } from '@jest/globals';
import type { Sale } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, paymentMethod, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const luis = { id: 'c-Luis', name: 'Luis Herrera' };
const payment = (id: string, amount: number, method: string, date: string) => ({
  id,
  amount,
  reference: null,
  notes: null,
  paymentDate: date,
  shiftId: 't0',
  shiftStatus: 'CLOSED' as const,
  lockReason: 'El turno ya se cerró',
  paymentMethod: { id: `pm-${method}`, name: method, type: 'CASH' as const },
  recovered: false,
});

const credit = (fields: Partial<Sale> = {}) =>
  sale('V-0874', {
    customer: luis,
    status: 'CREDIT',
    overdue: true,
    dueDate: '2026-11-10',
    total: 200000,
    paid: 120000,
    balance: 80000,
    items: [{ id: 'i1', productId: 'p1', productName: 'Taladro percutor 650 W', quantity: 1, unitPrice: 160000, subtotal: 160000 }],
    payments: [payment('pg1', 70000, 'Efectivo', '2026-10-20T15:00:00.000Z'), payment('pg2', 50000, 'Nequi', '2026-11-10T15:00:00.000Z')],
    ...fields,
  });

const lost = (fields: Partial<Sale> = {}) =>
  credit({
    overdue: false,
    writeOff: {
      reason: 'Se fue de la ciudad y no contesta el teléfono.',
      markedAt: '2026-12-15T15:00:00.000Z',
      markedBy: { id: 'u-luisa', name: 'Luisa' },
      lost: 80000,
      recovered: 0,
      stillLost: 80000,
    },
    ...fields,
  });

async function openSale() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Venta V-0874/ }));
  await screen.findByRole('header', { name: 'Venta V-0874' });
}

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const reasonField = () => screen.findByLabelText('Motivo');
const amountField = () => screen.findByLabelText('Monto que entregó');

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  api.sales = [credit()];
  api.currentShift = openShift('Caja 1');
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Nequi', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
  await signOut();
  queryClient.clear();
});

describe('dar por perdido desde el detalle de la venta', () => {
  it('muestra lo que se pierde, lo que ya abonó y que el stock no vuelve', async () => {
    await openSale();

    await press('Dar por perdido');

    expect(await screen.findByText('Se pierde')).toBeTruthy();
    expect(screen.getByText('Todo lo que falta')).toBeTruthy();
    expect(screen.getByText('Ya abonó')).toBeTruthy();
    expect(screen.getByText('Se queda como está')).toBeTruthy();
    expect(screen.getAllByText(/^\$\s80\.000$/).length).toBeGreaterThan(1);
    expect(screen.getAllByText(/^\$\s120\.000$/).length).toBeGreaterThan(1);
    expect(screen.getByText(/El stock no vuelve\./)).toBeTruthy();
    expect(screen.getByText('Queda en la venta y en la Bitácora.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Dar por perdido \$\s80\.000$/ })).toBeTruthy();
  });

  it('sin motivo no envía nada y lo pide', async () => {
    await openSale();
    await press('Dar por perdido');

    await press(/^Dar por perdido \$/);

    expect(await screen.findByText('Escribe el motivo: te ayuda a recordar qué pasó.')).toBeTruthy();
    expect(api.writeOffRequests).toEqual([]);
  });

  it('con motivo la marca, con su clave, y la venta muestra quién, cuándo y por qué', async () => {
    await openSale();
    await press('Dar por perdido');
    await fireEvent.changeText(await reasonField(), '  Se fue de la ciudad  ');

    await press(/^Dar por perdido \$/);

    expect(await screen.findByText(/^Saldo perdido desde el 28 dic · \$\s80\.000$/)).toBeTruthy();
    expect(screen.getByText(`Lo marcó ${ME.user.name}: «Se fue de la ciudad»`)).toBeTruthy();
    expect(screen.getByLabelText('Estado: Saldo perdido')).toBeTruthy();
    expect(api.writeOffRequests).toEqual([
      { target: 'SALE', id: 'v-V-0874', method: 'POST', key: expect.any(String), body: { reason: 'Se fue de la ciudad' } },
    ]);
    expect(screen.queryByRole('button', { name: 'Dar por perdido' })).toBeNull();
    expect(screen.queryByLabelText('Monto del abono')).toBeNull();
    expect(await screen.findByText('Saldo de V-0874 dado por perdido: $\u00a080.000. El stock no cambió.')).toBeTruthy();
  });

  it('si se corta la respuesta, reintentar manda la misma clave y no lo marca dos veces', async () => {
    await openSale();
    await press('Dar por perdido');
    await fireEvent.changeText(await reasonField(), 'Se fue');
    api.dropNextWriteOffAnswer = true;

    await press(/^Dar por perdido \$/);
    expect(await screen.findByText(/No sabemos si quedó/)).toBeTruthy();
    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText(/^Saldo perdido desde el 28 dic/)).toBeTruthy();
    expect(api.writeOffRequests.map((request) => request.key)).toEqual([api.sentKeys[0], api.sentKeys[0]]);
    expect(api.sales[0]?.writeOff?.lost).toBe(80000);
  });

  it('con la duda abierta mantiene Reintentar aunque la venta releída ya salga perdida', async () => {
    await openSale();
    await press('Dar por perdido');
    await fireEvent.changeText(await reasonField(), 'Se fue');
    api.dropNextWriteOffAnswer = true;
    await press(/^Dar por perdido \$/);
    await screen.findByText(/No sabemos si quedó/);

    api.offline = false;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['sales'] });
    });

    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeTruthy();
    expect(screen.getByLabelText('Motivo').props.value).toBe('Se fue');
    expect(screen.getByLabelText('Motivo').props.editable).toBe(false);
  });

  it('descartar vuelve a leer la venta y cierra la ventana', async () => {
    await openSale();
    await press('Dar por perdido');
    await fireEvent.changeText(await reasonField(), 'Se fue');
    api.dropNextWriteOffAnswer = true;
    await press(/^Dar por perdido \$/);
    await screen.findByText(/No sabemos si quedó/);

    api.offline = false;
    await press('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Motivo')).toBeNull());
    expect(await screen.findByText(/^Saldo perdido desde el 28 dic/)).toBeTruthy();
    expect(api.writeOffRequests).toHaveLength(1);
  });

  it('salir con la duda abierta avisa', async () => {
    const warning = watchLeaveWarning();
    await openSale();
    await press('Dar por perdido');
    await fireEvent.changeText(await reasonField(), 'Se fue');
    api.dropNextWriteOffAnswer = true;
    await press(/^Dar por perdido \$/);
    await screen.findByText(/No sabemos si quedó/);

    await act(async () => router.back());

    expect(warning.times()).toBe(1);
  });

  it('muestra lo que responde la API si lo rechaza', async () => {
    await openSale();
    await press('Dar por perdido');
    await fireEvent.changeText(await reasonField(), 'Se fue');
    api.role = 'ADMIN';

    await press(/^Dar por perdido \$/);

    expect(await screen.findByText('Solo el propietario puede dar por perdido un saldo')).toBeTruthy();
    expect(screen.queryByText(/No sabemos si quedó/)).toBeNull();
  });

  it.each([
    ['pagada', sale('V-0874', { customer: luis })],
    ['anulada', sale('V-0874', { customer: luis, status: 'CANCELLED' })],
  ])('una venta %s no se puede dar por perdida', async (_label, found) => {
    api.sales = [found];

    await openSale();

    expect(screen.queryByRole('button', { name: 'Dar por perdido' })).toBeNull();
  });

  it('el administrador no ve cómo marcar ni deshacer, pero sí la marca y cómo recibir abonos', async () => {
    api.role = 'ADMIN';
    api.sales = [lost()];

    await openSale();

    expect(await screen.findByText(/^Saldo perdido desde el 15 dic · \$\s80\.000$/)).toBeTruthy();
    expect(screen.getByText('Lo marcó Luisa: «Se fue de la ciudad y no contesta el teléfono.»')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dar por perdido' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deshacer el saldo perdido' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Recibir abono' })).toBeTruthy();
  });
});

describe('deshacer el saldo perdido', () => {
  beforeEach(() => {
    api.sales = [lost()];
  });

  it('pide confirmar diciendo cuánto vuelve a deber y desde cuándo vence', async () => {
    await openSale();

    await press('Deshacer el saldo perdido');

    expect(await screen.findByText('¿Deshacer el saldo perdido?')).toBeTruthy();
    expect(screen.getByText(/Luis Herrera vuelve a deber \$\s80\.000 de V-0874,/)).toBeTruthy();
    expect(screen.getByText('vencidos desde el 10 nov')).toBeTruthy();
    expect(api.writeOffRequests).toEqual([]);
  });

  it('Deshacer queda fuera del bloque de texto de la marca, para llegar con lector de pantalla', async () => {
    await openSale();

    let node = (await screen.findByRole('button', { name: 'Deshacer el saldo perdido' })).parent;
    while (node) {
      expect(node.props.accessible).not.toBe(true);
      node = node.parent;
    }
  });

  it('si ya no estaba perdido, relee, avisa y cierra', async () => {
    await openSale();
    await press('Deshacer el saldo perdido');
    api.sales = [credit()];

    await press('Deshacer');

    expect(await screen.findByText('Ese saldo ya no estaba perdido. Actualizamos la pantalla.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('¿Deshacer el saldo perdido?')).toBeNull());
    expect(await screen.findByLabelText('Estado: Vencida')).toBeTruthy();
  });

  it('al confirmar quita la marca sin clave y la venta vuelve a estar vencida', async () => {
    await openSale();
    await press('Deshacer el saldo perdido');

    await press('Deshacer');

    expect(await screen.findByLabelText('Estado: Vencida')).toBeTruthy();
    expect(screen.queryByText(/^Saldo perdido desde/)).toBeNull();
    expect(api.writeOffRequests).toEqual([{ target: 'SALE', id: 'v-V-0874', method: 'DELETE', key: null, body: null }]);
    expect(await screen.findByRole('button', { name: 'Dar por perdido' })).toBeTruthy();
  });

  it('No la deja como está', async () => {
    await openSale();
    await press('Deshacer el saldo perdido');

    await press('No');

    await waitFor(() => expect(screen.queryByText('¿Deshacer el saldo perdido?')).toBeNull());
    expect(api.writeOffRequests).toEqual([]);
  });
});

describe('un abono en duda y el saldo perdido', () => {
  const typeAmount = async (text: string) => fireEvent.changeText(await screen.findByLabelText('Monto del abono'), text);

  async function abonoWithoutAnswer() {
    await openSale();
    await typeAmount('4000');
    await screen.findByRole('radio', { name: 'Efectivo' });
    api.dropNextAbonoAnswer = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Registrar abono' }));
    await screen.findByText(/No se pudo conectar/);
  }

  it('mientras hay duda no ofrece dar por perdido', async () => {
    await abonoWithoutAnswer();

    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dar por perdido' })).toBeNull();
  });

  it('si la venta se marca perdida mientras tanto, el formulario sigue y reintentar usa la misma clave', async () => {
    await abonoWithoutAnswer();
    api.offline = false;
    api.sales = api.sales.map((item) => ({ ...item, writeOff: lost().writeOff }));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['sales'] });
    });

    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.getByLabelText('Monto del abono').props.value).toBe('4000');
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Abono registrado')).toBeTruthy();
    expect(api.abonoRequests.map((request) => request.key)).toEqual([api.sentKeys[0], api.sentKeys[0]]);
  });
});

describe('recibir el abono de un saldo perdido', () => {
  beforeEach(() => {
    api.sales = [lost()];
  });

  it('explica que cuenta como recuperado, hasta cuánto se recibe y en qué turno entra', async () => {
    await openSale();

    await press('Recibir abono');

    expect(await screen.findByText('Abono de V-0874')).toBeTruthy();
    expect(screen.getByText(/Faltan \$\s80\.000, perdidos desde el 15 dic\. Lo que pague cuenta como/)).toBeTruthy();
    expect(screen.getByText(/^Hasta \$\s80\.000$/)).toBeTruthy();
    expect(screen.getByText(/Entra en tu turno: Caja 1/)).toBeTruthy();
  });

  it('no deja pasar de lo que sigue perdido', async () => {
    await openSale();
    await press('Recibir abono');

    await fireEvent.changeText(await amountField(), '90.000');

    expect(await screen.findByText(/^Faltan \$\s80\.000\. Escribe \$\s80\.000 o menos\.$/)).toBeTruthy();
    expect(api.abonoRequests).toEqual([]);
  });

  it('recibe una parte: queda como recuperado y el resto sigue perdido', async () => {
    await openSale();
    await press('Recibir abono');
    await fireEvent.changeText(await amountField(), '50000');

    await press(/^Recibir \$\s50\.000$/);

    expect(await screen.findByText('Abono recibido: $\u00a050.000 recuperados. Siguen perdidos $\u00a030.000.')).toBeTruthy();
    expect(api.abonoRequests).toEqual([
      { saleId: 'v-V-0874', key: expect.any(String), body: { paymentMethodId: 'pm-Efectivo', amount: 50000 } },
    ]);
    expect(await screen.findByText(/recuperado \$\s50\.000, siguen perdidos \$\s30\.000/)).toBeTruthy();
  });

  it('recibe todo: la venta queda pagada y dice cuánto se recuperó', async () => {
    await openSale();
    await press('Recibir abono');
    await fireEvent.changeText(await amountField(), '80000');

    await press(/^Recibir \$\s80\.000$/);

    expect(await screen.findByText('Abono recibido: $\u00a080.000 recuperados. La venta quedó pagada.')).toBeTruthy();
    expect(await screen.findByLabelText('Estado: Pagada')).toBeTruthy();
    expect(await screen.findByText(/Estuvo perdida del 15 dic 2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recibir abono' })).toBeNull();
  });

  it('sin turno abierto manda a abrirlo y no envía nada', async () => {
    api.currentShift = null;
    await openSale();

    await press('Recibir abono');

    expect(await screen.findByText(/No tienes un turno abierto/)).toBeTruthy();
    expect(api.abonoRequests).toEqual([]);
  });

  it('si se corta la respuesta, reintentar repite la misma petición y el aviso usa lo que seguía perdido al mandarla', async () => {
    await openSale();
    await press('Recibir abono');
    await fireEvent.changeText(await amountField(), '50000');
    api.dropNextAbonoAnswer = true;

    await press(/^Recibir \$\s50\.000$/);
    expect(await screen.findByText(/No sabemos si el abono quedó/)).toBeTruthy();
    api.offline = false;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['sales'] });
    });
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Abono recibido: $\u00a050.000 recuperados. Siguen perdidos $\u00a030.000.')).toBeTruthy();
    expect(api.abonoRequests.map((request) => request.key)).toEqual([api.sentKeys[0], api.sentKeys[0]]);
    expect(api.sales[0]?.payments).toHaveLength(3);
  });

  it('el abono recibido sale marcado como recuperado en la venta', async () => {
    api.sales = [
      lost({
        paid: 150000,
        balance: 50000,
        payments: [
          payment('pg1', 70000, 'Efectivo', '2026-10-20T15:00:00.000Z'),
          { ...payment('pg3', 30000, 'Efectivo', '2026-12-20T15:00:00.000Z'), recovered: true, lockReason: null, shiftStatus: 'OPEN' },
        ],
        writeOff: {
          reason: 'x',
          markedAt: '2026-12-15T15:00:00.000Z',
          markedBy: { id: 'u', name: 'Luisa' },
          lost: 80000,
          recovered: 30000,
          stillLost: 50000,
        },
      }),
    ];

    await openSale();

    expect(await screen.findByText(/^recuperado \$\s30\.000, siguen perdidos \$\s50\.000$/)).toBeTruthy();
    expect(screen.getByText(/· recuperado$/)).toBeTruthy();
  });
});

describe('la marca en la lista de Ventas', () => {
  it('dice cuánto sigue perdido y desde cuándo, y no lo cuenta como que se debe', async () => {
    api.sales = [lost(), sale('V-0990', { customer: luis, status: 'CREDIT', overdue: true, dueDate: '2026-12-10', total: 120000, paid: 0, balance: 120000, payments: [] })];
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));

    const row = await screen.findByRole('button', { name: /^Venta V-0874, Saldo perdido/ });

    expect(row).toBeTruthy();
    expect(screen.getByText(/^\$\s80\.000 perdidos desde el 15 dic$/)).toBeTruthy();
    expect(screen.getAllByText(/^Debe /)).toHaveLength(1);
    expect(screen.getByText('Debe $\u00a0120.000')).toBeTruthy();
  });
});
