import { describe, expect, it } from 'vitest';

import { loan } from '../../../test/stubs/fake-api';
import { changesOf, checkLoan, deductedText, draftOf, emptyDraft, loanSubtitle, openCountText } from './loan-draft';

const TODAY = '2026-12-24';
const nb = (text: string) => text.replaceAll('$ ', '$\u00a0');

const filled = (fields: Partial<ReturnType<typeof emptyDraft>> = {}) => ({
  ...emptyDraft(TODAY),
  lender: 'Don Efraín Rojas',
  principal: '1.000.000',
  paymentMethodId: 'pm-Efectivo',
  ...fields,
});

describe('checkLoan', () => {
  it('con entrada manda la plata entregada igual al capital y el día de hoy', () => {
    const { errors, request } = checkLoan(filled(), TODAY);

    expect(Object.values(errors).every((error) => error === null)).toBe(true);
    expect(request).toEqual({
      lender: 'Don Efraín Rojas',
      principal: 1000000,
      loanDate: TODAY,
      notes: null,
      disbursement: { date: TODAY, paymentMethodId: 'pm-Efectivo', amount: 1000000 },
    });
  });

  it('sin entrada no pide medio de pago ni plata entregada', () => {
    const { request } = checkLoan(filled({ received: false, paymentMethodId: '' }), TODAY);

    expect(request).toMatchObject({ principal: 1000000, disbursement: null });
  });

  it('el ejemplo D: entregan $ 9.800.000 de $ 10.000.000 y lo descontado se dice con cifras exactas', () => {
    const { request } = checkLoan(
      filled({ principal: '10.000.000', lessDelivered: true, disbursedAmount: '9.800.000' }),
      TODAY,
    );

    expect(request?.disbursement?.amount).toBe(9800000);
    expect(deductedText(10000000, 9800000, '2026-12-01')).toBe(
      nb('Te descontaron $ 200.000. Cuentan como intereses y otros cobros del 1 dic 2026. La entrada es de $ 9.800.000 y debes $ 10.000.000.'),
    );
  });

  it('marca lo que falta o está mal y no arma la petición', () => {
    const { errors, request } = checkLoan(
      filled({
        lender: '  ',
        principal: '0',
        loanDate: '28/12/2026',
        disbursedOn: '23/12/2026',
        paymentMethodId: '',
      }),
      TODAY,
    );

    expect(request).toBeNull();
    expect(errors).toEqual({
      lender: 'Escribe quién te prestó',
      principal: 'Escribe el capital',
      loanDate: 'No puede ser futura. Hoy es 24 dic.',
      disbursedOn: 'No puede ser antes del préstamo',
      paymentMethodId: 'Escoge el medio de pago',
      disbursedAmount: null,
    });
  });

  it('la fecha de entrada no puede ser futura ni estar mal escrita', () => {
    expect(checkLoan(filled({ disbursedOn: '25/12/2026' }), TODAY).errors.disbursedOn).toBe(
      'No puede ser futura. Hoy es 24 dic.',
    );
    expect(checkLoan(filled({ disbursedOn: '2026' }), TODAY).errors.disbursedOn).toBe(
      'Escribe la fecha como DD/MM/AAAA',
    );
  });

  it('la plata entregada es obligatoria y no supera el capital', () => {
    expect(checkLoan(filled({ lessDelivered: true, disbursedAmount: '' }), TODAY).errors.disbursedAmount).toBe(
      'Escribe cuánto te entregaron',
    );
    expect(checkLoan(filled({ lessDelivered: true, disbursedAmount: '1.000.001' }), TODAY).errors.disbursedAmount).toBe(
      'No puede superar el capital',
    );
  });

  it('sin entrada ignora los errores de la entrada', () => {
    const { errors } = checkLoan(filled({ received: false, paymentMethodId: '', disbursedOn: 'x' }), TODAY);

    expect(errors.disbursedOn).toBeNull();
    expect(errors.paymentMethodId).toBeNull();
  });
});

describe('changesOf', () => {
  const saved = loan('ln-1', { notes: 'Para mercancía' });

  it('sin cambios no manda nada', () => {
    const { request } = checkLoan(draftOf(saved, TODAY), TODAY);

    expect(changesOf(saved, request!)).toEqual({});
  });

  it('manda solo el capital que cambió', () => {
    const { request } = checkLoan({ ...draftOf(saved, TODAY), principal: '1.200.000' }, TODAY);

    expect(changesOf(saved, request!)).toEqual({
      principal: 1200000,
      disbursement: { date: '2026-12-01', paymentMethodId: 'pm-Efectivo', amount: 1200000 },
    });
  });

  it('quitar la entrada manda null', () => {
    const { request } = checkLoan({ ...draftOf(saved, TODAY), received: false }, TODAY);

    expect(changesOf(saved, request!)).toEqual({ disbursement: null });
  });

  it('borrar la nota manda null', () => {
    const { request } = checkLoan({ ...draftOf(saved, TODAY), notes: '' }, TODAY);

    expect(changesOf(saved, request!)).toEqual({ notes: null });
  });

  it('un préstamo con descuento se abre con la plata entregada', () => {
    const discounted = loan('ln-2', {
      principal: 10000000,
      outstanding: 10000000,
      disbursement: {
        date: '2026-12-01',
        paymentMethod: { id: 'pm-T', name: 'Transferencia', type: 'TRANSFER' },
        amount: 9800000,
        deducted: 200000,
      },
    });

    expect(draftOf(discounted, TODAY)).toMatchObject({
      principal: '10.000.000',
      loanDate: '01/12/2026',
      lessDelivered: true,
      disbursedAmount: '9.800.000',
    });
  });
});

describe('textos', () => {
  it('cuenta los préstamos abiertos', () => {
    expect(openCountText(1)).toBe('1 préstamo abierto');
    expect(openCountText(4)).toBe('4 préstamos abiertos');
  });

  it('dice el estado de un préstamo sin plan', () => {
    expect(loanSubtitle({ status: 'OPEN', principal: 1500000, loanDate: '2026-12-01' })).toBe(
      'Sin plan · nunca sale vencido',
    );
    expect(loanSubtitle({ status: 'PAID', principal: 3000000, loanDate: '2026-11-30' })).toBe(
      nb('Prestó $ 3.000.000 · 30 nov 2026'),
    );
  });
});
