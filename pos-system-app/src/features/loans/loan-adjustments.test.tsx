import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, loan, ME, PASSWORD, paymentMethod, paymentOf, planFor } from '../../../test/stubs/fake-api';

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
const cameraPermission = jest.mocked(ImagePicker.requestCameraPermissionsAsync);
const picked = (uri: string) => ({ canceled: false as const, assets: [{ uri, width: 800, height: 600 }] });

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const radio = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('radio', { name }));
const type = async (label: string, value: string) => fireEvent.changeText(await screen.findByLabelText(label), value);
const text = (value: string | RegExp) => screen.findByText(value);
const valueOf = (label: string) => screen.getByLabelText(label).props.value;
const pickMethod = async (name: string) => {
  await press(/^Medio de pago:/);
  await radio(name);
};
const posts = (path: string) => api.loanPaymentRequests.filter((request) => request.method === 'POST' && request.id === path);
const deletions = () => api.loanPaymentRequests.filter((request) => request.method === 'DELETE');

const bPlan = { frequency: 'DAILY' as const, installments: 60, installmentAmount: 20000, firstDate: '2026-12-02', monthlyRate: 10 };
const bStanding = { paid: 400000, interestPaid: 66660, outstanding: 666660 };

const dailyPayments = () =>
  Array.from({ length: 20 }, (_, index) =>
    paymentOf(`lp-${20 - index}`, {
      paymentDate: `2026-12-${String(21 - index).padStart(2, '0')}`,
      amount: 20000,
      interest: 3333,
      capital: 16667,
    }),
  );

function withPlan(fields = {}) {
  api.loans = [
    loan('ln-1', {
      principal: 1000000,
      capitalPaid: 333340,
      interestPaid: 66660,
      outstanding: 666660,
      canDelete: false,
      plan: planFor(bPlan, 1000000, bStanding),
      ...fields,
    }),
  ];
  api.loanPayments.set('ln-1', dailyPayments());
}

function withoutPlan() {
  api.loans = [loan('ln-1', { capitalPaid: 333340, interestPaid: 66660, outstanding: 666660, canDelete: false })];
  api.loanPayments.set('ln-1', dailyPayments());
}

const afterPrepayment = { frequency: 'DAILY' as const, installments: 22, installmentAmount: 20000, firstDate: '2026-12-22', monthlyRate: null };

function withPrepayment(prepayment = {}) {
  api.loans = [
    loan('ln-1', {
      principal: 1000000,
      capitalPaid: 633340,
      interestPaid: 66660,
      outstanding: 366660,
      planCapital: 366660,
      canDelete: false,
      plan: planFor(afterPrepayment, 366660),
    }),
  ];
  api.loanPayments.set('ln-1', [
    paymentOf('lp-21', {
      kind: 'PREPAYMENT',
      paymentDate: '2026-12-24',
      amount: 300000,
      interest: 0,
      capital: 300000,
      ...prepayment,
    }),
    ...dailyPayments(),
  ]);
}

async function openLoan() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/loans/ln-1' });
  await screen.findByRole('header', { name: 'Don Efraín Rojas' });
}

