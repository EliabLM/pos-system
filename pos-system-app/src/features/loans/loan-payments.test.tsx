import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { fakeApi, loan, ME, PASSWORD, paymentMethod, paymentOf } from '../../../test/stubs/fake-api';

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
jest.mock('../purchases/zoomable-image', () => {
  const { Image } = jest.requireActual<typeof import('expo-image')>('expo-image');
  return {
    ZoomableImage: ({ source, label }: { source: import('expo-image').ImageSource; label: string }) => (
      <Image accessibilityLabel={label} source={source} />
    ),
  };
});

const library = jest.mocked(ImagePicker.launchImageLibraryAsync);
const camera = jest.mocked(ImagePicker.launchCameraAsync);
const cameraPermission = jest.mocked(ImagePicker.requestCameraPermissionsAsync);
const picked = (uri: string) => ({ canceled: false as const, assets: [{ uri, width: 800, height: 600 }] });

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const text = (value: string | RegExp) => screen.findByText(value);
const pickMethod = async (name: string) => {
  await press(/^Medio de pago:/);
  fireEvent.press(await screen.findByRole('radio', { name }));
};
const lastOf = <Item,>(items: Item[]) => items[items.length - 1];

const receipt = (id: string) => ({
  id,
  url: `https://api.pos.test/api/v1/payment-receipts/${id}`,
  createdAt: '2026-12-24T15:00:00.000Z',
});

const efrain = (fields = {}) => loan('ln-1', fields);
const paidPart = (fields = {}) =>
  efrain({ capitalPaid: 16667, interestPaid: 3333, outstanding: 983333, canDelete: false, ...fields });

