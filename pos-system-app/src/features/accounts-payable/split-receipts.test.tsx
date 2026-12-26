import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { PaymentAllocationLine, SupplierAccount } from '@pos/dto-types';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, paymentMethod, PASSWORD, purchase } from '../../../test/stubs/fake-api';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-file-system', () => ({
  File: class extends Blob {
    constructor(uri: string) {
      super([uri], { type: 'image/jpeg' });
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { WEBP: 'webp' },
  ImageManipulator: {
    manipulate: () => ({
      resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'file:///reducida.webp' }) }) }),
    }),
  },
}));

const library = jest.mocked(ImagePicker.launchImageLibraryAsync);
const picked = (uri: string) => ({ canceled: false as const, assets: [{ uri, width: 800, height: 600 }] });

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const pressLast = async (name: string | RegExp) => {
  await screen.findByLabelText('Monto');
  await fireEvent.press((await screen.findAllByRole('button', { name })).at(-1)!);
};
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);

const account: SupplierAccount = {
  supplier: { id: 'su-Distribuidora La Sabana', name: 'Distribuidora La Sabana', contactName: 'Ricardo Peña', taxId: '900.318.442-1', isActive: true },
  balance: 2_570_000,
  overdue: 0,
  next: null,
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
      overdue: 0,
      plan: null,
      nextInstallment: null,
    },
    {
      id: 'pu-SI-1',
      purchaseNumber: 'SI-0001',
      kind: 'OPENING_BALANCE',
      stillOwed: false,
      balanceDate: '2026-11-30',
      notes: null,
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
  others: [],
  payments: [],
  discounts: [],
};

const line = (fields: Partial<PaymentAllocationLine>): PaymentAllocationLine => ({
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

const SPLIT = [
  line({ amount: 2_120_000, remaining: 0 }),
  line({ purchaseId: 'pu-SI-1', purchaseNumber: 'SI-0001', kind: 'OPENING_BALANCE', balanceDate: '2026-11-30', amount: 180_000, remaining: 270_000, plan: false }),
];

const received = (number: string, id = `pu-${number}`) =>
  purchase(number, 'Distribuidora La Sabana', [{ product: 'Arroz', quantity: 1, unitCost: 1000 }], { id, status: 'RECEIVED', payments: [] });

const receiptsOf = (purchaseId: string) =>
  (api.purchases.find((item) => item.id === purchaseId)?.payments ?? []).map((payment) => payment.receipts.length);

async function fillSplit() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/accounts-payable/su-Distribuidora La Sabana' });
  await screen.findByRole('header', { name: 'Distribuidora La Sabana' });
  await press('Registrar pago');
  await type('Monto', '2.300.000');
  await press(/^Medio de pago:/);
  fireEvent.press(await screen.findByRole('radio', { name: 'Transferencia' }));
  const section = await screen.findByLabelText('Así se reparte');
  await waitFor(() => expect(within(section).getAllByLabelText(/, se paga /)).toHaveLength(2));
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
  library.mockReset();
  library.mockResolvedValue(picked('file:///recibo.jpg'));
  api = fakeApi();
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Transferencia', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
  api.supplierAccounts.set('su-Distribuidora La Sabana', account);
  api.allocationOf = () => SPLIT;
  api.purchases = [received('C-0214'), received('SI-0001', 'pu-SI-1')];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('soporte en un pago repartido', () => {
  it('la foto se sube una vez y queda en el pago de cada compra del reparto', async () => {
    await fillSplit();

    expect(screen.getByText('Soporte de pago')).toBeTruthy();
    expect(screen.getByText('Se ve en el pago de cada compra del reparto.')).toBeTruthy();
    await press('Galería');
    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(api.splitRequests).toEqual([]);
    await pressLast('Registrar pago');

    expect(await screen.findByText(/Pago registrado: 2 pagos, uno en cada compra\. Saldo: \$\s?270\.000\./)).toBeTruthy();
    expect(api.splitRequests).toHaveLength(1);
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(api.receiptRequests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'POST payment-receipts',
      'POST receipts',
      'POST receipts',
    ]);
    expect(receiptsOf('pu-C-0214')).toEqual([1]);
    expect(receiptsOf('pu-SI-1')).toEqual([1]);
    expect(screen.queryByLabelText('Monto')).toBeNull();
  });

  it('un pago repartido sin foto se guarda como siempre', async () => {
    await fillSplit();
    await pressLast('Registrar pago');

    expect(await screen.findByText(/Pago registrado: 2 pagos/)).toBeTruthy();
    expect(api.receiptRequests).toEqual([]);
  });

  it('si la foto no sube, los dos pagos quedan guardados y se reintenta solo la foto', async () => {
    api.failReceiptUploads = 1;
    await fillSplit();
    await press('Galería');
    await pressLast('Registrar pago');

    expect(await screen.findByRole('header', { name: 'Pago registrado' })).toBeTruthy();
    expect(screen.getByText(/El pago quedó guardado, pero 1 foto no subió\./)).toBeTruthy();
    expect(api.splitRequests).toHaveLength(1);

    await press('Reintentar la foto');

    expect(await screen.findByText(/Pago registrado: 2 pagos/)).toBeTruthy();
    expect(api.splitRequests).toHaveLength(1);
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(receiptsOf('pu-C-0214')).toEqual([1]);
    expect(receiptsOf('pu-SI-1')).toEqual([1]);
  });

  it('si ya subió y falló asociarla, reintentar no la sube otra vez ni repite el pago', async () => {
    api.failReceiptLinks = 1;
    await fillSplit();
    await press('Galería');
    await pressLast('Registrar pago');
    await screen.findByRole('button', { name: 'Reintentar la foto' });

    await press('Reintentar la foto');

    await waitFor(() => expect(screen.queryByLabelText('Monto')).toBeNull());
    expect(api.splitRequests).toHaveLength(1);
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(receiptsOf('pu-C-0214')).toEqual([1]);
    expect(receiptsOf('pu-SI-1')).toEqual([1]);
  });

  it('«Ahora no» cierra sin la foto', async () => {
    api.failReceiptUploads = 1;
    await fillSplit();
    await press('Galería');
    await pressLast('Registrar pago');
    await screen.findByRole('button', { name: 'Reintentar la foto' });

    await press('Ahora no');

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reintentar la foto' })).toBeNull());
    expect(receiptsOf('pu-C-0214')).toEqual([0]);
    expect(api.splitRequests).toHaveLength(1);
  });

  it('sin almacenamiento configurado el campo no aparece y el pago funciona', async () => {
    api.paymentReceipts = false;
    await fillSplit();

    expect(screen.queryByText('Soporte de pago')).toBeNull();
    await pressLast('Registrar pago');

    expect(await screen.findByText(/Pago registrado: 2 pagos/)).toBeTruthy();
    expect(api.receiptRequests).toEqual([]);
  });
});