async function openMore(action: string) {
  await press('Más');
  await press(action);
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
  for (const mock of [library, cameraPermission]) mock.mockReset();
  cameraPermission.mockResolvedValue({ granted: true } as unknown as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>);
  clearNotice();
  api = fakeApi();
  api.paymentMethods = [
    paymentMethod('Efectivo', 'CASH'),
    paymentMethod('Nequi', 'TRANSFER'),
    paymentMethod('Crédito', 'CREDIT'),
  ];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('el menú Más', () => {
  it('reúne abonar, pagar todo, rebaja y corregir plan, y dice por qué no se puede borrar', async () => {
    withPlan();
    await openLoan();

    await press('Más');

    expect(await screen.findByRole('button', { name: 'Abonar a capital' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pagar todo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar rebaja' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Corregir plan' }).length).toBeGreaterThan(0);
    expect(screen.getByText('No se puede borrar: ya tiene pagos.')).toBeTruthy();
  });

  it('sin plan ofrece definirlo en vez de corregirlo', async () => {
    withoutPlan();
    await openLoan();

    await press('Más');

    expect(await screen.findAllByRole('button', { name: 'Definir plan' })).toHaveLength(2);
  });

  it('Pagar todo se abre desde aquí', async () => {
    withPlan();
    await openLoan();

    await openMore('Pagar todo');

    expect(await screen.findByRole('header', { name: 'Pagar todo' })).toBeTruthy();
  });

  it('un préstamo pagado ya no deja abonar ni rebajar', async () => {
    withPlan({ status: 'PAID', outstanding: 0, plan: null });
    await openLoan();

    expect(screen.getByRole('button', { name: 'Más' }).props.accessibilityState.disabled).toBe(true);
  });
});

describe('abonar a capital', () => {
  it('con plan propone el que queda, lo manda con el abono y deja el capital nuevo', async () => {
    withPlan();
    await openLoan();
    await openMore('Abonar a capital');

    expect(await screen.findByRole('header', { name: 'Abonar a capital' })).toBeTruthy();
    await type('Monto del abono', '300.000');
    expect(await text('Todo va a capital. Máximo $ 666.660.')).toBeTruthy();
    expect(await text(/^Reemplaza las cuotas sin pagar\. Debes \$\s366\.660\./)).toBeTruthy();
    expect(valueOf('Cuotas')).toBe('22');
    expect(valueOf('Valor')).toBe('20.000');
    expect(valueOf('Primera fecha')).toBe('22/12/2026');
    expect(await text(/^Devuelves \$\s440\.000 más$/)).toBeTruthy();
    expect(await text(/^Hasta el 12 ene 2027 · \$\s73\.340 de intereses\.$/)).toBeTruthy();
    await pickMethod('Nequi');
    await press(/^Abonar \$\s300\.000$/);

    expect(await text(/^Abono de \$\s300\.000 guardado\. Capital que debes: \$\s366\.660\.$/)).toBeTruthy();
    const sent = posts('ln-1');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.key).toBeTruthy();
    expect(sent[0]?.body).toEqual({
      amount: 300000,
      paymentDate: '2026-12-24',
      paymentMethodId: 'pm-Nequi',
      plan: afterPrepayment,
    });
    expect(await screen.findByText(/^\$\s366\.660$/)).toBeTruthy();
  });

  it('sin plan solo manda el abono', async () => {
    withoutPlan();
    await openLoan();
    await openMore('Abonar a capital');

    await type('Monto del abono', '100.000');
    expect(screen.queryByText('Plan después del abono')).toBeNull();
    await pickMethod('Efectivo');
    await press(/^Abonar \$\s100\.000$/);

    expect(await text(/^Abono de \$\s100\.000 guardado\. Capital que debes: \$\s566\.660\.$/)).toBeTruthy();
    expect(posts('ln-1')[0]?.body).toEqual({ amount: 100000, paymentDate: '2026-12-24', paymentMethodId: 'pm-Efectivo' });
  });

  it('abonar todo el capital cierra el préstamo y no pide plan', async () => {
    withPlan();
    await openLoan();
    await openMore('Abonar a capital');

    await type('Monto del abono', '666.660');
    expect(await text(/^El capital queda en cero: el préstamo pasa a «Pagados» y no lleva plan\.$/)).toBeTruthy();
    expect(screen.queryByText('Plan después del abono')).toBeNull();
    await pickMethod('Efectivo');
    await press(/^Abonar \$\s666\.660$/);

    expect(await text(/^Abono de \$\s666\.660 guardado\. El préstamo quedó pagado\.$/)).toBeTruthy();
    expect(posts('ln-1')[0]?.body).not.toHaveProperty('plan');
  });

  it('propone el medio del último pago', async () => {
    withPlan();
    await openLoan();
    await openMore('Abonar a capital');

    expect(await screen.findByRole('button', { name: /^Medio de pago: Efectivo/ })).toBeTruthy();
  });

  it('no pasa del capital ni acepta fecha futura, sin mandar nada', async () => {
    withPlan();
    await openLoan();
    await openMore('Abonar a capital');

    await type('Monto del abono', '700.000');
    await type('Fecha', '25/12/2026');
    await press(/^Abonar \$\s700\.000$/);

    expect(await text(/^El abono supera el capital que debes: \$\s666\.660$/)).toBeTruthy();
    expect(await text('La fecha no puede ser futura.')).toBeTruthy();
    expect(posts('ln-1')).toHaveLength(0);
  });

  it('si el plan que queda no devuelve el capital, lo dice y no manda nada', async () => {
    withPlan();
    await openLoan();
    await openMore('Abonar a capital');

    await type('Monto del abono', '300.000');
    await type('Cuotas', '5');
    await pickMethod('Efectivo');
    await press(/^Abonar \$\s300\.000$/);

    expect(await text(/^Con estas cuotas devuelves menos/)).toBeTruthy();
    expect(posts('ln-1')).toHaveLength(0);
  });

  it('lleva la foto del recibo al abono ya guardado', async () => {
    withPlan();
    library.mockResolvedValue(picked('file:///recibo.jpg'));
    await openLoan();
    await openMore('Abonar a capital');

    await type('Monto del abono', '300.000');
    await pickMethod('Nequi');
    await press('Galería');
    expect(await screen.findByLabelText('Foto 1')).toBeTruthy();
    await press(/^Abonar \$\s300\.000$/);

    await waitFor(() => expect(api.loanReceiptRequests).toHaveLength(1));
    expect(api.loanReceiptRequests[0]?.path).toBe('payments/lp-21/receipts');
    expect(posts('ln-1')).toHaveLength(1);
  });

  it('un 422 del servidor se muestra y lo escrito sigue ahí', async () => {
    withPlan();
    api.loanRefusal = { status: 422, detail: 'El plan no alcanza para el capital que queda' };
    await openLoan();
    await openMore('Abonar a capital');

    await type('Monto del abono', '300.000');
    await pickMethod('Nequi');
    await press(/^Abonar \$\s300\.000$/);

    expect(await screen.findByText(/El plan no alcanza para el capital que queda/)).toBeTruthy();
    expect(valueOf('Monto del abono')).toBe('300.000');
  });
});