async function openLoan(id = 'ln-1', name = 'Don Efraín Rojas') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/loans/${id}` });
  await screen.findByRole('header', { name });
}

async function fillPayment(amount = '60.000', interest = '9.999') {
  await press('Registrar pago');
  await type('Monto', amount);
  if (interest) await type('Intereses y otros cobros', interest);
  await pickMethod('Efectivo');
}

const paymentRequests = () => api.loanPaymentRequests.filter((request) => request.method === 'POST');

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
  cameraPermission.mockResolvedValue({ granted: true } as unknown as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>);
  clearNotice();
  api = fakeApi();
  api.paymentMethods = [
    paymentMethod('Efectivo', 'CASH'),
    paymentMethod('Transferencia', 'TRANSFER'),
    paymentMethod('Crédito', 'CREDIT'),
  ];
  api.loans = [efrain()];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('registrar un pago', () => {
  it('separa capital e intereses, manda lo escrito con su llave y deja el capital nuevo en el detalle', async () => {
    await openLoan();
    await press('Registrar pago');

    expect(await text(/^Capital que debes: \$\s1\.000\.000$/)).toBeTruthy();
    await type('Monto', '60.000');
    await type('Intereses y otros cobros', '9.999');
    await pickMethod('Efectivo');

    expect(screen.getByLabelText('Capital').props.value).toBe('50.001');
    await press(/^Pagar \$\s60\.000$/);

    expect(await text(/^Pago de \$\s60\.000 guardado\. Capital que debes: \$\s949\.999\.$/)).toBeTruthy();
    expect(paymentRequests()).toHaveLength(1);
    expect(lastOf(paymentRequests())?.key).toBeTruthy();
    expect(lastOf(paymentRequests())?.body).toEqual({
      amount: 60000,
      interest: 9999,
      paymentDate: '2026-12-24',
      paymentMethodId: 'pm-Efectivo',
      notes: null,
    });
    expect(await text(/^\$\s949\.999$/)).toBeTruthy();
    expect(screen.getByText(/^Capital \$\s50\.001 · intereses \$\s9\.999$/)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Pagos' })).toBeTruthy();
  });

  it('escribir el capital calcula los intereses y sin intereses todo el pago baja el capital', async () => {
    await openLoan();
    await press('Registrar pago');
    await type('Monto', '20.000');

    expect(screen.getByLabelText('Capital').props.value).toBe('20.000');
    await type('Capital', '16.667');

    expect(screen.getByLabelText('Intereses y otros cobros').props.value).toBe('3.333');
  });

  it('no ofrece medios a crédito ni deja guardar sin monto, medio o con fecha futura', async () => {
    await openLoan();
    await press('Registrar pago');
    await press(/^Medio de pago:/);
    expect(await screen.findByRole('radio', { name: 'Transferencia' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
    fireEvent.press(screen.getByRole('radio', { name: 'Transferencia' }));

    await press('Pagar');
    expect(await text('Escribe el monto del pago')).toBeTruthy();

    await type('Monto', '20.000');
    await type('Fecha', '25/12/2026');
    await press(/^Pagar \$\s20\.000$/);

    expect(await text('Puede ser pasada, nunca futura.')).toBeTruthy();
    expect(paymentRequests()).toEqual([]);
  });

  it('los intereses no pueden pasar del monto ni el capital del que debes', async () => {
    api.loans = [efrain({ outstanding: 666660, capitalPaid: 333340, canDelete: false })];
    await openLoan();
    await press('Registrar pago');
    await pickMethod('Efectivo');
    await type('Monto', '20.000');
    await type('Intereses y otros cobros', '20.001');
    await press(/^Pagar \$\s20\.000$/);

    expect(await text('Los intereses no pueden superar el monto del pago')).toBeTruthy();

    await type('Monto', '700.000');
    await type('Intereses y otros cobros', '3.333');
    await press(/^Pagar \$\s700\.000$/);

    expect(await text(/^La parte de capital no puede pasar del capital que debes: \$\s666\.660$/)).toBeTruthy();
    expect(paymentRequests()).toEqual([]);
  });

  it('un pago pasado y con nota se manda con su día', async () => {
    await openLoan();
    await fillPayment('20.000', '');
    await type('Fecha', '21/12/2026');
    await type('Nota (opcional)', 'Cuota del sábado');
    await press(/^Pagar \$\s20\.000$/);

    await waitFor(() => expect(paymentRequests()).toHaveLength(1));
    expect(lastOf(paymentRequests())?.body).toEqual({
      amount: 20000,
      interest: 0,
      paymentDate: '2026-12-21',
      paymentMethodId: 'pm-Efectivo',
      notes: 'Cuota del sábado',
    });
  });

  it('con el capital pagado deshabilita registrar y el menú Más, y el préstamo queda en Pagado', async () => {
    api.loans = [efrain({ outstanding: 0, capitalPaid: 1000000, status: 'PAID', canDelete: false })];
    await openLoan();

    expect(screen.getByRole('button', { name: 'Registrar pago' }).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Más' }).props.accessibilityState.disabled).toBe(true);
  });
});

describe('si no se sabe si el pago se guardó', () => {
  it('conserva el intento, no lo repite y al reintentar usa la misma llave', async () => {
    const leaving = watchLeaveWarning();
    api.failNextLoanPaymentAnswer = true;
    await openLoan();
    await fillPayment('20.000', '');
    await press(/^Pagar \$\s20\.000$/);

    expect(await text(/^No sabemos si se guardó\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pagar \$/ })).toBeNull();
    expect(paymentRequests()).toHaveLength(1);
    expect(leaving.times()).toBe(0);

    await press('Reintentar');

    await waitFor(() => expect(paymentRequests()).toHaveLength(2));
    expect(paymentRequests()[1]?.key).toBe(paymentRequests()[0]?.key);
    expect(await text(/^Pago de \$\s20\.000 guardado\./)).toBeTruthy();
    expect(api.loanPayments.get('ln-1')).toHaveLength(1);
  });

  it('descartar revisa el préstamo antes de dejar registrar otra vez', async () => {
    api.failNextLoanPaymentAnswer = true;
    await openLoan();
    await fillPayment('20.000', '');
    await press(/^Pagar \$\s20\.000$/);
    await text(/^No sabemos si se guardó\./);

    await press('Descartar');

    await waitFor(() => expect(screen.queryByText(/^No sabemos si se guardó\./)).toBeNull());
  });
});

describe('foto del recibo al pagar', () => {
  it('guarda primero el pago, después sube y asocia la foto a ese pago', async () => {
    library.mockResolvedValue(picked('file:///recibo-1.jpg'));
    await openLoan();
    await press('Registrar pago');

    expect(await text('Foto del recibo')).toBeTruthy();
    expect(screen.getByText('0 de 3')).toBeTruthy();
    await type('Monto', '20.000');
    await pickMethod('Efectivo');
    await press('Galería');
    expect(await text('1 de 3')).toBeTruthy();
    expect(paymentRequests()).toEqual([]);
    await press(/^Pagar \$\s20\.000$/);

    expect(await text(/^Pago de \$\s20\.000 guardado\./)).toBeTruthy();
    expect(paymentRequests()).toHaveLength(1);
    expect(api.receiptUploads).toEqual(['file:///recibo-1.jpg']);
    expect(api.loanReceiptRequests).toEqual([
      { method: 'POST', path: 'payments/lp-1/receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
    expect(await screen.findByLabelText('Soporte del pago del 24 dic 2026: 1 foto')).toBeTruthy();
  });

  it('con la cámara muestra la vista previa antes de usar la foto', async () => {
    camera.mockResolvedValue(picked('file:///camara.jpg'));
    await openLoan();
    await fillPayment('20.000', '');
    await press('Tomar foto');

    expect(await screen.findByRole('header', { name: 'Revisa la foto' })).toBeTruthy();
    await press('Usar foto');

    expect(await text('1 de 3')).toBeTruthy();
  });

  it('si la foto no sube, el pago queda guardado y se reintenta solo la foto', async () => {
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    api.failReceiptUploads = 1;
    await openLoan();
    await fillPayment('20.000', '');
    await press('Galería');
    await press(/^Pagar \$\s20\.000$/);

    expect(await screen.findByRole('header', { name: 'Pago registrado' })).toBeTruthy();
    expect(screen.getByText(/El pago quedó guardado, pero 1 foto no subió\./)).toBeTruthy();
    expect(paymentRequests()).toHaveLength(1);

    await press('Reintentar la foto');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Pago registrado' })).toBeNull());
    expect(paymentRequests()).toHaveLength(1);
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(api.loanReceiptRequests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'POST payments/lp-1/receipts',
    ]);
  });

  it('si la foto ya subió y solo falló asociarla, reintentar no la sube otra vez', async () => {
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    api.failLoanReceiptLinks = 1;
    await openLoan();
    await fillPayment('20.000', '');
    await press('Galería');
    await press(/^Pagar \$\s20\.000$/);
    await screen.findByRole('header', { name: 'Pago registrado' });

    await press('Reintentar la foto');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Pago registrado' })).toBeNull());
    expect(api.receiptUploads).toEqual(['file:///recibo.jpg']);
    expect(api.loanReceiptRequests).toHaveLength(2);
  });

  it('«Ahora no» deja el pago sin foto para agregarla después', async () => {
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    api.failReceiptUploads = 1;
    await openLoan();
    await fillPayment('20.000', '');
    await press('Galería');
    await press(/^Pagar \$\s20\.000$/);
    await screen.findByRole('header', { name: 'Pago registrado' });

    await press('Ahora no');

    expect(await screen.findByLabelText('Agregar soporte al pago del 24 dic 2026')).toBeTruthy();
  });

  it('sin la función de soportes no pide foto', async () => {
    api.paymentReceipts = false;
    await openLoan();
    await press('Registrar pago');

    expect(screen.queryByText('Foto del recibo')).toBeNull();
  });
});

describe('los pagos ya registrados', () => {
  const seeded = () => {
    api.loans = [paidPart({ capitalPaid: 33334, interestPaid: 6666, outstanding: 966666 })];
    api.loanPayments.set('ln-1', [
      paymentOf('lp-2', { paymentDate: '2026-12-21', receipts: [receipt('r-1'), receipt('r-2')] }),
      paymentOf('lp-1', { paymentDate: '2026-12-20' }),
    ]);
  };

  it('lista cada pago con su capital, intereses y cuántas fotos tiene', async () => {
    seeded();
    await openLoan();

    expect(await text('2 pagos')).toBeTruthy();
    expect(screen.getByText('21 dic · Efectivo')).toBeTruthy();
    expect(screen.getAllByText(/^Capital \$\s16\.667 · intereses \$\s3\.333$/)).toHaveLength(2);
    expect(screen.getByLabelText('Soporte del pago del 21 dic 2026: 2 fotos')).toBeTruthy();
    expect(screen.getByLabelText('Agregar soporte al pago del 20 dic 2026')).toBeTruthy();
    expect(screen.getByText(/^Intereses pagados$/)).toBeTruthy();
    expect(screen.getByText(/^\$\s6\.666$/)).toBeTruthy();
  });

  it('corregir manda solo lo que cambió y baja el capital', async () => {
    seeded();
    await openLoan();
    await press('Corregir pago del 20 dic 2026');

    expect(await screen.findByRole('header', { name: 'Corregir pago' })).toBeTruthy();
    expect(screen.queryByText('Foto del recibo')).toBeNull();
    await type('Monto', '25.000');
    await press('Guardar cambios');

    expect(await text(/^Pago de \$\s25\.000 corregido\. Capital que debes: \$\s961\.666\.$/)).toBeTruthy();
    expect(api.loanPaymentRequests.filter((request) => request.method === 'PATCH')).toEqual([
      { method: 'PATCH', id: 'ln-1', paymentId: 'lp-1', key: null, body: { amount: 25000 } },
    ]);
  });

  it('corregir sin cambiar nada cierra sin escribir', async () => {
    seeded();
    await openLoan();
    await press('Corregir pago del 20 dic 2026');
    await press('Guardar cambios');

    await waitFor(() => expect(screen.queryByRole('header', { name: 'Corregir pago' })).toBeNull());
    expect(api.loanPaymentRequests).toEqual([]);
  });

  it('borrar pide confirmación, dice a cuánto vuelve el capital y lo deja en la Bitácora', async () => {
    seeded();
    await openLoan();
    await press('Corregir pago del 20 dic 2026');
    await press('Borrar pago');

    expect(await screen.findByRole('header', { name: '¿Borrar este pago?' })).toBeTruthy();
    expect(screen.getByText(/^El capital que debes vuelve a \$\s983\.333\. El borrado queda en la Bitácora\.$/)).toBeTruthy();
    expect(api.loanPaymentRequests).toEqual([]);

    await press('Borrar');

    expect(await text(/^Pago de \$\s20\.000 borrado\. Capital que debes: \$\s983\.333\.$/)).toBeTruthy();
    expect(api.loanPaymentRequests).toEqual([{ method: 'DELETE', id: 'ln-1', paymentId: 'lp-1', key: null, body: null }]);
    expect(await text('1 pago')).toBeTruthy();
  });

  it('«No» deja el pago como estaba', async () => {
    seeded();
    await openLoan();
    await press('Corregir pago del 20 dic 2026');
    await press('Borrar pago');
    await screen.findByRole('header', { name: '¿Borrar este pago?' });

    await press('No');

    expect(api.loanPaymentRequests).toEqual([]);
  });

  it('agrega la foto a un pago de antes, la ve en grande y la quita con confirmación', async () => {
    seeded();
    library.mockResolvedValue(picked('file:///antiguo.jpg'));
    await openLoan();
    await press('Agregar soporte al pago del 20 dic 2026');

    expect(await screen.findByRole('header', { name: 'Soporte del pago' })).toBeTruthy();
    expect(screen.getByText(/^Efectivo · 20 dic · \$\s20\.000$/)).toBeTruthy();
    await press('Galería');
    expect(await text('1 de 3')).toBeTruthy();
    expect(api.loanReceiptRequests).toEqual([
      { method: 'POST', path: 'payments/lp-1/receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
    expect(paymentRequests()).toEqual([]);

    await press('Ver foto 1 de 1');
    expect(await screen.findByLabelText('Foto 1 de 1, a pantalla completa')).toBeTruthy();
    await press('Quitar esta foto');

    expect(
      await text('Deja de verse en este pago. El pago no cambia. Queda en la Bitácora.'),
    ).toBeTruthy();
    await press('Quitar foto');

    await waitFor(() =>
      expect(lastOf(api.loanReceiptRequests)).toEqual({
        method: 'DELETE',
        path: 'payments/lp-1/receipts/lr-lp-1-1',
        body: null,
      }),
    );
  });

  it('con 3 fotos no ofrece agregar más', async () => {
    api.loans = [paidPart()];
    api.loanPayments.set('ln-1', [paymentOf('lp-1', { receipts: [receipt('r-1'), receipt('r-2'), receipt('r-3')] })]);
    await openLoan();
    await press('Soporte del pago del 21 dic 2026: 3 fotos');

    expect(await text('Ya tienes las 3 fotos. Quita una para cambiarla.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Galería' })).toBeNull();
  });
});

describe('Pagar todo', () => {
  const owing = () => {
    api.loanPayments.set('ln-1', [paymentOf('lp-0', { amount: 400000, interest: 66660, capital: 333340 })]);
    return efrain({ outstanding: 666660, capitalPaid: 333340, interestPaid: 66660, canDelete: false });
  };

  it('pide los intereses de cierre, suma lo que pagas en total y deja el préstamo pagado', async () => {
    api.loans = [owing()];
    await openLoan();
    await press('Más');
    await press('Pagar todo');

    expect(await screen.findByRole('header', { name: 'Pagar todo' })).toBeTruthy();
    await type('Intereses y otros cobros', '40.000');
    await pickMethod('Transferencia');

    expect(screen.getByText(/^\$\s706\.660$/)).toBeTruthy();
    expect(screen.getByText('El préstamo queda pagado y pasa a «Pagados».')).toBeTruthy();
    await press(/^Pagar \$\s706\.660$/);

    expect(await text(/^Pago de \$\s706\.660 guardado\. El préstamo quedó pagado\.$/)).toBeTruthy();
    expect(lastOf(paymentRequests())?.body).toEqual({
      amount: 706660,
      interest: 40000,
      paymentDate: '2026-12-24',
      paymentMethodId: 'pm-Transferencia',
      notes: null,
      payOff: true,
    });
    expect(await screen.findAllByText('Pagado')).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Más' }).props.accessibilityState.disabled).toBe(true);
  });

  it('propone el medio del último pago y con los intereses vacíos paga el capital que debes', async () => {
    api.loans = [owing()];
    await openLoan();
    await press('Más');
    await press('Pagar todo');

    expect(await screen.findByRole('button', { name: 'Medio de pago: Efectivo' })).toBeTruthy();
    expect(screen.queryByText('Escoge el medio de pago')).toBeNull();
    expect(screen.getAllByText(/^\$\s666\.660$/)).not.toHaveLength(0);
    await press(/^Pagar \$\s666\.660$/);

    await waitFor(() => expect(paymentRequests()).toHaveLength(1));
    expect(lastOf(paymentRequests())?.body).toEqual({
      amount: 666660,
      interest: 0,
      paymentDate: '2026-12-24',
      paymentMethodId: 'pm-Efectivo',
      notes: null,
      payOff: true,
    });
  });

  it('sin pagos propone el medio del desembolso', async () => {
    api.loans = [efrain({ outstanding: 1000000, disbursement: { date: '2026-12-01', amount: 1000000, deducted: 0, paymentMethod: { id: 'pm-Transferencia', name: 'Transferencia', type: 'TRANSFER' } } })];
    api.loanPayments.set('ln-1', []);
    await openLoan();
    await press('Más');
    await press('Pagar todo');

    expect(await screen.findByRole('button', { name: 'Medio de pago: Transferencia' })).toBeTruthy();
  });

  it('si el capital cambió en otra sesión, avisa el nuevo y no guarda nada', async () => {
    api.loans = [owing()];
    await openLoan();
    api.loans = [efrain({ outstanding: 600000, capitalPaid: 400000, canDelete: false })];
    await press('Más');
    await press('Pagar todo');
    await type('Intereses y otros cobros', '0');
    await pickMethod('Efectivo');
    await press(/^Pagar \$\s666\.660$/);

    expect(await text(/^El capital que debes cambió: ahora es \$ 600000$/)).toBeTruthy();
    expect(api.loanPayments.get('ln-1')).toHaveLength(1);
  });

  it('con una foto la guarda con el pago', async () => {
    api.loans = [owing()];
    library.mockResolvedValue(picked('file:///cierre.jpg'));
    await openLoan();
    await press('Más');
    await press('Pagar todo');
    await type('Intereses y otros cobros', '0');
    await pickMethod('Efectivo');
    await press('Galería');
    await press(/^Pagar \$\s666\.660$/);

    await waitFor(() => expect(api.loanReceiptRequests).toHaveLength(1));
    expect(api.loanReceiptRequests[0]?.path).toBe('payments/lp-2/receipts');
  });
});

describe('el pagaré o contrato del préstamo', () => {
  it('lo muestra sin fotos, agrega una con la galería y queda en el préstamo', async () => {
    library.mockResolvedValue(picked('file:///pagare.jpg'));
    await openLoan();

    expect(await screen.findByText('Pagaré')).toBeTruthy();
    await press('Pagaré o contrato: sin fotos');

    expect(await screen.findByRole('header', { name: 'Pagaré o contrato' })).toBeTruthy();
    expect(screen.getByText('0 de 3')).toBeTruthy();
    await press('Galería');

    expect(await text('1 de 3')).toBeTruthy();
    expect(api.loanReceiptRequests).toEqual([
      { method: 'POST', path: 'receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
    await press('Cerrar');
    expect(await screen.findByLabelText('Pagaré o contrato: 1 foto')).toBeTruthy();
  });

  it('quitar la foto pide confirmación y la borra del préstamo', async () => {
    api.loanReceipts.set('ln-1', [receipt('r-9')]);
    await openLoan();
    await press('Pagaré o contrato: 1 foto');
    await press('Quitar foto 1');

    expect(
      await text('Deja de verse en este préstamo. El préstamo no cambia. Queda en la Bitácora.'),
    ).toBeTruthy();
    await press('Quitar foto');

    await waitFor(() =>
      expect(lastOf(api.loanReceiptRequests)).toEqual({ method: 'DELETE', path: 'receipts/r-9', body: null }),
    );
  });

  it('si la foto no sube, lo dice y deja reintentar solo la foto', async () => {
    library.mockResolvedValue(picked('file:///pagare.jpg'));
    api.failReceiptUploads = 1;
    await openLoan();
    await press('Pagaré o contrato: sin fotos');
    await press('Galería');

    expect(await text(/^1 foto no subió\./)).toBeTruthy();
    await press('Reintentar la foto');

    expect(await text('1 de 3')).toBeTruthy();
  });

  it('sin la función de soportes no muestra el pagaré', async () => {
    api.paymentReceipts = false;
    await openLoan();

    expect(screen.queryByText('Pagaré')).toBeNull();
  });
});
