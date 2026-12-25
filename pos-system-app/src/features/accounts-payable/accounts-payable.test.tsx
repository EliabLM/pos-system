import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AccountsPayableSummary, PaymentAllocationLine, SupplierAccount, SupplierBalance } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as Sharing from 'expo-sharing';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, paymentMethod, PASSWORD } from '../../../test/stubs/fake-api';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
    delete() {
      for (const uri of mockFiles.keys()) if (uri.startsWith(this.uri)) mockFiles.delete(uri);
    }
  }
  class File extends Directory {
    write(bytes: Uint8Array) {
      mockFiles.set(this.uri, bytes);
    }
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});

const share = jest.mocked(Sharing.shareAsync);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const pressLast = async (name: string | RegExp) => {
  await screen.findByLabelText('Monto');
  await fireEvent.press((await screen.findAllByRole('button', { name })).at(-1)!);
};
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);

const summary: AccountsPayableSummary = {
  total: 4_250_000,
  overdue: 880_000,
  overdueSuppliers: 2,
  suppliers: 4,
  upcoming: { amount: 1_100_000, count: 3, from: '2026-12-24', to: '2026-12-31' },
};

const balance = (name: string, fields: Partial<SupplierBalance> & { isActive?: boolean }): SupplierBalance => {
  const { isActive = true, ...rest } = fields;
  return {
    supplier: { id: `su-${name}`, name, taxId: null, isActive },
    balance: 0,
    overdue: 0,
    next: null,
    ...rest,
  };
};

const SUPPLIERS = [
  balance('Distribuidora La Sabana', { balance: 2_570_000, overdue: 600_000, next: { dueDate: '2026-12-26', amount: 600_000 } }),
  balance('Lácteos Pradera Verde', { balance: 280_000, overdue: 280_000 }),
  balance('Granja Alta S.A.S.', { balance: 1_000_000, next: { dueDate: '2026-12-30', amount: 500_000 } }),
  balance('Empaques del Valle', { balance: 400_000, isActive: false }),
];

const method = { id: 'pm-Transferencia', name: 'Transferencia' };

