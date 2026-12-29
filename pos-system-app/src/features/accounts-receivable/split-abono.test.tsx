import { beforeEach, describe, expect, it } from '@jest/globals';
import type { CustomerAccount, CustomerOpeningBalance } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, paymentMethod } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const pressLast = async (name: string | RegExp) => fireEvent.press((await screen.findAllByRole('button', { name })).at(-1)!);

const centro = { id: 's-Centro', name: 'Tienda Centro' };
const norte = { id: 's-Norte', name: 'Tienda Norte' };
const noUpcoming = { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' };

const marta = { id: 'c-Marta', firstName: 'Marta', lastName: 'Gómez', document: '1.047.392.115', documentType: 'CC', phone: '300 482 1937', isActive: true, createdAt: '2025-03-10T15:00:00.000Z' };

const sale = (number: string, dueDate: string, total: number, paid: number, state: CustomerAccount['debts'][number]['state'], store = centro) => ({
  kind: 'SALE' as const,
  saleId: `v-${number}`,
  saleNumber: number,
  openingBalanceId: null,
  saleDate: '2026-11-20',
  dueDate,
  total,
  paid,
  balance: total - paid,
  state,
  store,
});

const martaAccount = (fields: Partial<CustomerAccount> = {}): CustomerAccount => ({
  customer: marta,
  store: null,
  summary: { balance: 250_000, overdue: 80_000, salesCount: 3, openingBalancesCount: 0, storesCount: 2, upcoming: { amount: 120_000, count: 1, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    sale('V-0961', '2026-12-12', 180_000, 100_000, 'OVERDUE'),
    sale('V-1002', '2027-01-02', 120_000, 0, 'UPCOMING', norte),
    sale('V-1031', '2027-01-20', 50_000, 0, 'LATER'),
  ],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
  payments: [],
  ...fields,
});

const adminMarta = (): CustomerAccount =>
  martaAccount({
    store: centro,
    summary: { balance: 130_000, overdue: 80_000, salesCount: 2, openingBalancesCount: 0, storesCount: 1, upcoming: noUpcoming },
    debts: [sale('V-0961', '2026-12-12', 180_000, 100_000, 'OVERDUE'), sale('V-1031', '2027-01-20', 50_000, 0, 'LATER')],
  });

const carmen = { id: 'c-Carmen', firstName: 'Carmen', lastName: 'Ruiz', document: '22.614.507', documentType: 'CC', phone: null, isActive: true, createdAt: '2026-01-10T15:00:00.000Z' };

const carmenAccount = (): CustomerAccount => ({
  customer: carmen,
  store: null,
  summary: { balance: 150_000, overdue: 0, salesCount: 0, openingBalancesCount: 1, storesCount: 1, upcoming: noUpcoming },
  debts: [
    { kind: 'OPENING_BALANCE', saleId: null, saleNumber: null, openingBalanceId: 'ob-1', saleDate: '2026-12-01', dueDate: '2027-01-15', total: 150_000, paid: 0, balance: 150_000, state: 'LATER', store: centro },
  ],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
  payments: [],
});

const openingBalance = (fields: Partial<CustomerOpeningBalance> = {}): CustomerOpeningBalance => ({
  id: 'ob-1',
  customer: { id: carmen.id, firstName: 'Carmen', lastName: 'Ruiz', document: '22.614.507', documentType: 'CC', phone: null, isActive: true },
  store: centro,
  amount: 150_000,
  paid: 50_000,
  balance: 100_000,
  dueDate: '2027-01-15',
  state: 'LATER',
  notes: 'Fiado de la libreta',
  createdAt: '2026-12-20T15:00:00.000Z',
  createdBy: { id: 'u-luisa', name: 'Luisa' },
  payments: [
    {
      id: 'abp-1',
      paymentDate: '2026-12-28T15:00:00.000Z',
      amount: 50_000,
      paymentMethod: { id: 'pm-Nequi', name: 'Nequi', type: 'TRANSFER' },
      reference: null,
      notes: null,
      lockReason: null,
    },
  ],
  canChange: false,
  ...fields,
});

async function open(path: string) {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: path });
}

