import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Sale } from '@pos/dto-types';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

type Payment = Sale['payments'][number];

const CLOSED =
  'Este abono es de un turno cerrado y no se puede modificar. Registra la corrección en tu turno abierto.';
const OTHER_SHIFT = 'Solo puedes modificar los abonos de tu propio turno abierto.';
const CLOSING = 'Este turno está en cierre: sus abonos ya no se pueden modificar.';

const payment = (id: string, method: Payment['paymentMethod']['type'], fields: Partial<Payment> = {}): Payment => ({
  id,
  amount: 40000,
  reference: null,
  notes: null,
  paymentDate: '2026-12-20T15:00:00.000Z',
  shiftId: 't1',
  shiftStatus: 'OPEN',
  lockReason: null,
  paymentMethod: {
    id: `pm-${method}`,
    name: method === 'CASH' ? 'Efectivo' : method === 'CREDIT' ? 'Crédito' : 'Transferencia',
    type: method,
  },
  recovered: false,
  ...fields,
});

const transfer = (fields: Partial<Payment> = {}) => payment('ab-2', 'TRANSFER', { reference: '8841', ...fields });

const creditSale = (payments: Payment[], fields: Partial<Sale> = {}) => {
  const paid = payments.reduce((sum, item) => sum + item.amount, 0);
  return sale('A-000007', {
    status: 'CREDIT',
    dueDate: '2027-01-18',
    total: 186000,
    paid,
    balance: 186000 - paid,
    payments,
    ...fields,
  });
};

async function openSale() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Venta A-000007/ }));
  await screen.findByRole('header', { name: 'Venta A-000007' });
}

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const balanceRow = (amount: number) => screen.findByLabelText(`Saldo por cobrar: ${money.format(amount)}`);
const editTransfer = async () => {
  await openSale();
  await press('Editar abono de Transferencia');
  await screen.findByLabelText('Monto');
};

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  api.currentShift = openShift('Caja 1');
  api.sales = [
    creditSale([
      payment('ab-1', 'CASH', { amount: 50000, shiftStatus: 'CLOSED', lockReason: CLOSED }),
      transfer(),
    ]),
  ];
  await signOut();
  queryClient.clear();
});