const account = (fields: Partial<SupplierAccount> = {}): SupplierAccount => ({
  supplier: { id: 'su-Distribuidora La Sabana', name: 'Distribuidora La Sabana', contactName: 'Ricardo Peña', taxId: '900.318.442-1', isActive: true },
  balance: 2_570_000,
  overdue: 600_000,
  next: { dueDate: '2026-12-26', amount: 600_000 },
  debts: [
    {
      id: 'pu-C-0214',
      purchaseNumber: 'C-0214',
      kind: 'PURCHASE',
      stillOwed: false,
      balanceDate: null,
      notes: null,
      purchaseDate: '2026-12-12T14:20:00.000Z',
      total: 3_400_000,
      paid: 1_000_000,
      discounted: 280_000,
      balance: 2_120_000,
      overdue: 600_000,
      plan: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' },
      nextInstallment: { dueDate: '2026-12-26', amount: 600_000 },
    },
    {
      id: 'pu-SI-1',
      purchaseNumber: 'SI-0001',
      kind: 'OPENING_BALANCE',
      stillOwed: false,
      balanceDate: '2026-11-30',
      notes: 'Factura de noviembre',
      purchaseDate: '2026-11-30T14:20:00.000Z',
      total: 450_000,
      paid: 0,
      discounted: 0,
      balance: 450_000,
      overdue: 0,
      plan: null,
      nextInstallment: null,
    },
  ],
  others: [
    { id: 'pu-C-0221', purchaseNumber: 'C-0221', kind: 'PURCHASE', stillOwed: false, balanceDate: null, notes: null, status: 'PENDING', paymentStatus: null, purchaseDate: '2026-12-20T14:20:00.000Z', total: 511_200, paid: 200_000 },
    { id: 'pu-C-0205', purchaseNumber: 'C-0205', kind: 'PURCHASE', stillOwed: false, balanceDate: null, notes: null, status: 'RECEIVED', paymentStatus: 'PAID', purchaseDate: '2026-12-02T14:20:00.000Z', total: 720_000, paid: 720_000 },
    { id: 'pu-C-0198', purchaseNumber: 'C-0198', kind: 'PURCHASE', stillOwed: false, balanceDate: null, notes: null, status: 'RECEIVED', paymentStatus: 'NO_PAYMENT_DATA', purchaseDate: '2026-11-28T14:20:00.000Z', total: 865_000, paid: 0 },
  ],
  payments: [
    { id: 'sp-1', purchaseId: 'pu-C-0221', purchaseNumber: 'C-0221', kind: 'PURCHASE', balanceDate: null, advance: true, split: false, paymentDate: '2026-12-20', amount: 200_000, paymentMethod: method, notes: null },
    { id: 'sp-2', purchaseId: 'pu-C-0214', purchaseNumber: 'C-0214', kind: 'PURCHASE', balanceDate: null, advance: false, split: false, paymentDate: '2026-12-12', amount: 1_000_000, paymentMethod: method, notes: null },
    { id: 'sp-3', purchaseId: 'pu-C-0205', purchaseNumber: 'C-0205', kind: 'PURCHASE', balanceDate: null, advance: false, split: false, paymentDate: '2026-12-02', amount: 720_000, paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo' }, notes: null },
  ],
  discounts: [],
  ...fields,
});

const part = (fields: Partial<PaymentAllocationLine>): PaymentAllocationLine => ({
  purchaseId: 'pu-C-0214',
  purchaseNumber: 'C-0214',
  kind: 'PURCHASE',
  balanceDate: null,
  purchaseDate: '2026-12-12T14:20:00.000Z',
  amount: 0,
  remaining: 0,
  plan: true,
  installmentsCovered: 0,
  installmentsPending: 0,
  installmentsPaid: 0,
  installmentsLeft: 0,
  ...fields,
});

const opening = (fields: Partial<PaymentAllocationLine>) =>
  part({ purchaseId: 'pu-SI-1', purchaseNumber: 'SI-0001', kind: 'OPENING_BALANCE', balanceDate: '2026-11-30', purchaseDate: '2026-11-30T14:20:00.000Z', plan: false, ...fields });

const allocate = (_supplierId: string, amount: number): PaymentAllocationLine[] =>
  amount === 2_300_000
    ? [
        part({ amount: 2_120_000, remaining: 0, installmentsCovered: 4, installmentsPending: 4, installmentsLeft: 0 }),
        opening({ amount: 180_000, remaining: 270_000 }),
      ]
    : amount === 1_970_000
      ? [
          part({ amount: 1_520_000, remaining: 0, installmentsCovered: 3, installmentsPending: 3, installmentsPaid: 1, installmentsLeft: 0 }),
          opening({ amount: 450_000, remaining: 0 }),
        ]
      : [part({ amount, remaining: 2_120_000 - amount, installmentsPending: 4, installmentsLeft: 4 })];

async function openList() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/accounts-payable' });
}