async function openAbono(path = '/accounts-receivable/c-Marta') {
  await open(path);
  await press('Recibir abono');
  await screen.findByLabelText('Monto que entregó');
}

async function previewOf(amount: string, lines: number) {
  await type('Monto que entregó', amount);
  const box = await screen.findByLabelText('Así se reparte');
  await waitFor(() => expect(within(box).getAllByLabelText(/, (no )?se abona/)).toHaveLength(lines));
  return box;
}

beforeEach(async () => {
  api = fakeApi();
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Nequi', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
  api.currentShift = openShift('Caja 1');
  api.customers = [];
  api.customerAccounts.set('c-Marta', martaAccount());
  api.customerAccounts.set('c-Carmen', carmenAccount());
  api.openingBalances.set('ob-1', openingBalance());
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Abono repartido: vista previa', () => {
  it('muestra el reparto de la API antes de guardar, con el turno donde entra', async () => {
    await openAbono();

    expect(await screen.findByText(/^Marta te debe \$\s?250\.000$/)).toBeTruthy();
    expect(screen.getByText('Entra en tu turno: Caja 1 · Tienda Centro.')).toBeTruthy();
    const box = await previewOf('150.000', 3);
    expect(api.customerAllocationReads.at(-1)).toEqual({ customerId: 'c-Marta', amount: 150_000 });
    expect(within(box).getByLabelText(/^V-0961 · vence 12 dic, se abona \$\s?80\.000, Vencida · queda en \$\s?0$/)).toBeTruthy();
    expect(within(box).getByLabelText(/^V-1002 · vence 2 ene, se abona \$\s?70\.000, Queda en \$\s?50\.000$/)).toBeTruthy();
    expect(within(box).getByLabelText(/^V-1031 · vence 20 ene, no se abona, Queda en \$\s?50\.000$/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Recibir \$\s?150\.000$/ })).toHaveLength(1);
    expect(api.customerPaymentRequests).toEqual([]);
  });

  it('el medio de pago sale en Efectivo y no ofrece Crédito', async () => {
    await openAbono();

    expect(await screen.findByRole('button', { name: /^Medio de pago: Efectivo/ })).toBeTruthy();
    expect(screen.getByText('Crédito no aplica para abonos.')).toBeTruthy();
    await press(/^Medio de pago:/);
    expect(await screen.findByRole('radio', { name: 'Nequi' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
  });

  it('el administrador no puede pasar de lo que debe en su tienda', async () => {
    api.role = 'ADMIN';
    api.customerAccounts.set('c-Marta', adminMarta());
    await openAbono();

    await type('Monto que entregó', '150.000');

    expect(await screen.findByText(/^En Tienda Centro Marta debe \$\s?130\.000\. Escribe \$\s?130\.000 o menos\.$/)).toBeTruthy();
    expect(await screen.findByText('Con lo máximo que puedes recibir. Lo de otras tiendas lo cobra cada tienda.')).toBeTruthy();
    const box = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(box).getAllByLabelText(/, (no )?se abona/)).toHaveLength(2));
    expect(within(box).getByLabelText(/^V-0961 · vence 12 dic, se abona \$\s?80\.000/)).toBeTruthy();
    expect(within(box).getByLabelText(/^V-1031 · vence 20 ene, se abona \$\s?50\.000/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Recibir abono' }).at(-1)!.props.accessibilityState?.disabled).toBe(true);
    expect(api.customerPaymentRequests).toEqual([]);
  });

  it('un monto en cero lo dice y no guarda', async () => {
    await openAbono();

    await type('Monto que entregó', '0');
    await pressLast('Recibir abono');

    expect(await screen.findByText('Escribe un monto mayor que cero.')).toBeTruthy();
    expect(api.customerPaymentRequests).toEqual([]);
  });

  it('si la vista previa falla, deja Reintentar y la pide otra vez', async () => {
    await openAbono();
    api.failReceivable = 500;
    await type('Monto que entregó', '150.000');

    expect(await screen.findByText(/No se pudo calcular el reparto\./)).toBeTruthy();
    api.failReceivable = null;
    await pressLast('Reintentar');

    expect(await screen.findByLabelText(/^V-0961 · vence 12 dic, se abona/)).toBeTruthy();
  });
});

describe('Abono repartido: guardar', () => {
  it('manda el reparto visto con la Idempotency-Key y deja la cuenta con lo que queda', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    await pressLast(/^Recibir \$\s?150\.000$/);

    expect(await screen.findByText(/^Abono recibido: 2 abonos\. Marta queda debiendo \$\s?100\.000\.$/)).toBeTruthy();
    expect(api.customerPaymentRequests).toEqual([
      {
        customerId: 'c-Marta',
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: {
          amount: 150_000,
          paymentMethodId: 'pm-Efectivo',
          allocation: [
            { saleId: 'v-V-0961', amount: 80_000 },
            { saleId: 'v-V-1002', amount: 70_000 },
          ],
        },
      },
    ]);
    await waitFor(() => expect(screen.queryByLabelText('Monto que entregó')).toBeNull());
    expect(await screen.findByLabelText(/^Saldo por cobrar: \$\s?100\.000$/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Venta V-0961,/)).toBeNull();
    expect(screen.getByLabelText(/^Venta V-1002, Tienda Norte,/)).toBeTruthy();
    expect(screen.getByLabelText(/^Abono de \$\s?80\.000 a la venta V-0961, 28 dic, Efectivo/)).toBeTruthy();
    expect(screen.getByLabelText(/^Abono de \$\s?70\.000 a la venta V-1002, 28 dic, Efectivo/)).toBeTruthy();
  });

  it('si el reparto cambió, no guarda, muestra el nuevo con el mismo monto y pide confirmar otra vez', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.customerPaymentConflict = () => {
      api.customerAccounts.set(
        'c-Marta',
        martaAccount({
          summary: { balance: 220_000, overdue: 50_000, salesCount: 3, openingBalancesCount: 0, storesCount: 2, upcoming: { amount: 120_000, count: 1, from: '2026-12-28', to: '2027-01-04' } },
          debts: [
            sale('V-0961', '2026-12-12', 180_000, 130_000, 'OVERDUE'),
            sale('V-1002', '2027-01-02', 120_000, 0, 'UPCOMING', norte),
            sale('V-1031', '2027-01-20', 50_000, 0, 'LATER'),
          ],
        }),
      );
    };
    await pressLast(/^Recibir \$\s?150\.000$/);

    expect(await screen.findByText(/El reparto cambió\./)).toBeTruthy();
    expect(screen.getByText(/Alguien registró un abono mientras tanto\. No se guardó nada: revisa y confirma\./)).toBeTruthy();
    expect(await screen.findByText(/^Marta te debe \$\s?220\.000$/)).toBeTruthy();
    expect(screen.getByLabelText('Monto que entregó').props.value).toBe('150.000');
    const box = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(box).getByLabelText(/^V-0961 · vence 12 dic, se abona \$\s?50\.000/)).toBeTruthy());
    expect(within(box).getByLabelText(/^V-1002 · vence 2 ene, se abona \$\s?100\.000, Queda en \$\s?20\.000$/)).toBeTruthy();
    expect(api.customerPaymentRequests).toHaveLength(1);
    expect(api.customerAccounts.get('c-Marta')?.payments).toHaveLength(0);

    await pressLast(/^Confirmar \$\s?150\.000$/);

    expect(await screen.findByText(/^Abono recibido: 2 abonos\. Marta queda debiendo \$\s?70\.000\.$/)).toBeTruthy();
    expect(api.customerPaymentRequests).toHaveLength(2);
    expect(api.customerPaymentRequests[1]?.body.allocation).toEqual([
      { saleId: 'v-V-0961', amount: 50_000 },
      { saleId: 'v-V-1002', amount: 100_000 },
    ]);
    expect(api.customerPaymentRequests[1]?.key).not.toBe(api.customerPaymentRequests[0]?.key);
  });

  it('si no se sabe si se guardó, conserva el intento y Reintentar usa la misma clave y el mismo cuerpo sin cobrar dos veces', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.dropNextCustomerPaymentAnswer = true;
    await pressLast(/^Recibir \$\s?150\.000$/);

    expect(await screen.findByText(/No sabemos si el abono quedó\./)).toBeTruthy();
    expect(screen.getByLabelText('Monto que entregó').props.value).toBe('150.000');
    expect(screen.getByLabelText('Monto que entregó').props.editable).toBe(false);
    api.offline = false;
    await pressLast('Reintentar');

    expect(await screen.findByText(/^Abono recibido: 2 abonos\. Marta queda debiendo \$\s?100\.000\.$/)).toBeTruthy();
    expect(api.customerPaymentRequests).toHaveLength(2);
    expect(api.customerPaymentRequests[1]?.key).toBe(api.customerPaymentRequests[0]?.key);
    expect(api.customerPaymentRequests[1]?.body).toEqual(api.customerPaymentRequests[0]?.body);
    expect(api.customerAccounts.get('c-Marta')?.payments).toHaveLength(2);
  });

  it('un rechazo que no es del reparto se muestra y deja corregir', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.paymentMethods = [paymentMethod('Nequi', 'TRANSFER')];
    await pressLast(/^Recibir \$\s?150\.000$/);

    expect(await screen.findByText('El medio de pago no existe o está inactivo')).toBeTruthy();
    expect(screen.getByLabelText('Monto que entregó').props.editable).toBe(true);
  });
});

