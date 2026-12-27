import { describe, expect, it } from 'vitest';

import { paymentOf } from '../../../test/stubs/fake-api';
import {
  checkPayment,
  emptyPaymentDraft,
  interestFromCapital,
  paymentChanges,
  paymentDraftOf,
  payOffTotal,
  savedPaymentText,
} from './loan-payments';

const TODAY = '2026-12-24';
const nb = (text: string) => text.replaceAll('$ ', '$\u00a0');

const filled = (fields: Partial<ReturnType<typeof emptyPaymentDraft>> = {}) => ({
  ...emptyPaymentDraft(TODAY),
  amount: '20.000',
  paymentMethodId: 'pm-Efectivo',
  ...fields,
});

const plain = { room: 1000000, today: TODAY, payOff: false };

describe('checkPayment', () => {
  it('sin intereses todo el pago es capital y la fecha es hoy', () => {
    const { errors, request } = checkPayment(filled(), plain);

    expect(Object.values(errors).every((error) => error === null)).toBe(true);
    expect(request).toEqual({
      amount: 20000,
      interest: 0,
      paymentDate: TODAY,
      paymentMethodId: 'pm-Efectivo',
      notes: null,
    });
  });

  it('manda lo que se escribió: intereses, fecha pasada y nota', () => {
    const { request } = checkPayment(
      filled({ amount: '60.000', interest: '9.999', paymentDate: '21/12/2026', notes: ' Pago de tres cuotas ' }),
      plain,
    );

    expect(request).toEqual({
      amount: 60000,
      interest: 9999,
      paymentDate: '2026-12-21',
      paymentMethodId: 'pm-Efectivo',
      notes: 'Pago de tres cuotas',
    });
  });

  it('pide el monto y el medio de pago', () => {
    const { errors, request } = checkPayment(filled({ amount: '', paymentMethodId: '' }), plain);

    expect(errors.amount).toBe('Escribe el monto del pago');
    expect(errors.paymentMethodId).toBe('Escoge el medio de pago');
    expect(request).toBeNull();
  });

  it('la fecha futura no pasa y dice que nunca puede ser futura', () => {
    const { errors } = checkPayment(filled({ paymentDate: '25/12/2026' }), plain);

    expect(errors.paymentDate).toBe('Puede ser pasada, nunca futura.');
  });

  it('una fecha mal escrita pide DD/MM/AAAA', () => {
    const { errors } = checkPayment(filled({ paymentDate: '24-12' }), plain);

    expect(errors.paymentDate).toBe('Escribe la fecha como DD/MM/AAAA');
  });

  it('los intereses pueden ser todo el pago pero no más', () => {
    const all = checkPayment(filled({ interest: '20.000' }), plain);
    const more = checkPayment(filled({ interest: '20.001' }), plain);

    expect(all.request?.interest).toBe(20000);
    expect(more.errors.interest).toBe('Los intereses no pueden superar el monto del pago');
    expect(more.request).toBeNull();
  });

  it('la parte de capital no pasa del capital que debes', () => {
    const { errors } = checkPayment(filled({ amount: '700.000', interest: '3.333' }), { ...plain, room: 666660 });

    expect(errors.amount).toBe(nb('La parte de capital no puede pasar del capital que debes: $ 666.660'));
  });

  it('con intereses el capital cabe aunque el monto sea mayor', () => {
    const { request } = checkPayment(filled({ amount: '700.000', interest: '33.340' }), { ...plain, room: 666660 });

    expect(request?.amount).toBe(700000);
  });

  it('Pagar todo suma el capital que falta a los intereses y marca payOff', () => {
    const { request } = checkPayment(filled({ amount: '', interest: '40.000' }), { ...plain, room: 666660, payOff: true });

    expect(request).toEqual({
      amount: 706660,
      interest: 40000,
      paymentDate: TODAY,
      paymentMethodId: 'pm-Efectivo',
      notes: null,
      payOff: true,
    });
  });

  it('Pagar todo con los intereses vacíos paga el capital que falta con intereses 0', () => {
    const closing = { ...plain, room: 666660, payOff: true };
    const empty = checkPayment(filled({ amount: '', interest: '' }), closing);
    const zero = checkPayment(filled({ amount: '', interest: '0' }), closing);

    expect(empty.errors.interest).toBeNull();
    expect(empty.request).toEqual({
      amount: 666660,
      interest: 0,
      paymentDate: TODAY,
      paymentMethodId: 'pm-Efectivo',
      notes: null,
      payOff: true,
    });
    expect(zero.request).toEqual(empty.request);
  });

  it('Pagar todo sigue rechazando intereses que no son un monto', () => {
    const { errors, request } = checkPayment(filled({ amount: '', interest: 'abc' }), { ...plain, room: 666660, payOff: true });

    expect(errors.interest).toBe('Escribe los intereses como un monto');
    expect(request).toBeNull();
  });
});

describe('interestFromCapital', () => {
  it('escribir el capital calcula los intereses', () => {
    expect(interestFromCapital('60.000', '50.001')).toBe('9.999');
  });

  it('un capital vacío deja todo el pago como intereses', () => {
    expect(interestFromCapital('20.000', '')).toBe('20.000');
  });

  it('un capital mayor que el monto da intereses negativos para que se marque', () => {
    expect(interestFromCapital('20.000', '25.000')).toBe('-5.000');
  });

  it('sin monto no calcula nada', () => {
    expect(interestFromCapital('', '5.000')).toBeNull();
  });
});

describe('payOffTotal', () => {
  it('suma en centavos', () => {
    expect(payOffTotal(666660, 40000)).toBe(706660);
    expect(payOffTotal(0.1, 0.2)).toBe(0.3);
  });
});

describe('paymentChanges', () => {
  const payment = paymentOf('lp-1', { amount: 20000, interest: 3333, capital: 16667, notes: null });

  it('sin cambios no manda nada', () => {
    const { request } = checkPayment(paymentDraftOf(payment), plain);

    expect(request && paymentChanges(payment, request)).toEqual({});
  });

  it('manda solo lo que cambió', () => {
    const { request } = checkPayment({ ...paymentDraftOf(payment), amount: '25.000', notes: 'Con mora' }, plain);

    expect(request && paymentChanges(payment, request)).toEqual({ amount: 25000, notes: 'Con mora' });
  });
});

describe('savedPaymentText', () => {
  it('dice cuánto capital queda', () => {
    expect(savedPaymentText(60000, { outstanding: 616659, status: 'OPEN' })).toBe(
      nb('Pago de $ 60.000 guardado. Capital que debes: $ 616.659.'),
    );
  });

  it('con el capital en cero dice que quedó pagado', () => {
    expect(savedPaymentText(706660, { outstanding: 0, status: 'PAID' })).toBe(
      nb('Pago de $ 706.660 guardado. El préstamo quedó pagado.'),
    );
  });

  it('también al corregir o borrar', () => {
    expect(savedPaymentText(20000, { outstanding: 5, status: 'OPEN' }, 'borrado')).toContain('borrado');
  });
});
