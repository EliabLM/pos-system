import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { dayKey } from '@/features/audit/format';
import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { fakeApi, loan, ME, PASSWORD, paymentMethod, planFor } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const today = () => dayKey(new Date());
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const tap = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const radio = (name: string | RegExp) => fireEvent.press(screen.getByRole('radio', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const text = (value: string | RegExp) => screen.findByText(value);

async function openMore() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
}

async function openLoans() {
  await openMore();
  await tap(/^Préstamos, /);
}

const efrain = (fields = {}) => loan('ln-1', { notes: 'Para mercancía', ...fields });
const marta = () =>
  loan('ln-2', {
    lender: 'Marta Cárdenas',
    principal: 1500000,
    outstanding: 1500000,
    disbursement: null,
  });
const altamar = (fields = {}) =>
  loan('ln-3', { lender: 'Inversiones Altamar', principal: 10000000, outstanding: 10000000, ...fields });
const monteverde = (fields = {}) =>
  loan('ln-4', {
    lender: 'Financiera Monteverde',
    principal: 10000000,
    outstanding: 5833335,
    capitalPaid: 4166665,
    canDelete: false,
    ...fields,
  });
const nuevaEra = () =>
  loan('ln-5', {
    lender: 'Crédito Nueva Era',
    principal: 3000000,
    outstanding: 0,
    capitalPaid: 3000000,
    status: 'PAID',
    loanDate: '2026-11-30',
    canDelete: false,
  });

beforeEach(async () => {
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

describe('Préstamos en la app: quién los ve', () => {
  it('el propietario los abre desde Más, en Tu negocio', async () => {
    await openLoans();

    expect(await text('Todavía no tienes préstamos')).toBeTruthy();
  });

  it('el administrador no ve Préstamos en Más', async () => {
    api.role = 'ADMIN';

    await openMore();

    expect(await screen.findByRole('button', { name: /^Mi perfil/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Préstamos, / })).toBeNull();
  });

  it.each(['/loans', '/loans/new', '/loans/ln-1', '/loans/edit/ln-1'])(
    'el administrador que llega a %s no ve nada ni pide préstamos',
    async (initialUrl) => {
      api.role = 'ADMIN';
      await signIn(ME.user.email, PASSWORD);

      await renderRouter('./src/app', { initialUrl });

      await waitFor(() =>
        expect(screen.queryByRole('button', { name: /^Registrar préstamo|^Guardar|^Borrar/ })).toBeNull(),
      );
      expect(api.requests.filter((request) => request.includes('/api/v1/loans'))).toEqual([]);
    },
  );
});

const dailyPlan = (fields = {}) => ({
  ...planFor({ frequency: 'DAILY', installments: 60, installmentAmount: 20000, firstDate: '2026-12-01' }, 1000000),
  ...fields,
});
const efrainDebe = () =>
  efrain({
    outstanding: 666660,
    plan: dailyPlan({ overdue: 40000, nextDue: { number: 26, dueDate: today(), pending: 20000 } }),
  });
const monteverdeConPlan = () =>
  monteverde({
    plan: {
      ...planFor({ frequency: 'MONTHLY', installments: 12, installmentAmount: 1000000, firstDate: '2027-01-15' }, 10000000),
      overdue: 0,
      nextDue: { number: 6, dueDate: '2027-01-15', pending: 1000000 },
    },
  });
const altamarSoloIntereses = () =>
  altamar({
    plan: {
      ...planFor(
        { kind: 'INTEREST_ONLY', frequency: 'MONTHLY', installmentAmount: 300000, firstDate: '2027-01-05', finalDate: '2027-12-05' },
        10000000,
      ),
      overdue: 0,
      nextDue: { number: 1, dueDate: '2027-01-05', pending: 300000 },
    },
  });
const resumenDelDiseno = {
  overdue: { amount: 40000, count: 2, lines: [] },
  today: { amount: 20000, count: 1 },
  upcoming: { from: dayKey(new Date()), to: dayKey(new Date()), amount: 160000, count: 8, lines: [] },
};

describe('lista de préstamos: vencido, próximos y próxima cuota', () => {
  it('arriba muestra el capital, lo vencido y los próximos 7 días tal como los manda la API', async () => {
    api.loans = [efrainDebe(), monteverdeConPlan(), altamarSoloIntereses(), marta()];
    api.loansSummary = resumenDelDiseno;

    await openLoans();

    expect(await text('Capital que debes')).toBeTruthy();
    expect(screen.getByText('$ 17.999.995')).toBeTruthy();
    expect(screen.getByText('4 préstamos abiertos')).toBeTruthy();
    expect(screen.getByText('Vencido')).toBeTruthy();
    expect(screen.getAllByText('$ 40.000').length).toBeGreaterThan(0);
    expect(screen.getByText('2 cuotas')).toBeTruthy();
    expect(screen.getByText('Próximos 7 días')).toBeTruthy();
    expect(screen.getByText('$ 160.000')).toBeTruthy();
    expect(screen.getByText('8 cuotas, hoy incluida')).toBeTruthy();
  });

  it('una sola cuota vencida y ninguna hoy se dicen en singular y sin hoy incluida', async () => {
    api.loans = [efrainDebe()];
    api.loansSummary = {
      overdue: { amount: 20000, count: 1, lines: [] },
      today: { amount: 0, count: 0 },
      upcoming: { from: dayKey(new Date()), to: dayKey(new Date()), amount: 20000, count: 1, lines: [] },
    };

    await openLoans();

    expect(await screen.findAllByText('1 cuota')).toHaveLength(2);
    expect(screen.queryByText(/hoy incluida/)).toBeNull();
  });

  it('sin nada vencido ni por venir lo dice', async () => {
    api.loans = [monteverdeConPlan()];

    await openLoans();

    expect(await text('Nada vencido')).toBeTruthy();
    expect(screen.getByText('Ninguna cuota')).toBeTruthy();
  });

  it('cada préstamo con plan muestra su próxima cuota y el vencido, y ya no dice Sin plan', async () => {
    api.loans = [marta(), monteverdeConPlan(), efrainDebe(), altamarSoloIntereses()];
    api.loansSummary = resumenDelDiseno;

    await openLoans();

    expect(
      await screen.findByRole('button', {
        name: 'Don Efraín Rojas, $ 666.660, Próxima: Hoy · $ 20.000, Vencido $ 40.000',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Próxima: Hoy · $ 20.000')).toBeTruthy();
    expect(screen.getByText('Vencido $ 40.000')).toBeTruthy();
    expect(screen.getByText('Próxima: 15 ene 2027 · $ 1.000.000')).toBeTruthy();
    expect(screen.getByText('Próxima: 5 ene 2027 · $ 300.000')).toBeTruthy();
    expect(screen.getAllByText('Sin plan')).toHaveLength(1);
  });

  it('un préstamo sin plan no habla de cuotas y no entra en lo vencido', async () => {
    api.loans = [marta()];

    await openLoans();

    expect(await text('Sin plan · nunca sale vencido')).toBeTruthy();
    expect(screen.getByText('Sin plan')).toBeTruthy();
    expect(screen.queryByText(/Próxima/)).toBeNull();
    expect(screen.queryByText('Próximos 7 días')).toBeNull();
    expect(screen.queryByText('Vencido')).toBeNull();
  });

  it('pone primero a quien tiene algo vencido, en el orden que manda la API', async () => {
    api.loans = [marta(), monteverdeConPlan(), efrainDebe()];

    await openLoans();

    await screen.findByText('Lo que debes');
    const names = screen
      .getAllByRole('button')
      .map((button) => button.props.accessibilityLabel as string | undefined)
      .filter((label): label is string => !!label && /^(Don|Financiera|Marta)/.test(label))
      .map((label) => label.split(',')[0]);
    expect(names).toEqual(['Don Efraín Rojas', 'Marta Cárdenas', 'Financiera Monteverde']);
  });

  it('un plan que ya no tiene cuotas por venir no inventa una fecha', async () => {
    api.loans = [efrain({ outstanding: 500000, plan: dailyPlan({ overdue: 500000, nextDue: null }) })];

    await openLoans();

    expect(await text('Sin cuotas por venir')).toBeTruthy();
    expect(screen.getByText('Vencido $ 500.000')).toBeTruthy();
    expect(screen.queryByText('Sin plan')).toBeNull();
  });

  it('los pagados siguen aparte, sin próxima cuota ni Sin plan', async () => {
    api.loans = [monteverdeConPlan(), nuevaEra()];

    await openLoans();

    expect(await screen.findByRole('header', { name: 'Pagados' })).toBeTruthy();
    expect(screen.queryAllByText('Sin plan')).toHaveLength(0);
    expect(screen.getAllByText(/^Próxima:/)).toHaveLength(1);
  });
});

describe('lista de préstamos', () => {
  it('sin préstamos explica para qué sirve y ofrece registrar', async () => {
    await openLoans();

    expect(await text(/^Anota la plata que te prestó un banco, un familiar o un prestamista/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar préstamo' })).toBeTruthy();
  });

  it('muestra el capital de la API, cuántos hay abiertos, cada préstamo y los pagados aparte', async () => {
    api.loans = [marta(), altamar(), monteverde(), nuevaEra()];

    await openLoans();

    expect(await text('Capital que debes')).toBeTruthy();
    expect(screen.getByText('$ 17.333.335')).toBeTruthy();
    expect(screen.getByText('3 préstamos abiertos')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Lo que debes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Marta Cárdenas, $ 1.500.000, Sin plan · nunca sale vencido' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Financiera Monteverde, \$ 5\.833\.335/ })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Pagados' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Crédito Nueva Era, Pagado, Prestó \$ 3\.000\.000 · 30 nov 2026/ })).toBeTruthy();
  });

  it('un solo préstamo abierto lo dice en singular', async () => {
    api.loans = [marta()];

    await openLoans();

    expect(await text('1 préstamo abierto')).toBeTruthy();
  });

  it('sin red avisa y deja reintentar', async () => {
    api.offlinePaths.add('/api/v1/loans');
    await openLoans();

    expect(await screen.findByText(/^No se pudieron cargar los préstamos\./, {}, { timeout: 5000 })).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await text('Todavía no tienes préstamos')).toBeTruthy();
  });
});

async function openNewLoan() {
  await openLoans();
  await tap('Registrar préstamo');
  await text('Solo tú lo ves. No toca la caja ni el turno.');
}

const submitNew = () => fireEvent.press(screen.getAllByRole('button', { name: 'Registrar préstamo' }).at(-1)!);

async function fillBasics({ lender = 'Don Efraín Rojas', principal = '1.000.000' } = {}) {
  await type('¿Quién te prestó?', lender);
  await type('Capital', principal);
}

async function pickMethod(name = 'Efectivo') {
  await tap('Medio de pago: Escoge el medio de pago');
  await radio(name);
}

describe('registrar un préstamo', () => {
  it('con entrada guarda lo escrito a la colombiana, avisa y abre el detalle', async () => {
    await openNewLoan();
    await fillBasics();
    await type('Nota (opcional)', 'Para mercancía');
    await pickMethod();

    await submitNew();

    expect(await text('Préstamo registrado')).toBeTruthy();
    expect(api.loanRequests).toHaveLength(1);
    expect(api.loanRequests[0]?.key).toBeTruthy();
    expect(api.loanRequests[0]?.body).toEqual({
      lender: 'Don Efraín Rojas',
      principal: 1000000,
      loanDate: today(),
      notes: 'Para mercancía',
      disbursement: { date: today(), paymentMethodId: 'pm-Efectivo', amount: 1000000 },
    });
    expect(await screen.findByRole('header', { name: 'Cuotas' })).toBeTruthy();
    expect(screen.getAllByText('$ 1.000.000').length).toBeGreaterThan(0);
  });

  it('sin entrada no pide medio de pago, avisa que no se crea una entrada y manda disbursement nulo', async () => {
    await openNewLoan();
    await fillBasics({ principal: '1.500.000' });

    await radio(/^No/);

    expect(screen.getByText(/^No se crea una entrada de dinero\./)).toBeTruthy();
    expect(screen.queryByLabelText('Fecha de entrada')).toBeNull();
    expect(screen.getByText('Lo que debes hoy, sin intereses.')).toBeTruthy();
    expect(screen.getByText('Debes $ 1.500.000')).toBeTruthy();
    await submitNew();

    await waitFor(() => expect(api.loanRequests).toHaveLength(1));
    expect(api.loanRequests[0]?.body).toMatchObject({ principal: 1500000, disbursement: null });
  });

  it('el ejemplo D: entregan menos, dice cuánto descontaron y manda la plata entregada', async () => {
    await openNewLoan();
    await fillBasics({ lender: 'Financiera Monteverde', principal: '10.000.000' });
    await pickMethod('Transferencia');

    await tap('Me entregaron menos de lo prestado');
    await type('Plata que te entregaron', '9.800.000');

    expect(
      screen.getByText(
        /^Te descontaron \$ 200\.000\. Cuentan como intereses y otros cobros del .*\. La entrada es de \$ 9\.800\.000 y debes \$ 10\.000\.000\.$/,
      ),
    ).toBeTruthy();
    await submitNew();

    await waitFor(() => expect(api.loanRequests).toHaveLength(1));
    expect(api.loanRequests[0]?.body.disbursement).toEqual({
      date: today(),
      paymentMethodId: 'pm-Transferencia',
      amount: 9800000,
    });
  });

  it('no ofrece medios de pago a crédito', async () => {
    await openNewLoan();

    await tap('Medio de pago: Escoge el medio de pago');

    expect(await screen.findByRole('radio', { name: 'Transferencia' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
  });

  it('marca la fecha futura con el día de hoy y no envía nada', async () => {
    await openNewLoan();
    await fillBasics();
    await pickMethod();
    await type('Fecha del préstamo', '01/01/2099');

    await submitNew();

    expect(screen.getByText('Revisa los campos marcados.')).toBeTruthy();
    expect(screen.getAllByText(/^No puede ser futura\. Hoy es \d{1,2} [a-z]{3}\.$/)).toHaveLength(2);
    expect(api.loanRequests).toEqual([]);
  });

  it('marca lo que falta y no envía nada', async () => {
    await openNewLoan();

    await submitNew();

    expect(screen.getByText('Escribe quién te prestó')).toBeTruthy();
    expect(screen.getByText('Escribe el capital')).toBeTruthy();
    expect(screen.getAllByText('Escoge el medio de pago')).toHaveLength(2);
    expect(api.loanRequests).toEqual([]);
  });

  it('sugiere los prestamistas que ya usaste, con cuántos préstamos tiene cada uno, y ofrece el nombre nuevo', async () => {
    api.loans = [efrain(), loan('ln-9', { lender: 'Don Efraín Rojas' }), marta()];
    await openNewLoan();

    await type('¿Quién te prestó?', 'Ef');

    expect(await text('Ya los usaste')).toBeTruthy();
    expect(screen.getByText('2 préstamos')).toBeTruthy();
    expect(screen.queryByText('Marta Cárdenas')).toBeNull();
    expect(screen.getByRole('button', { name: 'Usar «Ef» como nombre nuevo' })).toBeTruthy();
    expect(api.lenderQueries.at(-1)).toBe('ef');

    await press(/^Don Efraín Rojas, 2 préstamos/);

    expect(screen.getByLabelText('¿Quién te prestó?').props.value).toBe('Don Efraín Rojas');
    expect(screen.queryByText('Ya los usaste')).toBeNull();
  });

  it('si la API lo rechaza, muestra el motivo y conserva lo escrito', async () => {
    api.loanRefusal = { status: 422, detail: 'El medio de pago no existe o está inactivo' };
    await openNewLoan();
    await fillBasics();
    await pickMethod();

    await submitNew();

    expect(await text(/El medio de pago no existe o está inactivo/)).toBeTruthy();
    expect(screen.getByLabelText('Capital').props.value).toBe('1.000.000');
    expect(screen.getByLabelText('¿Quién te prestó?').props.value).toBe('Don Efraín Rojas');
  });

  it('si no se sabe si se guardó, conserva y bloquea lo escrito, avisa al salir y Reintentar usa la misma clave', async () => {
    const leaving = watchLeaveWarning();
    api.dropNextAnswer = true;
    await openNewLoan();
    await fillBasics();
    await pickMethod();

    await submitNew();

    expect(await text(/No se pudo registrar el préstamo\..*Lo que escribiste sigue aquí/)).toBeTruthy();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Capital').props.value).toBe('1.000.000');
    expect(screen.getByLabelText('Capital').props.editable).toBe(false);
    expect(leaving.times()).toBe(0);

    api.offline = false;
    await press('Reintentar');

    expect(await text('Préstamo registrado')).toBeTruthy();
    expect(api.loans).toHaveLength(1);
    expect(api.loanRequests[0]?.key).toBe(api.loanRequests[1]?.key);
    expect(leaving.times()).toBe(0);
  });

  it('descartar lee los préstamos y vuelve a la lista sin volver a avisar', async () => {
    const leaving = watchLeaveWarning();
    api.failNextWriteAnswer = 500;
    await openNewLoan();
    await fillBasics();
    await pickMethod();
    await submitNew();

    await tap('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Capital')).toBeNull());
    expect(await text('1 préstamo abierto')).toBeTruthy();
    expect(leaving.times()).toBe(0);
  });
});

async function openDetail(loans = [efrain()], name: string | RegExp = /^Don Efraín Rojas, /) {
  api.loans = loans;
  await openLoans();
  await tap(name);
  await screen.findByRole('header', { name: 'Cuotas' });
}

describe('detalle de un préstamo', () => {
  it('muestra el capital, lo prestado, lo pagado, cómo entró y la nota con cifras exactas', async () => {
    await openDetail([efrain({ capitalPaid: 0 })]);

    expect(screen.getByRole('header', { name: 'Don Efraín Rojas' })).toBeTruthy();
    expect(screen.getByText('Sin plan de cuotas: pagas cuando puedas y nunca sale vencido.')).toBeTruthy();
    for (const [label, value] of [
      ['Prestado', '$ 1.000.000'],
      ['Capital pagado', '$ 0'],
      ['Entró al negocio', '1 dic · Efectivo'],
      ['Nota', 'Para mercancía'],
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
      expect(screen.getAllByText(value!).length).toBeGreaterThan(0);
    }
  });

  it('con descuento muestra lo entregado y lo descontado; sin entrada dice No', async () => {
    await openDetail(
      [
        efrain({
          principal: 10000000,
          outstanding: 10000000,
          disbursement: {
            date: '2026-12-01',
            paymentMethod: { id: 'pm-Transferencia', name: 'Transferencia', type: 'TRANSFER' },
            amount: 9800000,
            deducted: 200000,
          },
        }),
      ],
      /^Don Efraín Rojas, /,
    );

    expect(screen.getByText('Te entregaron')).toBeTruthy();
    expect(screen.getByText('$ 9.800.000')).toBeTruthy();
    expect(screen.getByText('Descontado al desembolsar')).toBeTruthy();
    expect(screen.getByText('$ 200.000')).toBeTruthy();
  });

  it('un préstamo sin entrada lo dice', async () => {
    await openDetail([marta()], /^Marta Cárdenas, /);

    expect(screen.getByText('Entró al negocio')).toBeTruthy();
    expect(screen.getByText('No')).toBeTruthy();
  });

  it('un préstamo pagado se ve en Pagados y su detalle dice Pagado', async () => {
    await openDetail([nuevaEra()], /^Crédito Nueva Era, /);

    expect(screen.getAllByText('Pagado').length).toBeGreaterThan(0);
    expect(screen.getByText('Capital pagado')).toBeTruthy();
  });

  it('con pagos o rebajas no se puede borrar y lo explica', async () => {
    await openDetail([monteverde()], /^Financiera Monteverde, /);

    expect(screen.getByText('Tiene pagos o rebajas: ya no se puede borrar, pero sí editar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar préstamo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
  });

  it('abre por su dirección aunque no pase por la lista y avisa si no existe', async () => {
    api.loans = [efrain()];
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl: '/loans/ln-1' });
    expect(await text('Capital que debes')).toBeTruthy();
  });

  it('si el préstamo no existe lo dice y vuelve a la lista', async () => {
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl: '/loans/ln-9' });

    expect(await text(/^No encontramos este préstamo\./)).toBeTruthy();
    await press('Ver préstamos');
    expect(await text('Todavía no tienes préstamos')).toBeTruthy();
  });
});

describe('editar y borrar', () => {
  it('editar abre lo guardado, envía solo lo que cambió y el detalle queda como quedó', async () => {
    await openDetail([efrain()]);
    await press('Editar');
    await text('Corrige lo que anotaste mal. El cambio queda en la Bitácora.');
    expect(screen.getByLabelText('Capital').props.value).toBe('1.000.000');
    expect(screen.getByLabelText('¿Quién te prestó?').props.value).toBe('Don Efraín Rojas');

    await type('Nota (opcional)', 'Para el local');
    await press('Guardar cambios');

    expect(await text('Préstamo actualizado')).toBeTruthy();
    expect(await text('Para el local')).toBeTruthy();
    expect(api.loanChanges).toEqual([{ id: 'ln-1', body: { notes: 'Para el local' } }]);
  });

  it('cambiar el capital manda también la entrada completa', async () => {
    await openDetail([efrain()]);
    await press('Editar');

    await type('Capital', '1.200.000');
    await press('Guardar cambios');

    await waitFor(() => expect(api.loanChanges).toHaveLength(1));
    expect(api.loanChanges[0]?.body).toEqual({
      principal: 1200000,
      disbursement: { date: '2026-12-01', paymentMethodId: 'pm-Efectivo', amount: 1200000 },
    });
  });

  it('guardar sin cambiar nada vuelve al detalle sin escribir', async () => {
    await openDetail([efrain()]);
    await press('Editar');

    await press('Guardar cambios');

    await waitFor(() => expect(screen.queryByLabelText('Capital')).toBeNull());
    expect(api.loanChanges).toEqual([]);
  });

  it('si editar falla, avisa con el motivo y conserva lo escrito', async () => {
    await openDetail([efrain()]);
    await press('Editar');
    api.loanRefusal = { status: 422, detail: 'El capital no puede quedar por debajo de lo ya pagado y rebajado' };
    await type('Capital', '500.000');

    await press('Guardar cambios');

    expect(await text(/No se pudo guardar el préstamo\..*por debajo de lo ya pagado y rebajado.*Lo que escribiste sigue aquí/)).toBeTruthy();
    expect(screen.getByLabelText('Capital').props.value).toBe('500.000');
  });

  it('un préstamo con el medio de pago desactivado lo conserva mientras no lo cambies', async () => {
    api.paymentMethods = [paymentMethod('Transferencia', 'TRANSFER')];
    await openDetail([efrain()]);
    await press('Editar');

    expect(await screen.findByRole('button', { name: 'Medio de pago: Efectivo' })).toBeTruthy();
    await type('Nota (opcional)', 'Cambio de nota');
    await press('Guardar cambios');

    await waitFor(() => expect(api.loanChanges).toEqual([{ id: 'ln-1', body: { notes: 'Cambio de nota' } }]));
  });

  it('borrar pide confirmación y, al confirmar, vuelve a la lista sin ese préstamo', async () => {
    await openDetail([efrain(), marta()]);

    await press('Borrar préstamo');
    expect(screen.getByText('¿Borrar este préstamo?')).toBeTruthy();
    expect(screen.getByText(/Dejará de verse y de sumar a lo que debes\. El borrado queda en la Bitácora/)).toBeTruthy();
    expect(api.loans).toHaveLength(2);
    await press('Cancelar');
    expect(screen.queryByText('¿Borrar este préstamo?')).toBeNull();

    await press('Borrar préstamo');
    await press('Sí, borrar');

    expect(await text('Préstamo borrado')).toBeTruthy();
    expect(await text('1 préstamo abierto')).toBeTruthy();
    expect(api.loans.map((item) => item.id)).toEqual(['ln-2']);
  });

  it('si borrar falla lo dice sin cerrar y se puede reintentar', async () => {
    await openDetail([efrain()]);
    api.loanRefusal = { status: 409, detail: 'No se puede borrar' };
    await press('Borrar préstamo');
    await press('Sí, borrar');
    expect(await text(/No se pudo borrar el préstamo\. No se puede borrar/)).toBeTruthy();

    api.loanRefusal = null;
    await press('Sí, borrar');

    expect(await text('Todavía no tienes préstamos')).toBeTruthy();
  });
});