async function openSupplier(name = 'Distribuidora La Sabana') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/accounts-payable/su-${name}` });
  await screen.findByRole('header', { name });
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
  share.mockClear();
  mockFiles.clear();
  api = fakeApi();
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Transferencia', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
  api.payablesSummary = summary;
  api.payableSuppliers = SUPPLIERS;
  api.supplierAccounts.set('su-Distribuidora La Sabana', account());
  api.allocationOf = allocate;
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Más', () => {
  it('el propietario ve Cuentas por pagar y entra', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Cuentas por pagar,/ }));

    expect(await screen.findByLabelText(/^Total por pagar: /)).toBeTruthy();
  });

  it('el administrador no ve la entrada ni entra por la dirección', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
    await screen.findByRole('button', { name: /^Mi perfil/ });
    expect(screen.queryByRole('button', { name: /^Cuentas por pagar/ })).toBeNull();

    await renderRouter('./src/app', { initialUrl: '/accounts-payable' });
    await waitFor(() => expect(screen.queryByText('Total por pagar')).toBeNull());
    expect(api.requests.filter((request) => request.includes('accounts-payable'))).toEqual([]);
  });
});

describe('Cuentas por pagar', () => {
  it('muestra el total, lo vencido y los próximos 7 días con las cifras de la API', async () => {
    await openList();

    expect(await screen.findByLabelText(/^Total por pagar: \$\s?4\.250\.000$/)).toBeTruthy();
    expect(screen.getByText('4 proveedores · incluye desactivados')).toBeTruthy();
    expect(screen.getByLabelText(/^Vencido: \$\s?880\.000$/)).toBeTruthy();
    expect(screen.getByText('2 proveedores')).toBeTruthy();
    expect(screen.getByLabelText(/^Próximos 7 días: \$\s?1\.100\.000$/)).toBeTruthy();
    expect(screen.getByText('Del 24 al 31 dic · sin lo vencido')).toBeTruthy();
  });

  it('lista los proveedores en el orden de la API, con lo vencido y la próxima fecha', async () => {
    await openList();
    await screen.findByLabelText(/^Total por pagar/);

    const rows = screen.getAllByRole('button', { name: /^(Distribuidora|Lácteos|Granja|Empaques)/ });
    expect(rows.map((row) => String(row.props.accessibilityLabel).split(',')[0])).toEqual([
      'Distribuidora La Sabana',
      'Lácteos Pradera Verde',
      'Granja Alta S.A.S.',
      'Empaques del Valle',
    ]);
    expect(rows[0]?.props.accessibilityLabel).toMatch(/^Distribuidora La Sabana, \$\s?2\.570\.000, vencido \$\s?600\.000, próxima: 26 dic, \$\s?600\.000$/);
    expect(rows[1]?.props.accessibilityLabel).toMatch(/^Lácteos Pradera Verde, \$\s?280\.000, vencido \$\s?280\.000, sin cuotas por venir$/);
    expect(rows[2]?.props.accessibilityLabel).toMatch(/^Granja Alta S\.A\.S\., \$\s?1\.000\.000, próxima: 30 dic, \$\s?500\.000$/);
    expect(rows[3]?.props.accessibilityLabel).toMatch(/^Empaques del Valle, \$\s?400\.000, sin plan, desactivado$/);
    expect(screen.getByText(/Primero los que tienen algo vencido\. Las compras pendientes y las que dicen «Sin datos de pago» no suman\./)).toBeTruthy();
  });

  it('sin deudas explica cómo anotar una que ya existía', async () => {
    api.payablesSummary = { ...summary, total: 0, overdue: 0, overdueSuppliers: 0, suppliers: 0, upcoming: { ...summary.upcoming, amount: 0, count: 0 } };
    api.payableSuppliers = [];
    await openList();

    expect(await screen.findByText('No le debes nada a ningún proveedor')).toBeTruthy();
    expect(screen.getByText('¿Ya le debías a alguien antes de usar POS Ágil?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ir a Proveedores' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Compartir Excel' })).toBeNull();
  });

  it('si falla al cargar, dice qué pasó y Reintentar lo pide otra vez', async () => {
    api.failPayables = true;
    await openList();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    api.failPayables = false;
    await press('Reintentar');

    expect(await screen.findByLabelText(/^Total por pagar: \$\s?4\.250\.000$/)).toBeTruthy();
  });

  it('sin conexión muestra el aviso de red', async () => {
    api.offlinePaths.add('/api/v1/accounts-payable');
    await openList();

    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('si al volver a pedirla falla, no borra lo que se ve', async () => {
    await openList();
    await screen.findByLabelText(/^Total por pagar/);

    api.failPayables = true;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['purchases', 'accounts-payable'] });
    });

    expect(screen.getByLabelText(/^Total por pagar: \$\s?4\.250\.000$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Distribuidora La Sabana/ })).toBeTruthy();
    expect(await screen.findByText('Error interno')).toBeTruthy();
  });

  it('comparte el Excel que arma el servidor con el menú del teléfono', async () => {
    await openList();
    await press('Compartir Excel');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(expect.stringContaining('cuentas-por-pagar-24-dic-2026.xlsx'), expect.objectContaining({ mimeType: XLSX }));
    expect(api.payablesExports).toBe(1);
  });

  it('si el Excel falla, lo dice y se puede intentar otra vez', async () => {
    api.failExports = true;
    await openList();
    await press('Compartir Excel');

    expect(await screen.findByText(/No se pudo generar el Excel/)).toBeTruthy();
    expect(share).not.toHaveBeenCalled();
  });

  it('abre la ficha de un proveedor', async () => {
    await openList();
    await press(/^Distribuidora La Sabana/);

    expect(await screen.findByRole('header', { name: 'Distribuidora La Sabana' })).toBeTruthy();
  });
});

describe('ficha del proveedor', () => {
  it('muestra el saldo, lo vencido, la próxima cuota y lo que le debes', async () => {
    await openSupplier();

    expect(screen.getByText('Ricardo Peña · NIT 900.318.442-1')).toBeTruthy();
    expect(screen.getByLabelText(/^Saldo por pagar: \$\s?2\.570\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Vencido \$\s?600\.000$/)).toBeTruthy();
    expect(screen.getAllByText(/^Próxima: 26 dic · \$\s?600\.000$/)).toHaveLength(2);
    const debts = screen.getAllByRole('button', { name: /^(C-0214|Saldo inicial)/ });
    expect(debts[0]?.props.accessibilityLabel).toMatch(/^C-0214 · 12 dic, \$\s?2\.120\.000, Vencida, Plan: \$\s?600\.000 cada semana, Total \$\s?3\.400\.000 · Pagado y rebajas \$\s?1\.280\.000, Próxima: 26 dic · \$\s?600\.000$/);
    expect(debts[1]?.props.accessibilityLabel).toMatch(/^Saldo inicial · 30 nov, \$\s?450\.000, Con saldo, Sin plan · Factura de noviembre, Total \$\s?450\.000 · Pagado y rebajas \$\s?0$/);
  });

  it('separa las otras compras, que no suman, y los pagos recientes', async () => {
    await openSupplier();

    expect(screen.getByText('Otras compras')).toBeTruthy();
    expect(screen.getByLabelText(/^C-0221 · 20 dic, \$\s?511\.200, Pendiente, Anticipo \$\s?200\.000$/)).toBeTruthy();
    expect(screen.getByLabelText(/^C-0205 · 2 dic, \$\s?720\.000, Pagada, Pagada$/)).toBeTruthy();
    expect(screen.getByLabelText(/^C-0198 · 28 nov, \$\s?865\.000, Sin datos de pago, Recibida antes de Cuentas por pagar$/)).toBeTruthy();
    expect(screen.getByText('Pagos recientes')).toBeTruthy();
    expect(screen.getByText('Anticipo C-0221')).toBeTruthy();
    expect(screen.getByText('20 dic · Transferencia')).toBeTruthy();
    expect(screen.getByText('2 dic · Efectivo')).toBeTruthy();
  });

  it('una deuda abre su compra', async () => {
    api.purchases = [];
    await openSupplier();
    await press(/^C-0214 · 12 dic/);

    await waitFor(() => expect(api.requests).toContain('GET /api/v1/purchases/pu-C-0214'));
  });

  it('un proveedor desactivado sigue con su saldo y con Registrar pago', async () => {
    api.supplierAccounts.set(
      'su-Empaques del Valle',
      account({
        supplier: { id: 'su-Empaques del Valle', name: 'Empaques del Valle', contactName: null, taxId: '901.552.870-2', isActive: false },
        balance: 400_000,
        overdue: 0,
        next: null,
        debts: [{ ...account().debts[0]!, id: 'pu-C-0209', purchaseNumber: 'C-0209', purchaseDate: '2026-12-05T14:20:00.000Z', total: 640_000, paid: 240_000, discounted: 0, balance: 400_000, overdue: 0, plan: null, nextInstallment: null }],
        others: [],
        payments: [],
      }),
    );
    await openSupplier('Empaques del Valle');

    expect(screen.getByText('Desactivado')).toBeTruthy();
    expect(screen.getByText(/Está desactivado: no aparece al crear compras, pero puedes seguir registrándole pagos\./)).toBeTruthy();
    expect(screen.getByText('Sin plan · nunca sale vencido')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar pago' })).toBeTruthy();
  });
});

describe('pago repartido', () => {
  async function fill(amount: string) {
    await press('Registrar pago');
    expect(await screen.findByLabelText('Monto')).toBeTruthy();
    await type('Monto', amount);
    await fireEvent.press(await screen.findByRole('button', { name: /^Medio de pago:/ }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Transferencia' }));
  }

  it('muestra el reparto antes de guardar, con lo que se paga y lo que queda', async () => {
    await openSupplier();
    await fill('2.300.000');

    expect(await screen.findByText(/Saldo con Distribuidora La Sabana: \$\s?2\.570\.000/)).toBeTruthy();
    const section = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(section).getAllByLabelText(/, se paga /)).toHaveLength(2));
    expect(within(section).getByLabelText(/^C-0214 · 12 dic, se paga \$\s?2\.120\.000, queda \$\s?0, Cubre las 4 cuotas$/)).toBeTruthy();
    expect(within(section).getByLabelText(/^Saldo inicial · 30 nov, se paga \$\s?180\.000, queda \$\s?270\.000, Sin plan$/)).toBeTruthy();
    expect(api.allocationQueries.at(-1)).toEqual({ supplierId: 'su-Distribuidora La Sabana', amount: 2_300_000, paymentDate: '2026-12-24' });
    expect(api.splitRequests).toEqual([]);
  });

  it('no deja pasar del saldo del proveedor ni una fecha futura', async () => {
    await openSupplier();
    await fill('3.000.000');
    await type('Fecha', '27/12/2026');
    await pressLast('Registrar pago');

    expect(await screen.findByText(/No puede pasar del saldo: \$\s?2\.570\.000\./)).toBeTruthy();
    expect(screen.getByText('La fecha no puede ser futura.')).toBeTruthy();
    expect(api.splitRequests).toEqual([]);
  });

  it('guarda con el reparto que vio y la Idempotency-Key, y dice cuántos pagos quedaron', async () => {
    await openSupplier();
    await fill('2.300.000');
    await type('Nota (opcional)', 'Abono de fin de año');
    const section = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(section).getAllByLabelText(/, se paga /)).toHaveLength(2));
    await pressLast('Registrar pago');

    expect(await screen.findByText(/Pago registrado: 2 pagos, uno en cada compra\. Saldo: \$\s?270\.000\./)).toBeTruthy();
    expect(api.splitRequests).toEqual([
      {
        supplierId: 'su-Distribuidora La Sabana',
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: {
          amount: 2_300_000,
          paymentDate: '2026-12-24',
          paymentMethodId: 'pm-Transferencia',
          notes: 'Abono de fin de año',
          allocation: [
            { purchaseId: 'pu-C-0214', amount: 2_120_000 },
            { purchaseId: 'pu-SI-1', amount: 180_000 },
          ],
        },
      },
    ]);
    expect(await screen.findByLabelText(/^Saldo por pagar: \$\s?270\.000$/)).toBeTruthy();
    expect(screen.getAllByText('24 dic · Transferencia')).toHaveLength(2);
    expect(screen.getByText('Saldo inicial 30 nov (repartido)')).toBeTruthy();
    expect(screen.getByText('C-0214 (repartido)')).toBeTruthy();
    expect(screen.queryByLabelText('Monto')).toBeNull();
  });

  it('si el reparto cambió al guardar, no guarda, muestra el nuevo y pide confirmarlo', async () => {
    await openSupplier();
    await fill('2.300.000');
    const section = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(section).getAllByLabelText(/, se paga /)).toHaveLength(2));
    api.splitConflict = () => {
      api.supplierAccounts.set(
        'su-Distribuidora La Sabana',
        account({ balance: 1_970_000, overdue: 0, debts: account().debts.map((debt) => (debt.id === 'pu-C-0214' ? { ...debt, paid: 1_600_000, balance: 1_520_000, overdue: 0 } : debt)) }),
      );
    };
    await pressLast('Registrar pago');

    expect(await screen.findByText(/El reparto cambió\. Alguien registró otro pago mientras tanto\. Revisa cómo queda y confirma; no se guardó nada\./)).toBeTruthy();
    expect(await screen.findByText(/Saldo con Distribuidora La Sabana: \$\s?1\.970\.000/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('1.970.000');
    const fresh = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(fresh).getByLabelText(/^C-0214 · 12 dic, se paga \$\s?1\.520\.000, queda \$\s?0, Cubre las 3 cuotas que faltan$/)).toBeTruthy());
    expect(within(fresh).getByLabelText(/^Saldo inicial · 30 nov, se paga \$\s?450\.000, queda \$\s?0, Sin plan$/)).toBeTruthy();
    expect(api.splitRequests).toHaveLength(1);
    expect(api.supplierAccounts.get('su-Distribuidora La Sabana')?.payments).toHaveLength(3);

    await pressLast('Confirmar pago');

    expect(await screen.findByText(/Pago registrado: 2 pagos, uno en cada compra\. Saldo: \$\s?0\./)).toBeTruthy();
    expect(api.splitRequests).toHaveLength(2);
    expect(api.splitRequests[1]?.body.allocation).toEqual([
      { purchaseId: 'pu-C-0214', amount: 1_520_000 },
      { purchaseId: 'pu-SI-1', amount: 450_000 },
    ]);
    expect(api.splitRequests[1]?.key).not.toBe(api.splitRequests[0]?.key);
    expect(api.supplierAccounts.get('su-Distribuidora La Sabana')?.payments).toHaveLength(5);
  });

  it('si el envío no tuvo respuesta, conserva lo escrito y Reintentar usa la misma clave, avisa y cierra la hoja', async () => {
    await openSupplier();
    await fill('2.300.000');
    const section = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(section).getAllByLabelText(/, se paga /)).toHaveLength(2));
    api.dropNextAnswer = true;
    await pressLast('Registrar pago');

    expect(await screen.findByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('2.300.000');
    api.offline = false;
    await pressLast('Reintentar');

    await waitFor(() => expect(screen.queryByLabelText('Monto')).toBeNull());
    expect(await screen.findByText(/Pago registrado: 2 pagos, uno en cada compra\. Saldo: \$\s?270\.000\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registrar pago' })).toBeTruthy();
    expect(api.splitRequests).toHaveLength(2);
    expect(api.splitRequests[1]?.key).toBe(api.splitRequests[0]?.key);
    expect(api.supplierAccounts.get('su-Distribuidora La Sabana')?.payments).toHaveLength(5);
  });

  it('si el reintento responde que el reparto cambió, muestra el nuevo y pide confirmarlo', async () => {
    await openSupplier();
    await fill('2.300.000');
    const section = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(section).getAllByLabelText(/, se paga /)).toHaveLength(2));
    api.offline = true;
    await pressLast('Registrar pago');
    expect(await screen.findByText(/No sabemos si se guardó/)).toBeTruthy();
    api.offline = false;
    api.splitConflict = () => {
      api.supplierAccounts.set(
        'su-Distribuidora La Sabana',
        account({ balance: 1_970_000, overdue: 0, debts: account().debts.map((debt) => (debt.id === 'pu-C-0214' ? { ...debt, paid: 1_600_000, balance: 1_520_000, overdue: 0 } : debt)) }),
      );
    };
    await pressLast('Reintentar');

    expect(await screen.findByText(/El reparto cambió\./)).toBeTruthy();
    expect(await screen.findByText(/Saldo con Distribuidora La Sabana: \$\s?1\.970\.000/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Confirmar pago' })).toBeTruthy();
    expect(api.supplierAccounts.get('su-Distribuidora La Sabana')?.payments).toHaveLength(3);
  });

  it('si la vista previa falla, deja Reintentar y la pide otra vez', async () => {
    await openSupplier();
    api.failPayables = true;
    await fill('2.300.000');

    expect(await screen.findByText('Error interno')).toBeTruthy();
    api.failPayables = false;
    await pressLast('Reintentar');

    expect(await screen.findByLabelText(/^C-0214 · 12 dic, se paga \$\s?2\.120\.000/)).toBeTruthy();
  });

  it('si el saldo bajó mientras tanto, la vista previa relee el saldo', async () => {
    await openSupplier();
    await press('Registrar pago');
    await screen.findByLabelText('Monto');
    api.supplierAccounts.set('su-Distribuidora La Sabana', account({ balance: 1_970_000 }));
    await type('Monto', '2.300.000');

    expect(await screen.findByText(/Saldo con Distribuidora La Sabana: \$\s?1\.970\.000/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText('Monto').props.value).toBe('1.970.000'));
  });

  it('con efectivo avisa que no toca la caja y sugiere un Retiro', async () => {
    await openSupplier();
    await press('Registrar pago');
    await fireEvent.press(await screen.findByRole('button', { name: /^Medio de pago:/ }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Efectivo' }));

    expect(await screen.findByText(/Este pago no toca la caja ni el turno\. Si el efectivo salió del cajón, anota también un Retiro en tu turno/)).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
  });
});