describe('Abono repartido: sin turno', () => {
  it('sin turno abierto lo dice y Abrir turno lleva a Turno', async () => {
    api.currentShift = null;
    await open('/accounts-receivable/c-Marta');
    await press('Recibir abono');

    expect(await screen.findByText(/No tienes un turno abierto\./)).toBeTruthy();
    expect(screen.getByText(/Los abonos entran en tu turno, como un cobro\./)).toBeTruthy();
    expect(screen.queryByLabelText('Monto que entregó')).toBeNull();
    await press('Abrir turno');
    await waitFor(() => expect(screen.queryByText(/Los abonos entran en tu turno, como un cobro\./)).toBeNull());
    expect(await screen.findByText('No tienes un turno abierto')).toBeTruthy();
  });

  it('Ahora no cierra la hoja', async () => {
    api.currentShift = null;
    await open('/accounts-receivable/c-Marta');
    await press('Recibir abono');
    await press('Ahora no');

    await waitFor(() => expect(screen.queryByText(/No tienes un turno abierto\./)).toBeNull());
  });

  it('con el turno en cierre tampoco deja abonar', async () => {
    api.currentShift = openShift('Caja 1', { status: 'CLOSING' });
    await open('/accounts-receivable/c-Marta');
    await press('Recibir abono');

    expect(await screen.findByText(/Si tu turno está en cierre, termínalo y abre otro\./)).toBeTruthy();
    expect(screen.queryByLabelText('Monto que entregó')).toBeNull();
  });

  it('si el turno se cerró mientras escribía, la API lo dice y la hoja lo explica sin guardar', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.currentShift = null;
    api.staleShiftReads = false;
    await pressLast(/^Recibir \$\s?150\.000$/);

    expect(await screen.findByText(/No tienes un turno abierto\./)).toBeTruthy();
    expect(api.customerAccounts.get('c-Marta')?.payments).toHaveLength(0);
  });
});

