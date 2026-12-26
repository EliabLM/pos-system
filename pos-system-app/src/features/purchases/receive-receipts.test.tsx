import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Purchase, SupplierPayment } from '@pos/dto-types';
import * as ImagePicker from 'expo-image-picker';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, paymentMethod, PASSWORD, purchase } from '../../../test/stubs/fake-api';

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
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const choose = async (name: string) => fireEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }));
const pick = async (field: string, option: string) => {
  await press(new RegExp(`^${field}:`));
  fireEvent.press(await screen.findByRole('radio', { name: option }));
};

const advance = (amount: number): SupplierPayment => ({
  id: 'sp-9',
  paymentDate: '2026-12-20',
  amount,
  paymentMethod: { id: 'pm-Transferencia', name: 'Transferencia', type: 'TRANSFER' },
  notes: 'Anticipo',
  createdBy: { id: 'u1', name: 'Eliab' },
  createdAt: '2026-12-20T15:00:00.000Z',
  receipts: [],
});

const LINES = [
  { product: 'Atún en lata 170 g', quantity: 24, unitCost: 6800 },
  { product: 'Aceite vegetal 1 L', quantity: 24, unitCost: 9300 },
  { product: 'Arroz blanco 500 g', quantity: 48, unitCost: 2600 },
];

const pending = (paid = 200_000) => purchase('C-0221', 'Distribuidora La Sabana', LINES, { payments: [advance(paid)] });

const stored = (): Purchase => api.purchases[0] as Purchase;

async function openReceive() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/purchases/pu-C-0221' });
  await screen.findByRole('header', { name: 'Compra C-0221' });
  await press('Recibir');
  await screen.findByRole('header', { name: 'Recibir C-0221' });
}

async function owingWithInitialPayment() {
  await choose('Queda debiendo');
  await press('Agregar pago inicial');
  await type('Monto', '111.200');
  await pick('Medio de pago', 'Transferencia');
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
  for (const line of LINES) api.details.set(`p-${line.product}`, detail(line.product, { currentStock: 0 }));
  api.purchases = [pending()];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('soporte al recibir una compra', () => {
  it('con pago inicial pide el soporte, guarda primero la recepción y asocia la foto solo al pago nuevo', async () => {
    await openReceive();
    await owingWithInitialPayment();

    expect(await screen.findByText('Soporte de pago')).toBeTruthy();
    expect(screen.getByText('Va con el pago inicial. Sin pago, no aparece.')).toBeTruthy();
    await press('Galería');
    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(api.receiveRequests).toEqual([]);

    await press('Recibir compra');

    expect(await screen.findByText(/Quedas debiendo \$\s?200\.000\./)).toBeTruthy();
    expect(api.receiveRequests).toHaveLength(1);
    expect(api.receiveRequests[0]?.body).toEqual({ payment: { paymentMethodId: 'pm-Transferencia', amount: 111_200 } });
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(api.receiptRequests).toEqual([
      { method: 'POST', path: 'payment-receipts', body: null },
      { method: 'POST', path: 'receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
    const payments = stored().payments;
    expect(payments.map((payment) => [payment.id, payment.receipts.length])).toEqual([
      ['sp-9', 0],
      ['sp-r1', 1],
    ]);
  });

  it('pagada completa también lo pide y dice que va con el pago de hoy', async () => {
    await openReceive();
    await pick('Medio de pago', 'Transferencia');

    expect(await screen.findByText('Va con el pago de hoy. Sin pago, no aparece.')).toBeTruthy();
    await press('Galería');
    await press('Recibir compra');

    await waitFor(() => expect(stored().payments.find((payment) => payment.id === 'sp-r1')?.receipts).toHaveLength(1));
    expect(api.receiveRequests[0]?.body).toEqual({ payment: { paymentMethodId: 'pm-Transferencia' } });
  });

  it('sin pago inicial, solo con plan, el campo no aparece', async () => {
    await openReceive();
    await choose('Queda debiendo');

    expect(screen.queryByText('Soporte de pago')).toBeNull();
    fireEvent(await screen.findByRole('switch', { name: 'Plan de pagos' }), 'valueChange', true);
    expect(screen.queryByText('Soporte de pago')).toBeNull();
  });

  it('si los anticipos ya cubren el total, no hay pago nuevo y el campo no aparece', async () => {
    api.purchases = [pending(511_200)];
    await openReceive();

    expect(screen.queryByText('Soporte de pago')).toBeNull();
  });

  it('quitar el pago inicial descarta las fotos y no se sube nada', async () => {
    await openReceive();
    await owingWithInitialPayment();
    await press('Galería');
    await screen.findByText('1 de 3');
    await press('Quitar pago inicial');
    expect(screen.queryByText('Soporte de pago')).toBeNull();
    await press('Recibir compra');

    await screen.findByText(/Quedas debiendo/);
    expect(api.receiptRequests).toEqual([]);
  });

  it('sin almacenamiento configurado el campo no aparece y la compra se recibe igual', async () => {
    api.paymentReceipts = false;
    await openReceive();
    await owingWithInitialPayment();

    expect(screen.queryByText('Soporte de pago')).toBeNull();
    await press('Recibir compra');

    expect(await screen.findByText(/Quedas debiendo \$\s?200\.000\./)).toBeTruthy();
    expect(api.receiveRequests).toHaveLength(1);
  });

  it('si la foto no sube, la compra ya quedó recibida y se reintenta solo la foto', async () => {
    api.failReceiptUploads = 1;
    await openReceive();
    await owingWithInitialPayment();
    await press('Galería');
    await press('Recibir compra');

    expect(await screen.findByText(/La compra quedó recibida y pagada, pero 1 foto no subió\./)).toBeTruthy();
    expect(screen.getByText('No subió')).toBeTruthy();
    expect(api.receiveRequests).toHaveLength(1);

    await press('Reintentar la foto');

    expect(await screen.findByText(/Quedas debiendo \$\s?200\.000\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar la foto' })).toBeNull();
    expect(api.receiveRequests).toHaveLength(1);
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(stored().payments.find((payment) => payment.id === 'sp-r1')?.receipts).toHaveLength(1);
  });

  it('si la foto ya subió y solo falló asociarla, reintentar no la sube otra vez', async () => {
    api.failReceiptLinks = 1;
    await openReceive();
    await owingWithInitialPayment();
    await press('Galería');
    await press('Recibir compra');
    await screen.findByRole('button', { name: 'Reintentar la foto' });

    await press('Reintentar la foto');

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reintentar la foto' })).toBeNull());
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(api.receiveRequests).toHaveLength(1);
  });

  it('«Cerrar sin la foto» sigue al resumen de la compra sin volver a pedir nada', async () => {
    api.failReceiptUploads = 1;
    await openReceive();
    await owingWithInitialPayment();
    await press('Galería');
    await press('Recibir compra');
    await screen.findByRole('button', { name: 'Reintentar la foto' });

    await press('Cerrar sin la foto');

    expect(await screen.findByText(/Quedas debiendo \$\s?200\.000\./)).toBeTruthy();
    expect(api.receiveRequests).toHaveLength(1);
    expect(api.receiptUploads).toEqual([]);
  });
});
