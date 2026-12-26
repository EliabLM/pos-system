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
jest.mock('../purchases/zoomable-image', () => {
  const { Image } = jest.requireActual<typeof import('expo-image')>('expo-image');
  return {
    ZoomableImage: ({ source, label }: { source: import('expo-image').ImageSource; label: string }) => (
      <Image accessibilityLabel={label} source={source} />
    ),
  };
});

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

function lender(fields = {}) {
  api.loans = [
    loan('ln-1', {
      lender: 'Don Efraín Rojas',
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

const altamarPlan = {
  kind: 'INTEREST_ONLY' as const,
  frequency: 'MONTHLY' as const,
  installmentAmount: 300000,
  firstDate: '2026-12-05',
  finalDate: '2027-06-05',
  monthlyRate: null,
};

function altamar() {
  const standing = { paid: 300000, interestPaid: 300000, outstanding: 10000000 };
  api.loans = [
    loan('ln-3', {
      lender: 'Inversiones Altamar',
      principal: 10000000,
      outstanding: 10000000,
      interestPaid: 300000,
      canDelete: false,
      plan: planFor(altamarPlan, 10000000, standing),
    }),
  ];
  api.loanPayments.set('ln-3', [paymentOf('lp-1', { paymentDate: '2026-12-05', amount: 300000, interest: 300000, capital: 0 })]);
}

async function openLoan(id = 'ln-1', name = 'Don Efraín Rojas') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/loans/${id}` });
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
  for (const mock of [library, cameraPermission]) mock.mockReset();
  cameraPermission.mockResolvedValue({ granted: true } as unknown as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>);
  clearNotice();
  api = fakeApi();
  api.paymentMethods = [
    paymentMethod('Efectivo', 'CASH'),
    paymentMethod('Transferencia', 'TRANSFER'),
    paymentMethod('Crédito', 'CREDIT'),
  ];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

async function openNew() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/loans/new' });
  await text('Solo tú lo ves. No toca la caja ni el turno.');
}

const submitNew = async () => fireEvent.press((await screen.findAllByRole('button', { name: 'Registrar préstamo' })).at(-1)!);

describe('registrar con plan de cuotas', () => {
  it('B: cuotas diarias con tasa del 10 % proponen 20.000, muestran el total y mandan el plan', async () => {
    await openNew();
    await type('¿Quién te prestó?', 'Don Efraín Rojas');
    await type('Capital', '1.000.000');
    await pickMethod('Efectivo');
    await radio('Cuotas iguales');
    await radio('Diaria');
    expect(valueOf('Primera fecha')).toBe('25/12/2026');
    await type('Cuotas', '60');
    await type('Tasa mensual', '10');

    expect(valueOf('Valor de la cuota')).toBe('20.000');
    expect(await text('Devuelves $ 1.200.000')).toBeTruthy();
    expect(screen.getByText(/^\$\s200\.000 de intereses · 60 cuotas de \$\s20\.000, hasta el 22 feb 2027\./)).toBeTruthy();
    expect(screen.getByText('Calculada con la tasa: $ 1.000.000 × 10 % × 1 día / 30 + capital. Puedes cambiarla.'.replace(/ /g, '\u00a0'), { exact: false })).toBeTruthy();
    await submitNew();

    await waitFor(() => expect(api.loanRequests).toHaveLength(1));
    expect(api.loanRequests[0]?.body.plan).toEqual({
      frequency: 'DAILY',
      installments: 60,
      installmentAmount: 20000,
      firstDate: '2026-12-25',
      monthlyRate: 10,
    });
    expect(await text('Préstamo registrado')).toBeTruthy();
  });

  it('una cuota escrita a mano manda sobre la tasa y la ayuda ofrece volver a la calculada', async () => {
    await openNew();
    await type('Capital', '1.000.000');
    await radio('Cuotas iguales');
    await radio('Diaria');
    await type('Cuotas', '60');
    await type('Tasa mensual', '10');
    await type('Valor de la cuota', '21.000');

    expect(screen.getByText(/^La escribiste a mano\. Con la tasa sería \$\s20\.000\./)).toBeTruthy();
    await press('Usar la tasa');

    expect(valueOf('Valor de la cuota')).toBe('20.000');
  });

  it('C: solo intereses con fecha final muestra 11.800.000 y manda kind y finalDate', async () => {
    await openNew();
    await type('¿Quién te prestó?', 'Inversiones Altamar');
    await type('Capital', '10.000.000');
    await pickMethod('Efectivo');
    await radio('Solo intereses');
    await type('Intereses por cuota', '300.000');
    await type('Primera fecha', '05/01/2027');
    await type('Fecha final', '05/06/2027');

    expect(await text('Devuelves $ 11.800.000')).toBeTruthy();
    expect(screen.getByText(/^\$\s1\.800\.000 de intereses en 6 cuotas de \$\s300\.000\. La del 5 jun 2027 trae también el capital: \$\s10\.300\.000\./)).toBeTruthy();
    await submitNew();

    await waitFor(() => expect(api.loanRequests).toHaveLength(1));
    expect(api.loanRequests[0]?.body.plan).toEqual({
      kind: 'INTEREST_ONLY',
      frequency: 'MONTHLY',
      installmentAmount: 300000,
      firstDate: '2027-01-05',
      finalDate: '2027-06-05',
      monthlyRate: null,
    });
  });

  it('A: banco a 12 cuotas mensuales sin tasa muestra 833.333 de capital y 166.667 de intereses por cuota', async () => {
    await openNew();
    await type('Capital', '10.000.000');
    await radio('Cuotas iguales');
    await type('Cuotas', '12');
    await type('Valor de la cuota', '1.000.000');

    expect(await text('Devuelves $ 12.000.000')).toBeTruthy();
    expect(screen.getByText(/Por cuota: \$\s833\.333 de capital y \$\s166\.667 de intereses\./)).toBeTruthy();
  });

  it('si con esas cuotas devuelves menos que el capital lo dice y no guarda', async () => {
    await openNew();
    await type('¿Quién te prestó?', 'Banco');
    await type('Capital', '10.000.000');
    await pickMethod('Efectivo');
    await radio('Cuotas iguales');
    await type('Cuotas', '12');
    await type('Valor de la cuota', '800.000');

    expect(await text(/^Es menos que el capital de \$\s10\.000\.000/)).toBeTruthy();
    await submitNew();

    expect(await text('Con estas cuotas devuelves menos que el capital.')).toBeTruthy();
    expect(api.loanRequests).toEqual([]);
  });

  it('sin plan no manda plan', async () => {
    await openNew();
    await type('¿Quién te prestó?', 'Marta');
    await type('Capital', '1.500.000');
    await pickMethod('Efectivo');
    await submitNew();

    await waitFor(() => expect(api.loanRequests).toHaveLength(1));
    expect(api.loanRequests[0]?.body).not.toHaveProperty('plan');
  });
});

describe('detalle con plan', () => {
  it('muestra capital, lo que falta con intereses, lo vencido, la de hoy y cada cuota pagada, vencida o por venir', async () => {
    lender();
    await openLoan();

    expect(await text(/^\$\s1\.000\.000 al 10 % mensual · desde el 1 dic$/)).toBeTruthy();
    expect(screen.getByText(/^\$\s666\.660$/)).toBeTruthy();
    expect(screen.getByText(/^Falta con intereses: \$\s800\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Vencido \$\s40\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Hoy · \$\s20\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Diarias de \$\s20\.000 hasta el 30 ene 2027\. Cada una: \$\s16\.667 \+ \$\s3\.333\.$/)).toBeTruthy();
    expect(screen.getByLabelText(/^21 dic, \$\s20\.000, Pagada$/)).toBeTruthy();
    expect(screen.getByText('Venció hace 2 días')).toBeTruthy();
    expect(screen.getByText('Venció ayer')).toBeTruthy();
    expect(screen.getAllByText('Pagada')).toHaveLength(1);
    expect(screen.getAllByText('Vencida')).toHaveLength(2);
    expect(screen.getByText('Hoy')).toBeTruthy();
    expect(screen.getByText('Por venir')).toBeTruthy();
    expect(screen.queryByText(/nunca sale vencido/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver las 60 cuotas' })).toBeTruthy();
  });

  it('al día, dice cuál es la próxima', async () => {
    altamar();
    await openLoan('ln-3', 'Inversiones Altamar');

    expect(await text(/^Solo intereses · \$\s300\.000 el 5 de cada mes$/)).toBeTruthy();
    expect(screen.getByText(/^Falta con intereses: \$\s11\.800\.000$/)).toBeTruthy();
    expect(screen.getByText('Al día')).toBeTruthy();
    expect(screen.getByText(/^Próxima: 5 ene 2027 · \$\s300\.000$/)).toBeTruthy();
    expect(screen.getAllByText('Solo intereses').length).toBeGreaterThan(0);
  });

  it('solo intereses: la última cuota trae el capital y las del medio se resumen', async () => {
    altamar();
    await openLoan('ln-3', 'Inversiones Altamar');

    expect(await text('Última: capital completo + intereses')).toBeTruthy();
    expect(screen.getByLabelText(/^5 jun 2027, \$\s10\.300\.000, Por venir$/)).toBeTruthy();
    expect(screen.getByText('… 3 cuotas más')).toBeTruthy();
  });

  it('con 400 cuotas se mueve bien: la lista completa pinta solo las que se ven', async () => {
    api.loans = [
      loan('ln-1', {
        lender: 'Don Efraín Rojas',
        principal: 1000000,
        plan: planFor({ frequency: 'DAILY', installments: 400, installmentAmount: 2500, firstDate: '2026-12-25', monthlyRate: null }, 1000000),
      }),
    ];
    await openLoan();

    await press('Ver las 400 cuotas');

    expect(await screen.findByRole('header', { name: 'Las 400 cuotas' })).toBeTruthy();
    expect(screen.getAllByLabelText(/^25 dic, \$\s2\.500, Por venir$/).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(/^28 ene 2028, /)).toBeNull();
    await press('Cerrar');
    expect(screen.queryByRole('header', { name: 'Las 400 cuotas' })).toBeNull();
  });

  it('sin plan explica que nunca sale vencido y ofrece definirlo', async () => {
    api.loans = [loan('ln-1', { lender: 'Don Efraín Rojas' })];
    await openLoan();

    expect(await text('Sin plan de cuotas: pagas cuando puedas y nunca sale vencido.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Definir plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar pago' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pagar cuota' })).toBeNull();
  });
});

describe('definir, corregir y quitar el plan', () => {
  it('define el plan de un préstamo que no lo tenía y el detalle pasa a mostrarlo', async () => {
    api.loans = [loan('ln-1', { lender: 'Banco Monteverde', principal: 10000000, outstanding: 10000000 })];
    await openLoan('ln-1', 'Banco Monteverde');

    await press('Definir plan');
    expect(await screen.findByRole('header', { name: 'Definir plan de cuotas' })).toBeTruthy();
    await type('Cuotas', '12');
    await type('Valor de la cuota', '1.000.000');
    expect(screen.getByText('Devuelves $ 12.000.000'.replace(/ /g, '\u00a0'), { exact: false })).toBeTruthy();
    await press('Guardar plan');

    expect(await text('Plan de cuotas guardado')).toBeTruthy();
    expect(api.loanPlanRequests).toEqual([
      {
        method: 'POST',
        id: 'ln-1',
        body: { frequency: 'MONTHLY', installments: 12, installmentAmount: 1000000, firstDate: '2027-01-01', monthlyRate: null },
      },
    ]);
    expect(await text(/^Mensuales de \$\s1\.000\.000 hasta el 1 dic 2027\. Cada una: \$\s833\.333 \+ \$\s166\.667\.$/)).toBeTruthy();
  });

  it('corregir abre el plan vigente, manda el cambio y conserva los pagos', async () => {
    lender();
    await openLoan();

    await press('Corregir plan');
    expect(await screen.findByRole('header', { name: 'Corregir plan' })).toBeTruthy();
    expect(valueOf('Valor de la cuota')).toBe('20.000');
    expect(valueOf('Cuotas')).toBe('60');
    await type('Valor de la cuota', '21.000');
    await press('Guardar plan');

    expect(await text('Plan corregido. Tus pagos siguen ahí.')).toBeTruthy();
    expect(api.loanPlanRequests[0]?.body).toMatchObject({ frequency: 'DAILY', installments: 60, installmentAmount: 21000, firstDate: '2026-12-02' });
    expect(api.loanPayments.get('ln-1')).toHaveLength(20);
  });

  it('quitar el plan deja el préstamo sin cuotas y nunca vencido', async () => {
    lender();
    await openLoan();

    await press('Corregir plan');
    await press('Quitar plan');

    expect(await text('Plan quitado. Tus pagos siguen ahí y el préstamo nunca sale vencido.')).toBeTruthy();
    expect(api.loanPlanRequests).toEqual([{ method: 'DELETE', id: 'ln-1', body: null }]);
    expect(await text('Sin plan de cuotas: pagas cuando puedas y nunca sale vencido.')).toBeTruthy();
  });

  it('un plan que la API rechaza no se pierde y muestra el motivo', async () => {
    lender();
    await openLoan();
    await press('Corregir plan');
    api.loanRefusal = { status: 422, detail: 'Con estas cuotas devuelves menos que el capital' };

    await press('Guardar plan');

    expect(await text('Con estas cuotas devuelves menos que el capital')).toBeTruthy();
    expect(valueOf('Valor de la cuota')).toBe('20.000');
  });
});

describe('Pagar cuota', () => {
  it('abre todo lleno: la cuota más vieja sin pagar, capital e intereses propuestos, la fecha de hoy y el medio del último pago', async () => {
    lender();
    await openLoan();

    await press('Pagar cuota');

    expect(await screen.findByRole('header', { name: 'Pagar cuota' })).toBeTruthy();
    expect(valueOf('Monto')).toBe('20.000');
    expect(valueOf('Capital')).toBe('16.667');
    expect(valueOf('Intereses y otros cobros')).toBe('3.333');
    expect(valueOf('Fecha')).toBe('24/12/2026');
    expect(await screen.findByRole('button', { name: 'Medio de pago: Efectivo' })).toBeTruthy();
    expect(screen.getByText('22 dic · la más vieja sin pagar')).toBeTruthy();
    expect(screen.getByText('Propuesto según el plan.')).toBeTruthy();
  });

  it('se confirma en un paso con la foto del recibo y baja el capital', async () => {
    library.mockResolvedValue(picked('file:///recibo-1.jpg'));
    lender();
    await openLoan();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });
    await press('Galería');
    expect(await text('1 de 3')).toBeTruthy();

    await press(/^Pagar \$\s20\.000$/);

    expect(await text(/^Pago de \$\s20\.000 guardado\. Capital que debes: \$\s649\.993\.$/)).toBeTruthy();
    const sent = api.loanPaymentRequests.filter((request) => request.method === 'POST');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.key).toBeTruthy();
    expect(sent[0]?.body).toEqual({
      amount: 20000,
      interest: 3333,
      paymentDate: '2026-12-24',
      paymentMethodId: 'pm-Efectivo',
      notes: null,
    });
    expect(api.loanReceiptRequests).toEqual([
      { method: 'POST', path: 'payments/lp-21/receipts', body: { key: 'o1/payment-receipts/soporte-1.webp' } },
    ]);
  });

  it('varias cuotas juntas cubren primero la más vieja y quedas al día', async () => {
    lender();
    await openLoan();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    await type('Monto', '60.000');

    expect(valueOf('Capital')).toBe('50.001');
    expect(valueOf('Intereses y otros cobros')).toBe('9.999');
    expect(await text('22 dic · vencida')).toBeTruthy();
    expect(screen.getByText('23 dic · vencida')).toBeTruthy();
    expect(screen.getByText('24 dic · hoy')).toBeTruthy();
    expect(screen.getByText('Quedas al día.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Pagar \$\s60\.000$/ })).toBeTruthy();
  });

  it('menos de una cuota: lo que falta sigue pendiente', async () => {
    lender();
    await openLoan();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    await type('Monto', '10.000');

    expect(valueOf('Capital')).toBe('8.334');
    expect(valueOf('Intereses y otros cobros')).toBe('1.666');
    expect(await text('22 dic · la mitad')).toBeTruthy();
    expect(screen.getByText(/^Quedan \$\s10\.000 pendientes de esa cuota; sigue vencida\.$/)).toBeTruthy();
  });

  it('deja cambiar los intereses según el extracto y el capital sigue al monto', async () => {
    lender();
    await openLoan();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    await type('Intereses y otros cobros', '5.000');

    expect(valueOf('Capital')).toBe('15.000');
    await press(/^Pagar \$\s20\.000$/);
    await waitFor(() => expect(api.loanPaymentRequests.filter((request) => request.method === 'POST')).toHaveLength(1));
    expect(api.loanPaymentRequests.find((request) => request.method === 'POST')?.body).toMatchObject({ amount: 20000, interest: 5000 });
  });

  it('un monto mayor que lo que falta no pasa del capital: lo de más son intereses y otros cobros', async () => {
    lender();
    await openLoan();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    await type('Monto', '900.000');

    expect(valueOf('Capital')).toBe('666.660');
    expect(valueOf('Intereses y otros cobros')).toBe('233.340');
    expect(screen.queryByText(/^No puede pasar/)).toBeNull();
    await type('Intereses y otros cobros', '100.000');
    await press(/^Pagar \$\s900\.000$/);

    expect(await text(/^La parte de capital no puede pasar del capital que debes: \$\s666\.660$/)).toBeTruthy();
    expect(api.loanPaymentRequests).toEqual([]);
  });

  it('en la última cuota se puede pagar lo que falta más la mora', async () => {
    api.loans = [
      loan('ln-1', {
        lender: 'Don Efraín Rojas',
        principal: 18000,
        outstanding: 9000,
        capitalPaid: 9000,
        interestPaid: 1000,
        canDelete: false,
        plan: planFor({ frequency: 'DAILY', installments: 2, installmentAmount: 10000, firstDate: '2026-12-23', monthlyRate: null }, 18000, {
          paid: 10000,
          interestPaid: 1000,
          outstanding: 9000,
        }),
      }),
    ];
    api.loanPayments.set('ln-1', [paymentOf('lp-1', { paymentDate: '2026-12-23', amount: 10000, interest: 1000, capital: 9000 })]);
    await openLoan();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    expect(valueOf('Monto')).toBe('10.000');
    await type('Monto', '10.500');

    expect(valueOf('Capital')).toBe('9.000');
    expect(valueOf('Intereses y otros cobros')).toBe('1.500');
    expect(screen.getByText('El préstamo queda pagado.')).toBeTruthy();
    await press(/^Pagar \$\s10\.500$/);

    expect(await text(/^Pago de \$\s10\.500 guardado\. El préstamo quedó pagado\.$/)).toBeTruthy();
    expect(api.loanPaymentRequests.find((request) => request.method === 'POST')?.body).toMatchObject({ amount: 10500, interest: 1500 });
  });

  it('solo intereses: propone solo intereses y, en la última, todo el capital', async () => {
    altamar();
    await openLoan('ln-3', 'Inversiones Altamar');
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    expect(valueOf('Monto')).toBe('300.000');
    expect(valueOf('Capital')).toBe('0');
    expect(valueOf('Intereses y otros cobros')).toBe('300.000');
    expect(screen.getByText('5 ene 2027 · por venir')).toBeTruthy();
  });

  it('un préstamo con plan sin cuotas por pagar usa Registrar pago', async () => {
    api.loans = [
      loan('ln-1', {
        lender: 'Don Efraín Rojas',
        principal: 20000,
        outstanding: 3000,
        capitalPaid: 17000,
        plan: planFor({ frequency: 'DAILY', installments: 1, installmentAmount: 20000, firstDate: '2026-12-02', monthlyRate: null }, 20000, {
          paid: 20000,
          interestPaid: 3000,
          outstanding: 3000,
        }),
      }),
    ];
    api.loanPayments.set('ln-1', [paymentOf('lp-1', { amount: 20000, interest: 3000, capital: 17000 })]);
    await openLoan();

    expect(await screen.findByRole('button', { name: 'Registrar pago' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pagar cuota' })).toBeNull();
  });
});

describe('después de un abono a capital', () => {
  function withPrepayment() {
    api.loans = [
      loan('ln-1', {
        lender: 'Don Efraín Rojas',
        principal: 1000000,
        outstanding: 600000,
        capitalPaid: 400000,
        planCapital: 600000,
        canDelete: false,
        plan: planFor({ frequency: 'DAILY', installments: 30, installmentAmount: 22000, firstDate: '2026-12-30', monthlyRate: null }, 600000),
      }),
    ];
    api.loanPayments.set('ln-1', [
      paymentOf('lp-1', { kind: 'PREPAYMENT', paymentDate: '2026-12-20', amount: 400000, interest: 0, capital: 400000 }),
    ]);
  }

  it('el encabezado y Pagar cuota usan el capital del plan, no lo prestado', async () => {
    withPrepayment();
    await openLoan();

    expect(await text(/^\$\s600\.000 · desde el 1 dic$/)).toBeTruthy();
    expect(screen.getByText(/^Falta con intereses: \$\s660\.000$/)).toBeTruthy();
    expect(screen.getByText(/^Diarias de \$\s22\.000 hasta el 28 ene 2027\. Cada una: \$\s20\.000 \+ \$\s2\.000\.$/)).toBeTruthy();
    await press('Pagar cuota');
    await screen.findByRole('header', { name: 'Pagar cuota' });

    expect(valueOf('Monto')).toBe('22.000');
    expect(valueOf('Capital')).toBe('20.000');
    expect(valueOf('Intereses y otros cobros')).toBe('2.000');
  });

  it('corregir el plan lo arma sobre el capital del plan', async () => {
    withPrepayment();
    await openLoan();

    await press('Corregir plan');
    await screen.findByRole('header', { name: 'Corregir plan' });

    expect(valueOf('Cuotas')).toBe('30');
    expect(await text('Devuelves $ 660.000'.replace(/ /g, '\u00a0'))).toBeTruthy();
    await type('Valor de la cuota', '19.000');
    expect(await text(/^Es menos que el capital de \$\s600\.000/)).toBeTruthy();
  });
});

describe('el capital cambia el plan propuesto', () => {
  it('al cambiar el capital se recalcula la cuota de la tasa, con cuotas iguales y con solo intereses', async () => {
    await openNew();
    await type('Capital', '1.000.000');
    await radio('Cuotas iguales');
    await radio('Diaria');
    await type('Cuotas', '60');
    await type('Tasa mensual', '10');
    expect(valueOf('Valor de la cuota')).toBe('20.000');

    await type('Capital', '500.000');

    expect(valueOf('Valor de la cuota')).toBe('10.000');
    expect(await text('Devuelves $ 600.000'.replace(/ /g, '\u00a0'))).toBeTruthy();

    await radio('Solo intereses');
    await radio('Mensual');
    await type('Tasa mensual (opcional)', '3');
    expect(valueOf('Intereses por cuota')).toBe('15.000');
    await type('Capital', '1.000.000');
    expect(valueOf('Intereses por cuota')).toBe('30.000');
  });

  it('una cuota escrita a mano no se toca al cambiar el capital', async () => {
    await openNew();
    await type('Capital', '1.000.000');
    await radio('Cuotas iguales');
    await type('Cuotas', '12');
    await type('Valor de la cuota', '90.000');

    await type('Capital', '800.000');

    expect(valueOf('Valor de la cuota')).toBe('90.000');
  });
});