describe('registrar una rebaja', () => {
  it('con plan propone cuotas para lo que queda, manda motivo y plan, y la lista en Rebajas', async () => {
    withPlan();
    await openLoan();
    await openMore('Registrar rebaja');

    expect(await screen.findByRole('header', { name: 'Registrar rebaja' })).toBeTruthy();
    await type('Monto', '100.000');
    await type('Motivo', 'Me perdonó una parte por pagar puntual');
    expect(await text('Baja el capital. Máximo $ 666.660.')).toBeTruthy();
    expect(await text('No es un pago: no sale plata y no cuenta como ganancia.')).toBeTruthy();
    expect(await text(/^Plan después de la rebaja$/)).toBeTruthy();
    expect(valueOf('Cuotas')).toBe('34');
    expect(valueOf('Valor')).toBe('20.000');
    await press('Registrar rebaja');

    expect(await text(/^Rebaja de \$\s100\.000 guardada\. Capital que debes: \$\s566\.660\.$/)).toBeTruthy();
    expect(posts('ln-1')[0]?.body).toEqual({
      amount: 100000,
      discountDate: '2026-12-24',
      reason: 'Me perdonó una parte por pagar puntual',
      plan: { ...afterPrepayment, installments: 34 },
    });
    expect(await screen.findByRole('header', { name: 'Rebajas' })).toBeTruthy();
    expect(await text('Me perdonó una parte por pagar puntual')).toBeTruthy();
  });

  it('pide el motivo y no manda nada sin él', async () => {
    withPlan();
    await openLoan();
    await openMore('Registrar rebaja');

    await type('Monto', '100.000');
    await press('Registrar rebaja');

    expect(await text('Escribe el motivo de la rebaja.')).toBeTruthy();
    expect(posts('ln-1')).toHaveLength(0);
  });

  it('sin plan no pide plan', async () => {
    withoutPlan();
    await openLoan();
    await openMore('Registrar rebaja');

    await type('Monto', '50.000');
    await type('Motivo', 'Descuento por pronto pago');
    expect(screen.queryByText('Plan después de la rebaja')).toBeNull();
    await press('Registrar rebaja');

    expect(await text(/^Rebaja de \$\s50\.000 guardada\./)).toBeTruthy();
    expect(posts('ln-1')[0]?.body).toEqual({ amount: 50000, discountDate: '2026-12-24', reason: 'Descuento por pronto pago' });
  });
});

