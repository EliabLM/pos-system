import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Purchase, SupplierPayment } from '@pos/dto-types';
import * as ImagePicker from 'expo-image-picker';
import { renderRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import { clearNotice } from '@/features/expenses/notice';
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
      super([uri.startsWith('file:///enorme') ? 'x'.repeat(6 * 1024 * 1024) : uri], { type: 'image/jpeg' });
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

jest.mock('./zoomable-image', () => {
  const { Image } = jest.requireActual<typeof import('expo-image')>('expo-image');
  return {
    ZoomableImage: ({ source, label }: { source: import('expo-image').ImageSource; label: string }) => (
      <Image accessibilityLabel={label} source={source} />
    ),
  };
});

const camera = jest.mocked(ImagePicker.launchCameraAsync);
const library = jest.mocked(ImagePicker.launchImageLibraryAsync);
const cameraPermission = jest.mocked(ImagePicker.requestCameraPermissionsAsync);

const picked = (uri: string, width = 800, height = 600) => ({ canceled: false as const, assets: [{ uri, width, height }] });
const permission = (granted: boolean) =>
  ({ granted }) as unknown as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>;

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const pick = async (field: string, option: string) => {
  await press(new RegExp(`^${field}:`));
  fireEvent.press(await screen.findByRole('radio', { name: option }));
};

const receipt = (id: string) => ({
  id,
  url: `https://api.pos.test/api/v1/payment-receipts/${id}`,
  createdAt: '2026-12-24T15:00:00.000Z',
});

const payment = (
  id: string,
  method: string,
  amount: number,
  paymentDate: string,
  notes: string | null,
  receipts: SupplierPayment['receipts'] = [],
): SupplierPayment => ({
  id,
  paymentDate,
  amount,
  paymentMethod: { id: `pm-${method}`, name: method, type: method === 'Efectivo' ? 'CASH' : 'TRANSFER' },
  notes,
  createdBy: { id: 'u1', name: 'Eliab' },
  createdAt: '2026-12-12T15:00:00.000Z',
  receipts,
});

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
    payments: [
      payment('sp-0', 'Transferencia', 1_000_000, '2026-12-12', 'Pago inicial'),
      payment('sp-pre', 'Efectivo', 600_000, '2026-12-20', null, [receipt('r-1'), receipt('r-2')]),
    ],
    plan: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' },
    ...fields,
  });