describe('los pagos en el detalle de la venta', () => {
  it('cuenta los pagos, dice cuál es de un turno cerrado y solo deja tocar el otro', async () => {
    await openSale();

    expect(await screen.findByRole('header', { name: 'Pagos y abonos' })).toBeTruthy();
    expect(screen.getByText('2 pagos')).toBeTruthy();
    expect(screen.getByText(/turno cerrado$/)).toBeTruthy();
    expect(screen.getByText(/Ref\. 8841/)).toBeTruthy();
    expect(screen.getByText(CLOSED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar abono de Efectivo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar abono de Efectivo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar abono de Transferencia' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar abono de Transferencia' })).toBeTruthy();
  });

  it.each([
    ['en cierre', 'OWNER' as const, CLOSING],
    ['de otro turno, para el administrador', 'ADMIN' as const, OTHER_SHIFT],
  ])('un abono %s se ve con el motivo y sin botones', async (_label, role, reason) => {
    api.role = role;
    api.sales = [creditSale([transfer({ lockReason: reason })])];

    await openSale();

    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /abono de Transferencia/ })).toBeNull();
  });

  it('el administrador toca los abonos de su propio turno', async () => {
    api.role = 'ADMIN';

    await openSale();

    expect(await screen.findByRole('button', { name: 'Editar abono de Transferencia' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar abono de Transferencia' })).toBeTruthy();
  });

  it('en una venta anulada no se cambia ningún abono', async () => {
    api.sales = [creditSale([transfer()], { status: 'CANCELLED', balance: 0 })];

    await openSale();

    expect(await screen.findByText(/Sus abonos ya no se pueden modificar/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /abono de Transferencia/ })).toBeNull();
  });

  it('un pago antiguo con el medio Crédito se puede eliminar pero no editar', async () => {
    api.sales = [creditSale([payment('ab-1', 'CREDIT')])];

    await openSale();

    expect(await screen.findByRole('button', { name: 'Eliminar abono de Crédito' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar abono de Crédito' })).toBeNull();
  });
});

describe('editar un abono', () => {
  it('parte de lo guardado, no deja cambiar el medio y muestra el saldo disponible', async () => {
    await editTransfer();

    expect(screen.getByLabelText('Monto').props.value).toBe('40.000');
    expect(screen.getByLabelText('Referencia (opcional)').props.value).toBe('8841');
    expect(screen.getByLabelText('Notas (opcional)').props.value).toBe('');
    expect(screen.getByLabelText('Medio de pago: Transferencia')).toBeTruthy();
    expect(screen.getByText(/El medio de pago no se cambia/)).toBeTruthy();
    expect(screen.getByLabelText(`Saldo disponible para abonar: ${money.format(136000)}`)).toBeTruthy();
  });

  it('guarda lo que cambió y el detalle queda con el saldo nuevo', async () => {
    await editTransfer();
    await type('Monto', '46.000');
    await type('Referencia (opcional)', '');
    await type('Notas (opcional)', 'Corregido');

    await press('Guardar cambios');

    expect(await screen.findByText('Abono actualizado')).toBeTruthy();
    expect(await balanceRow(90000)).toBeTruthy();
    expect(api.paymentChanges).toEqual([
      {
        method: 'PATCH',
        paymentId: 'ab-2',
        key: expect.any(String),
        body: { amount: 46000, reference: null, notes: 'Corregido' },
      },
    ]);
  });

  it('sin cambios vuelve a la venta sin enviar nada', async () => {
    await editTransfer();

    await press('Guardar cambios');

    expect(await screen.findByRole('header', { name: 'Venta A-000007' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Monto')).toBeNull());
    expect(api.paymentChanges).toEqual([]);
  });

  it.each([
    ['150.000', 'El monto excede el saldo pendiente'],
    ['0', 'Ingresa un monto mayor a 0'],
    ['', 'Ingresa un monto mayor a 0'],
  ])('con el monto «%s» dice por qué y no envía nada', async (text, message) => {
    await editTransfer();

    await type('Monto', text);
    await press('Guardar cambios');

    expect(await screen.findByText(message)).toBeTruthy();
    expect(api.paymentChanges).toEqual([]);
  });

  it('muestra lo que responde la API cuando lo rechaza', async () => {
    await editTransfer();
    await type('Monto', '1.000');
    api.refuseNextWrite = { status: 409, detail: 'Este turno está en cierre' };

    await press('Guardar cambios');

    expect(await screen.findByText('Este turno está en cierre')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('si no se sabe si se guardó, bloquea los datos y reintenta con la misma clave', async () => {
    await editTransfer();
    await type('Monto', '46.000');
    api.dropNextAnswer = true;

    await press('Guardar cambios');
    await screen.findByText(/No se pudo conectar/);
    await type('Monto', '1.000');
    expect(screen.getByLabelText('Monto').props.value).toBe('46.000');
    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Abono actualizado')).toBeTruthy();
    expect(api.paymentChanges).toHaveLength(2);
    expect(api.paymentChanges[1]).toEqual(api.paymentChanges[0]);
  });
});

describe('eliminar un abono', () => {
  const ask = async () => {
    await openSale();
    await press('Eliminar abono de Transferencia');
    await screen.findByRole('header', { name: '¿Eliminar este abono?' });
  };

  it('pide confirmación y dice a cuánto vuelve el saldo', async () => {
    await ask();

    expect(screen.getByText(new RegExp(`El saldo por cobrar vuelve a \\$\\s?136\\.000`))).toBeTruthy();
    await press('No');

    expect(screen.queryByRole('header', { name: '¿Eliminar este abono?' })).toBeNull();
    expect(api.paymentChanges).toEqual([]);
  });

  it('lo borra y el detalle queda con el saldo nuevo', async () => {
    await ask();

    await press('Eliminar');

    expect(await screen.findByText('Abono eliminado')).toBeTruthy();
    expect(await balanceRow(136000)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Eliminar abono de Transferencia' })).toBeNull();
    expect(api.paymentChanges).toEqual([{ method: 'DELETE', paymentId: 'ab-2', key: expect.any(String), body: null }]);
  });

  it('muestra lo que responde la API cuando lo rechaza', async () => {
    await ask();
    api.refuseNextWrite = {
      status: 422,
      detail: 'La venta no tiene fecha de vencimiento y quedaría con saldo por cobrar. Para deshacerla, anúlala',
    };

    await press('Eliminar');

    expect(await screen.findByText(/no tiene fecha de vencimiento/)).toBeTruthy();
  });

  it('tras un error del servidor reintenta con la misma clave aunque el abono ya no se vea', async () => {
    await ask();
    api.failNextWriteAnswer = 500;

    await press('Eliminar');
    await balanceRow(136000);
    await press('Reintentar');

    expect(await screen.findByText('Abono eliminado')).toBeTruthy();
    expect(new Set(api.paymentChanges.map((change) => change.key)).size).toBe(1);
    expect(api.paymentChanges).toHaveLength(2);
  });
});