describe('borrar un abono', () => {
  it('lo corrige o lo borra desde su lápiz: el monto no se edita', async () => {
    withPrepayment();
    await openLoan();

    expect(await text(/^Abono a capital$/)).toBeTruthy();
    await press(/^Corregir abono del 24 dic 2026$/);

    expect(await screen.findByRole('header', { name: 'Corregir abono' })).toBeTruthy();
    expect(await text(/^El monto no se corrige: bórralo y anótalo otra vez\.$/)).toBeTruthy();
    expect(screen.queryByLabelText('Monto')).toBeNull();
  });

  it('si el plan anterior vuelve solo, confirma sin pedir plan y manda el borrado sin cuerpo', async () => {
    withPrepayment();
    await openLoan();
    await press(/^Corregir abono del 24 dic 2026$/);
    await press('Borrar abono');

    expect(await screen.findByRole('header', { name: '¿Borrar este abono?' })).toBeTruthy();
    expect(await text(/^Sus \$\s300\.000 vuelven a deberse\. Si cambió el plan, vuelve el anterior\./)).toBeTruthy();
    expect(screen.queryByLabelText('Cuotas')).toBeNull();
    await press('Borrar');

    expect(await text(/^Abono de \$\s300\.000 borrado\. Capital que debes: \$\s666\.660\.$/)).toBeTruthy();
    expect(deletions()).toHaveLength(1);
    expect(deletions()[0]?.body).toBeNull();
  });

  it('si hace falta un plan, lo pide con el vigente sobre el capital que vuelve y lo manda', async () => {
    withPrepayment({ deleteNeedsPlan: true });
    await openLoan();
    await press(/^Corregir abono del 24 dic 2026$/);
    await press('Borrar abono');

    expect(await screen.findByRole('header', { name: '¿Borrar este abono?' })).toBeTruthy();
    expect(await text(/^El plan anterior ya no sirve/)).toBeTruthy();
    expect(valueOf('Cuotas')).toBe('41');
    await type('Cuotas', '40');
    await press('Borrar');

    expect(await text(/^Abono de \$\s300\.000 borrado\. Capital que debes: \$\s666\.660\.$/)).toBeTruthy();
    expect(deletions()[0]?.body).toEqual({ plan: { ...afterPrepayment, installments: 40 } });
  });

  it('si el abono se hizo sin plan, avisa que se quita el que se definió después', async () => {
    withPrepayment({ deleteRemovesPlan: true });
    await openLoan();
    await press(/^Corregir abono del 24 dic 2026$/);
    await press('Borrar abono');

    expect(await text(/se quita el plan que definiste después, porque antes no tenías plan\./)).toBeTruthy();
    await press('Borrar');

    expect(await text(/^Abono de \$\s300\.000 borrado\./)).toBeTruthy();
    expect(deletions()[0]?.body).toBeNull();
  });

  it('un pago que no es abono se borra como siempre', async () => {
    withPlan();
    await openLoan();

    await press(/^Corregir pago del 21 dic 2026$/);
    await press('Borrar pago');
    await press('Borrar');

    await waitFor(() => expect(deletions()).toHaveLength(1));
    expect(deletions()[0]?.body).toBeNull();
  });
});

describe('borrar una rebaja', () => {
  function withDiscount(fields = {}) {
    withPlan({ discounted: 100000, outstanding: 566660, planCapital: 566660, plan: planFor({ ...afterPrepayment, installments: 34 }, 566660) });
    api.loanDiscounts.set('ln-1', [
      {
        id: 'ld-1',
        discountDate: '2026-12-24',
        amount: 100000,
        reason: 'Me perdonó una parte por pagar puntual',
        deleteNeedsPlan: false,
        deleteRemovesPlan: false,
        createdBy: { id: 'u1', name: 'Ana Propietaria' },
        createdAt: '2026-12-24T15:00:00.000Z',
        ...fields,
      },
    ]);
  }

  it('la borra desde la tarjeta y el capital vuelve a deberse', async () => {
    withDiscount();
    await openLoan();

    expect(await text('Me perdonó una parte por pagar puntual')).toBeTruthy();
    await press(/^Borrar la rebaja del 24 dic 2026$/);
    expect(await screen.findByRole('header', { name: '¿Borrar esta rebaja?' })).toBeTruthy();
    await press('Borrar');

    expect(await text(/^Rebaja de \$\s100\.000 borrada\. Capital que debes: \$\s666\.660\.$/)).toBeTruthy();
    expect(deletions()[0]?.body).toBeNull();
    expect(api.loanDiscounts.get('ln-1')).toEqual([]);
  });

  it('si hace falta un plan, lo pide y lo manda', async () => {
    withDiscount({ deleteNeedsPlan: true });
    await openLoan();

    await press(/^Borrar la rebaja del 24 dic 2026$/);
    expect(await text(/^El plan anterior ya no sirve/)).toBeTruthy();
    await press('Borrar');

    expect(await text(/^Rebaja de \$\s100\.000 borrada\./)).toBeTruthy();
    expect(deletions()[0]?.body).toMatchObject({ plan: { frequency: 'DAILY', firstDate: '2026-12-22' } });
  });

  it('sin plan que escribir, un plan inválido no se manda', async () => {
    withDiscount({ deleteNeedsPlan: true });
    await openLoan();

    await press(/^Borrar la rebaja del 24 dic 2026$/);
    await type('Cuotas', '');
    await press('Borrar');

    expect(await text('Escribe el número de cuotas.')).toBeTruthy();
    expect(deletions()).toHaveLength(0);
  });
});