async function openDetail(number = 'C-0214') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/purchases/pu-${number}` });
  await screen.findByRole('header', { name: `Compra ${number}` });
}

async function fillPayment() {
  await press('Registrar pago');
  await type('Monto', '600.000');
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
  for (const mock of [camera, library, cameraPermission]) mock.mockReset();
  cameraPermission.mockResolvedValue(permission(true));
  api = fakeApi();
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Transferencia', 'TRANSFER'), paymentMethod('Crédito', 'CREDIT')];
  api.purchases = [owing()];
  serveWith(api);
  await signOut();
  queryClient.clear();
  clearNotice();
});

describe('foto al registrar un pago', () => {
  it('con la cámara muestra la vista previa, la usa, guarda primero el pago y después sube y asocia la foto', async () => {
    camera.mockResolvedValue(picked('file:///recibo-1.jpg'));
    await openDetail();
    await fillPayment();

    expect(await screen.findByText('Soporte de pago')).toBeTruthy();
    expect(screen.getByText('0 de 3')).toBeTruthy();
    await press('Tomar foto');

    expect(await screen.findByRole('header', { name: 'Revisa la foto' })).toBeTruthy();
    expect(screen.getByText('¿Se leen bien el monto y la firma?')).toBeTruthy();
    await press('Usar foto');

    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(screen.getByLabelText('Foto 1')).toBeTruthy();
    expect(api.payableRequests).toEqual([]);

    await press('Guardar pago');

    expect(await screen.findByText(/Pago registrado\. Saldo: \$\s?1\.200\.000\./)).toBeTruthy();
    expect(api.payableRequests.map((request) => request.path)).toEqual(['payments']);
    expect(api.receiptUploads).toEqual(['file:///recibo-1.jpg']);
    expect(api.receiptRequests).toEqual([
      { method: 'POST', path: 'payment-receipts', body: null },
      { method: 'POST', path: 'receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
    expect(await screen.findByLabelText('Soporte del pago del 24 dic 2026: 1 foto')).toBeTruthy();
  });

  it('«Repetir» vuelve a abrir la cámara y no deja la foto descartada', async () => {
    camera.mockResolvedValueOnce(picked('file:///borrosa.jpg')).mockResolvedValueOnce(picked('file:///buena.jpg'));
    await openDetail();
    await fillPayment();
    await press('Tomar foto');
    await press('Repetir');
    await screen.findByRole('header', { name: 'Revisa la foto' });
    await press('Usar foto');
    await press('Guardar pago');

    await waitFor(() => expect(api.receiptUploads).toEqual(['file:///buena.jpg']));
    expect(camera).toHaveBeenCalledTimes(2);
  });

  it('desde la galería la foto entra directo, sin vista previa, y se puede quitar antes de guardar', async () => {
    library.mockResolvedValue(picked('file:///transferencia.png'));
    await openDetail();
    await fillPayment();
    await press('Galería');

    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Revisa la foto' })).toBeNull();
    expect(cameraPermission).not.toHaveBeenCalled();

    await press('Quitar foto 1');
    expect(await screen.findByText('0 de 3')).toBeTruthy();
    await press('Guardar pago');

    expect(await screen.findByText(/Pago registrado/)).toBeTruthy();
    expect(api.receiptRequests).toEqual([]);
  });

  it('con 3 fotos se ocultan los botones y se dice que se quite una', async () => {
    library
      .mockResolvedValueOnce(picked('file:///a.jpg'))
      .mockResolvedValueOnce(picked('file:///b.jpg'))
      .mockResolvedValueOnce(picked('file:///c.jpg'));
    await openDetail();
    await fillPayment();
    for (let photo = 1; photo <= 3; photo += 1) {
      await press('Galería');
      await screen.findByText(`${photo} de 3`);
    }

    expect(screen.queryByRole('button', { name: 'Tomar foto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Galería' })).toBeNull();
    expect(screen.getByText('Ya tienes las 3 fotos. Quita una para cambiarla.')).toBeTruthy();
  });

  it('un pago sin foto se guarda como siempre', async () => {
    await openDetail();
    await fillPayment();
    await press('Guardar pago');

    expect(await screen.findByText(/Pago registrado\. Saldo: \$\s?1\.200\.000\./)).toBeTruthy();
    expect(api.receiptRequests).toEqual([]);
  });

  it('un archivo de la galería que pesa más de 5 MB se rechaza con su tamaño y no entra', async () => {
    library.mockResolvedValue(picked('file:///enorme.png'));
    await openDetail();
    await fillPayment();
    await press('Galería');

    expect(
      await screen.findByText('Esa imagen pesa 6 MB. Elige una de máximo 5 MB o toma la foto con la cámara.'),
    ).toBeTruthy();
    expect(screen.getByText('0 de 3')).toBeTruthy();
  });

  it('una foto grande de la cámara se reduce en el teléfono antes de subirla', async () => {
    camera.mockResolvedValue(picked('file:///grande.jpg', 4000, 3000));
    await openDetail();
    await fillPayment();
    await press('Tomar foto');
    await press('Usar foto');
    await press('Guardar pago');

    await waitFor(() => expect(api.receiptUploads).toEqual(['file:///reducida.webp']));
  });
});

describe('permiso de cámara', () => {
  it('si no se da, explica cómo darlo, abre los ajustes y deja usar la galería', async () => {
    cameraPermission.mockResolvedValue(permission(false));
    library.mockResolvedValue(picked('file:///galeria.jpg'));
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await openDetail();
    await fillPayment();
    await press('Tomar foto');

    expect(await screen.findByRole('header', { name: 'POS no tiene permiso para la cámara' })).toBeTruthy();
    expect(screen.getByText(/Para tomar la foto, abre Ajustes › POS Ágil › Cámara y actívala\./)).toBeTruthy();
    expect(camera).not.toHaveBeenCalled();

    await press('Abrir ajustes');
    expect(settings).toHaveBeenCalledTimes(1);

    await press('Usar la galería');
    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'POS no tiene permiso para la cámara' })).toBeNull();
  });
});

describe('cuando la foto no sube', () => {
  it('el pago queda guardado y «Reintentar la foto» manda solo la foto, sin repetir el pago', async () => {
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    api.failReceiptUploads = 1;
    await openDetail();
    await fillPayment();
    await press('Galería');
    await press('Guardar pago');

    expect(await screen.findByRole('header', { name: 'Pago registrado' })).toBeTruthy();
    expect(screen.getByText(/El pago quedó guardado, pero 1 foto no subió\./)).toBeTruthy();
    expect(screen.getByText('No subió')).toBeTruthy();
    expect(api.payableRequests.map((request) => request.path)).toEqual(['payments']);

    await press('Reintentar la foto');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Pago registrado' })).toBeNull());
    expect(api.payableRequests.map((request) => request.path)).toEqual(['payments']);
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(await screen.findByLabelText('Soporte del pago del 24 dic 2026: 1 foto')).toBeTruthy();
  });

  it('si la foto ya subió y solo falló asociarla, reintentar no la sube otra vez', async () => {
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    api.failReceiptLinks = 1;
    await openDetail();
    await fillPayment();
    await press('Galería');
    await press('Guardar pago');

    await screen.findByRole('header', { name: 'Pago registrado' });
    await press('Reintentar la foto');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Pago registrado' })).toBeNull());
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(api.receiptRequests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'POST payment-receipts',
      'POST receipts',
      'POST receipts',
    ]);
  });

  it('«Ahora no» deja el pago sin foto y la agrega después desde el pago', async () => {
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    api.failReceiptUploads = 1;
    await openDetail();
    await fillPayment();
    await press('Galería');
    await press('Guardar pago');
    await screen.findByRole('header', { name: 'Pago registrado' });
    expect(screen.getByText(/Si eliges «Ahora no», puedes agregarla después desde el pago\./)).toBeTruthy();

    await press('Ahora no');

    expect(screen.queryByRole('header', { name: 'Pago registrado' })).toBeNull();
    expect(await screen.findByLabelText('Agregar soporte al pago del 24 dic 2026')).toBeTruthy();
  });
});

describe('la lista de pagos y el soporte de un pago ya registrado', () => {
  it('marca cuántas fotos tiene cada pago y cuáles se pueden completar', async () => {
    await openDetail();

    expect(await screen.findByLabelText('Soporte del pago del 20 dic 2026: 2 fotos')).toBeTruthy();
    expect(screen.getByLabelText('Agregar soporte al pago del 12 dic 2026')).toBeTruthy();
    expect(screen.getByText('= tiene soporte')).toBeTruthy();
  });

  it('agrega la foto a un pago de antes: la sube, la asocia a ese pago y queda en la hoja y en la lista', async () => {
    library.mockResolvedValue(picked('file:///antiguo.jpg'));
    await openDetail();
    await press('Agregar soporte al pago del 12 dic 2026');

    expect(await screen.findByRole('header', { name: 'Soporte del pago' })).toBeTruthy();
    expect(screen.getByText(/Transferencia · 12 dic · \$\s?1\.000\.000/)).toBeTruthy();
    expect(screen.getByText('0 de 3')).toBeTruthy();
    await press('Galería');

    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(api.receiptRequests).toEqual([
      { method: 'POST', path: 'payment-receipts', body: null },
      { method: 'POST', path: 'receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
    expect(api.payableRequests).toEqual([]);

    await press('Cerrar');
    expect(await screen.findByLabelText('Soporte del pago del 12 dic 2026: 1 foto')).toBeTruthy();
  });

  it('si falla subir la foto de un pago ya registrado lo dice y deja reintentar', async () => {
    library.mockResolvedValue(picked('file:///antiguo.jpg'));
    api.failReceiptUploads = 1;
    await openDetail();
    await press('Agregar soporte al pago del 12 dic 2026');
    await press('Galería');

    expect(await screen.findByText(/1 foto no subió\./)).toBeTruthy();
    await press('Reintentar la foto');

    expect(await screen.findByText('1 de 3')).toBeTruthy();
    expect(screen.queryByText(/1 foto no subió\./)).toBeNull();
  });
});

describe('ver y quitar una foto', () => {
  it('abre la foto en grande con el pago al que pertenece y se pasa a la otra', async () => {
    await openDetail();
    await press('Soporte del pago del 20 dic 2026: 2 fotos');
    await press('Ver foto 1 de 2');

    expect(await screen.findByText('1 de 2')).toBeTruthy();
    expect(screen.getAllByText(/Efectivo · 20 dic · \$\s?600\.000/)).toHaveLength(2);
    expect(screen.getByLabelText('Foto 1 de 2, a pantalla completa')).toBeTruthy();
    expect(screen.getByText('Pellizca o toca dos veces para acercar. Desliza para ver la otra.')).toBeTruthy();

    await press('Foto siguiente');
    expect(await screen.findByText('2 de 2')).toBeTruthy();

    await press('Cerrar visor');
    expect(screen.queryByText('2 de 2')).toBeNull();
  });

  it('quitar pide confirmación y, al confirmar, borra esa foto del pago', async () => {
    await openDetail();
    await press('Soporte del pago del 20 dic 2026: 2 fotos');
    await press('Ver foto 1 de 2');
    await press('Quitar esta foto');

    expect(await screen.findByRole('header', { name: '¿Quitar esta foto?' })).toBeTruthy();
    expect(
      screen.getByText('Deja de verse en este pago. El pago no cambia. Si el pago está repartido entre varias compras, deja de verse en todas. Queda en la Bitácora.'),
    ).toBeTruthy();
    expect(api.receiptRequests).toEqual([]);

    await press('Quitar foto');

    await waitFor(() => expect(api.receiptRequests).toEqual([{ method: 'DELETE', path: 'receipts/r-1', body: null }]));
    expect(await screen.findByLabelText('Soporte del pago del 20 dic 2026: 1 foto')).toBeTruthy();
    expect(api.payableRequests).toEqual([]);
  });

  it('«No» deja la foto como estaba', async () => {
    await openDetail();
    await press('Soporte del pago del 20 dic 2026: 2 fotos');
    await press('Quitar foto 1');
    await screen.findByRole('header', { name: '¿Quitar esta foto?' });
    await press('No');

    expect(screen.queryByRole('header', { name: '¿Quitar esta foto?' })).toBeNull();
    expect(api.receiptRequests).toEqual([]);
    expect(screen.getByText('2 de 3')).toBeTruthy();
  });

  it('quitar la última foto deja el pago listo para agregar otra', async () => {
    api.purchases = [
      owing({ payments: [payment('sp-pre', 'Efectivo', 600_000, '2026-12-20', null, [receipt('r-1')])] }),
    ];
    await openDetail();
    await press('Soporte del pago del 20 dic 2026: 1 foto');
    await press('Quitar foto 1');
    await press('Quitar foto');

    expect(await screen.findByText('0 de 3')).toBeTruthy();
    await press('Cerrar');
    expect(await screen.findByLabelText('Agregar soporte al pago del 20 dic 2026')).toBeTruthy();
  });
});

describe('sin almacenamiento de imágenes', () => {
  it('el campo y el botón de agregar no aparecen y el pago se guarda igual; las fotos ya guardadas se siguen viendo', async () => {
    api.paymentReceipts = false;
    await openDetail();

    expect(screen.queryByLabelText('Agregar soporte al pago del 12 dic 2026')).toBeNull();
    expect(screen.getByLabelText('Soporte del pago del 20 dic 2026: 2 fotos')).toBeTruthy();

    await fillPayment();
    expect(screen.queryByText('Soporte de pago')).toBeNull();
    await press('Guardar pago');
    expect(await screen.findByText(/Pago registrado/)).toBeTruthy();
  });
});

describe('anticipos y saldo inicial', () => {
  it('un anticipo de una compra pendiente también lleva foto', async () => {
    library.mockResolvedValue(picked('file:///anticipo.jpg'));
    api.purchases = [
      purchase('C-0221', 'Distribuidora La Sabana', [{ product: 'Atún en lata 170 g', quantity: 24, unitCost: 6800 }], {}),
    ];
    await openDetail('C-0221');
    await press('Anticipo');
    await type('Monto', '100.000');
    await pick('Medio de pago', 'Transferencia');
    await press('Galería');
    await press('Guardar anticipo');

    await waitFor(() => expect(api.receiptUploads).toEqual(['file:///anticipo.jpg']));
    expect(await screen.findByLabelText(/^Soporte del anticipo del 24 dic 2026: 1 foto$/)).toBeTruthy();
  });

  it('un pago sobre un saldo inicial también lleva foto', async () => {
    library.mockResolvedValue(picked('file:///saldo.jpg'));
    api.purchases = [
      purchase('SALDO-20261130-0001', 'Distribuidora La Sabana', [], {
        id: 'pu-saldo-1',
        status: 'RECEIVED',
        kind: 'OPENING_BALANCE',
        balanceDate: '2026-11-30',
        total: 450_000,
        purchaseDate: '2026-11-30T17:00:00.000Z',
        receivedDate: '2026-11-30T17:00:00.000Z',
        paymentStatus: 'OWING',
      }),
    ];
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/purchases/pu-saldo-1' });
    await screen.findByRole('header', { name: 'Saldo inicial · 30 nov' });
    await press('Registrar pago');
    await type('Monto', '100.000');
    await pick('Medio de pago', 'Efectivo');
    await press('Galería');
    await press('Guardar pago');

    await waitFor(() => expect(api.receiptUploads).toEqual(['file:///saldo.jpg']));
    expect(api.payableRequests.map((request) => request.path)).toEqual(['payments']);
  });
});