describe('En duda: el intento se conserva aunque el turno cambie', () => {
  const closeShiftBehindTheSheet = async () => {
    api.offline = false;
    api.currentShift = null;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['shift'] });
    });
    await waitFor(() => expect(screen.queryByText(/Entra en tu turno/)).toBeNull());
  };

  it('el reparto: si el turno releído ya no está abierto, sigue Reintentar con la misma clave y no cobra dos veces', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.dropNextAnswer = true;
    await pressLast(/^Recibir \$\s?150\.000$/);
    expect(await screen.findByText(/No sabemos si el abono quedó\./)).toBeTruthy();
    await closeShiftBehindTheSheet();

    expect(screen.queryByText(/No tienes un turno abierto\./)).toBeNull();
    await pressLast('Reintentar');
    expect(await screen.findByText(/^Abono recibido: 2 abonos\. Marta queda debiendo \$\s?100\.000\.$/)).toBeTruthy();
    expect(api.customerPaymentRequests).toHaveLength(2);
    expect(api.customerPaymentRequests[1]?.key).toBe(api.customerPaymentRequests[0]?.key);
    expect(api.customerAccounts.get('c-Marta')?.payments).toHaveLength(2);
  });

  it('el reparto: mientras hay duda muestra el reparto enviado y no uno recalculado con el saldo ya descontado', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.dropNextAnswer = true;
    await pressLast(/^Recibir \$\s?150\.000$/);
    expect(await screen.findByText(/No sabemos si el abono quedó\./)).toBeTruthy();

    api.offline = false;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['accounts-receivable'] });
    });

    const box = screen.getByLabelText('Así se reparte');
    expect(within(box).getByLabelText(/^V-0961 · vence 12 dic, se abona \$\s?80\.000/)).toBeTruthy();
    expect(within(box).getByLabelText(/^V-1002 · vence 2 ene, se abona \$\s?70\.000/)).toBeTruthy();
    expect(screen.queryByText(/Escribe \$\s?\d[\d.]* o menos/)).toBeNull();
  });

  it('Descartar relee el turno, las ventas, la ficha y las cuentas antes de soltar el intento', async () => {
    await openAbono();
    await previewOf('150.000', 3);
    api.dropNextAnswer = true;
    await pressLast(/^Recibir \$\s?150\.000$/);
    expect(await screen.findByText(/No sabemos si el abono quedó\./)).toBeTruthy();
    api.offline = false;
    const before = api.requests.length;

    await pressLast('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Monto que entregó')).toBeNull());
    const reads = api.requests.slice(before);
    expect(reads).toContain('GET /api/v1/shifts/current');
    expect(reads).toContain('GET /api/v1/accounts-receivable/customers/c-Marta');
  });

  const openingDoubt = async (action: () => Promise<void>) => {
    await open('/accounts-receivable/opening/ob-1');
    await action();
    expect(await screen.findByText(/No sabemos si/)).toBeTruthy();
    await closeShiftBehindTheSheet();
    expect(screen.queryByText(/No tienes un turno abierto\./)).toBeNull();
  };

  it('abono a un saldo inicial: Reintentar sigue con la misma clave aunque el turno se haya cerrado', async () => {
    await openingDoubt(async () => {
      await press('Recibir abono');
      await type('Monto que entregó', '100.000');
      api.dropNextAnswer = true;
      await pressLast(/^Recibir \$\s?100\.000$/);
    });
    await pressLast('Reintentar');

    expect(await screen.findByText('Abono recibido. El saldo inicial quedó pagado.')).toBeTruthy();
    expect(api.openingPaymentRequests).toHaveLength(2);
    expect(api.openingPaymentRequests[1]?.key).toBe(api.openingPaymentRequests[0]?.key);
    expect(api.openingBalances.get('ob-1')?.payments).toHaveLength(2);
  });

  it('editar un abono de saldo inicial: Reintentar manda la misma clave y el mismo cuerpo', async () => {
    await openingDoubt(async () => {
      await press('Editar abono de Nequi');
      await type('Monto', '40.000');
      api.dropNextAnswer = true;
      await press('Guardar cambios');
    });
    await pressLast('Reintentar');

    expect(await screen.findByText('Abono actualizado')).toBeTruthy();
    expect(api.openingPaymentRequests).toHaveLength(2);
    expect(api.openingPaymentRequests[1]?.key).toBe(api.openingPaymentRequests[0]?.key);
    expect(api.openingPaymentRequests[1]?.body).toEqual({ amount: 40_000 });
    expect(api.openingBalances.get('ob-1')?.paid).toBe(40_000);
  });

  it('borrar un abono de saldo inicial: Reintentar manda la misma clave', async () => {
    await openingDoubt(async () => {
      await press('Eliminar abono de Nequi');
      api.dropNextAnswer = true;
      await press('Eliminar');
    });
    await pressLast('Reintentar');

    expect(await screen.findByText('Abono eliminado')).toBeTruthy();
    expect(api.openingPaymentRequests).toHaveLength(2);
    expect(api.openingPaymentRequests[1]?.key).toBe(api.openingPaymentRequests[0]?.key);
    expect(api.openingBalances.get('ob-1')?.payments).toHaveLength(0);
  });
});

describe('Cuenta del cliente: quién puede abonar', () => {
  it('Sin cliente no ofrece abono repartido: cada venta se abona sola', async () => {
    api.customerAccounts.set('without-customer', {
      customer: null,
      store: null,
      summary: { balance: 180_000, overdue: 180_000, salesCount: 1, openingBalancesCount: 0, storesCount: 1, upcoming: noUpcoming },
      debts: [sale('V-0944', '2026-12-18', 180_000, 0, 'OVERDUE')],
      writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
      payments: [],
    });
    await open('/accounts-receivable/sin-cliente');

    expect(await screen.findByLabelText(/^Saldo por cobrar:/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recibir abono' })).toBeNull();
  });

  it('un cliente que no debe nada no ofrece abono', async () => {
    api.customerAccounts.set('c-Marta', martaAccount({ summary: { balance: 0, overdue: 0, salesCount: 0, openingBalancesCount: 0, storesCount: 0, upcoming: noUpcoming }, debts: [] }));
    await open('/accounts-receivable/c-Marta');

    expect(await screen.findByText('Marta Gómez no te debe nada.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recibir abono' })).toBeNull();
  });

  it('el administrador también recibe abonos de lo de su tienda', async () => {
    api.role = 'ADMIN';
    api.customerAccounts.set('c-Marta', adminMarta());
    await openAbono();
    await previewOf('130.000', 2);
    await pressLast(/^Recibir \$\s?130\.000$/);

    expect(await screen.findByText(/^Abono recibido: 2 abonos\. Marta quedó al día en Tienda Centro\.$/)).toBeTruthy();
    expect(api.customerPaymentRequests[0]?.body.allocation).toEqual([
      { saleId: 'v-V-0961', amount: 80_000 },
      { saleId: 'v-V-1031', amount: 50_000 },
    ]);
  });
});

describe('Abono a un saldo inicial', () => {
  it('lo reparte con la misma hoja y dice que lo debe todo en ese saldo', async () => {
    await openAbono('/accounts-receivable/c-Carmen');

    await type('Monto que entregó', '50.000');
    await press(/^Medio de pago:/);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Nequi' }));
    expect(await screen.findByText('Lo debe todo en este saldo inicial.')).toBeTruthy();
    expect(await screen.findByLabelText(/^Saldo inicial · vence 15 ene, se abona \$\s?50\.000, Queda en \$\s?100\.000$/)).toBeTruthy();
    await pressLast(/^Recibir \$\s?50\.000$/);

    expect(await screen.findByText(/^Abono recibido\. Carmen queda debiendo \$\s?100\.000\.$/)).toBeTruthy();
    expect(api.customerPaymentRequests[0]?.body).toEqual({
      amount: 50_000,
      paymentMethodId: 'pm-Nequi',
      allocation: [{ openingBalanceId: 'ob-1', amount: 50_000 }],
    });
  });
});

describe('Mensajes de la hoja', () => {
  it('con el monto vacío al pulsar dice qué falta', async () => {
    await openAbono();
    await pressLast('Recibir abono');

    expect(await screen.findByText('Escribe el monto que entregó.')).toBeTruthy();
    expect(api.customerPaymentRequests).toEqual([]);
  });

  it('al administrador le dice que Marta le debe eso en su tienda', async () => {
    api.role = 'ADMIN';
    api.customerAccounts.set('c-Marta', adminMarta());
    await openAbono();

    expect(await screen.findByText(/^Marta te debe \$\s?130\.000 en Tienda Centro$/)).toBeTruthy();
  });
});

describe('Saldo inicial: sus abonos', () => {
  const openOpening = () => open('/accounts-receivable/opening/ob-1');

  it('muestra el saldo inicial, lo que falta y sus abonos con editar y borrar', async () => {
    await openOpening();

    expect(await screen.findByText('Saldo inicial de Carmen Ruiz')).toBeTruthy();
    expect(screen.getByText('Lo que debía antes de POS Ágil · no es una venta')).toBeTruthy();
    expect(screen.getByLabelText(/^Falta: \$\s?100\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Monto: \$\s?150\.000$/)).toBeTruthy();
    expect(screen.getByText('Fiado de la libreta')).toBeTruthy();
    expect(screen.getByLabelText(/^Abono de \$\s?50\.000, 28 dic, Nequi/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar abono de Nequi' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar abono de Nequi' })).toBeTruthy();
    expect(screen.getByText('Ya tiene abonos: no se puede editar ni borrar.')).toBeTruthy();
  });

  it('un abono que la API no deja cambiar muestra su motivo y no ofrece editar ni borrar', async () => {
    api.openingBalances.set(
      'ob-1',
      openingBalance({ payments: [{ ...openingBalance().payments[0]!, lockReason: 'Este abono es de un turno cerrado y no se puede modificar.' }] }),
    );
    await openOpening();

    expect(await screen.findByText('Este abono es de un turno cerrado y no se puede modificar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar abono de Nequi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar abono de Nequi' })).toBeNull();
  });

  it('corrige el monto de un abono y la cuenta queda con lo que falta', async () => {
    await openOpening();
    await press('Editar abono de Nequi');
    await type('Monto', '40.000');
    await press('Guardar cambios');

    expect(await screen.findByText('Abono actualizado')).toBeTruthy();
    expect(api.openingPaymentRequests).toEqual([
      { method: 'PATCH', openingBalanceId: 'ob-1', paymentId: 'abp-1', key: expect.stringMatching(/^[0-9a-f-]{36}$/), body: { amount: 40_000 } },
    ]);
    expect(await screen.findByLabelText(/^Falta: \$\s?110\.000$/)).toBeTruthy();
  });

  it('borra un abono después de confirmar y el saldo vuelve a lo que era', async () => {
    await openOpening();
    await press('Eliminar abono de Nequi');
    expect(await screen.findByText('¿Eliminar este abono?')).toBeTruthy();
    expect(screen.getByText(/El saldo inicial vuelve a faltar \$\s?150\.000\./)).toBeTruthy();
    await press('Eliminar');

    expect(await screen.findByText('Abono eliminado')).toBeTruthy();
    expect(api.openingPaymentRequests).toEqual([
      { method: 'DELETE', openingBalanceId: 'ob-1', paymentId: 'abp-1', key: expect.stringMatching(/^[0-9a-f-]{36}$/), body: null },
    ]);
    expect(await screen.findByLabelText(/^Falta: \$\s?150\.000$/)).toBeTruthy();
    expect(screen.getByText('Todavía no hay abonos.')).toBeTruthy();
  });

  it('con el turno cerrado la API rechaza el cambio y se dice', async () => {
    api.currentShift = null;
    await openOpening();
    await press('Eliminar abono de Nequi');
    await press('Eliminar');

    expect(await screen.findByText(/No tienes un turno abierto/)).toBeTruthy();
  });

  it('recibe un abono directo al saldo inicial, sin pasar de lo que falta', async () => {
    await openOpening();
    await press('Recibir abono');
    await type('Monto que entregó', '120.000');

    expect(await screen.findByText(/^Carmen te debe \$\s?100\.000\. Escribe \$\s?100\.000 o menos\.$/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Recibir abono' }).at(-1)!.props.accessibilityState?.disabled).toBe(true);
    expect(api.openingPaymentRequests).toEqual([]);

    await type('Monto que entregó', '100.000');
    await pressLast(/^Recibir \$\s?100\.000$/);

    expect(await screen.findByText('Abono recibido. El saldo inicial quedó pagado.')).toBeTruthy();
    expect(api.openingPaymentRequests).toEqual([
      { method: 'POST', openingBalanceId: 'ob-1', paymentId: null, key: expect.stringMatching(/^[0-9a-f-]{36}$/), body: { paymentMethodId: 'pm-Efectivo', amount: 100_000 } },
    ]);
  });

  it('la deuda de saldo inicial de la cuenta abre su pantalla', async () => {
    await open('/accounts-receivable/c-Carmen');
    await press(/^Saldo inicial, Tienda Centro/);

    expect(await screen.findByText('Saldo inicial de Carmen Ruiz')).toBeTruthy();
  });
});
