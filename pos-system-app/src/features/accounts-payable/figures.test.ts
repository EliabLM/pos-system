import { describe, expect, it } from 'vitest';

import {
  allocationNote,
  allocationTitle,
  balanceChanged,
  conflictAmount,
  countText,
  debtDetails,
  debtNote,
  debtPlanText,
  debtStateOf,
  dueText,
  otherNote,
  paidAndDiscounted,
  paymentTargetText,
  splitSavedText,
  upcomingText,
} from './figures';

describe('cifras de Cuentas por pagar', () => {
  it('cuenta proveedores en singular y plural', () => {
    expect(countText(1)).toBe('1 proveedor');
    expect(countText(4)).toBe('4 proveedores');
  });

  it('dice el rango de los próximos 7 días sin lo vencido', () => {
    expect(upcomingText({ from: '2026-12-24', to: '2026-12-31' })).toBe('Del 24 al 31 dic · sin lo vencido');
    expect(upcomingText({ from: '2026-12-28', to: '2027-01-04' })).toBe('Del 28 dic al 4 ene · sin lo vencido');
  });

  it('dice la próxima fecha de un proveedor', () => {
    expect(dueText({ overdue: 0, next: { dueDate: '2026-12-30', amount: 500_000 } })).toMatch(/^Próxima: 30 dic · \$\s?500\.000$/);
    expect(dueText({ overdue: 0, next: null })).toBe('Sin plan');
    expect(dueText({ overdue: 600_000, next: null })).toBe('Sin cuotas por venir');
  });

  it('marca Vencida solo si hay algo vencido', () => {
    expect(debtStateOf({ overdue: 1 })).toEqual({ label: 'Vencida', tone: 'danger' });
    expect(debtStateOf({ overdue: 0 })).toEqual({ label: 'Con saldo', tone: 'warning' });
  });

  it('cuenta el plan de una deuda', () => {
    const base = { notes: null, kind: 'PURCHASE' as const };
    expect(debtPlanText({ ...base, plan: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' } })).toMatch(/^Plan: \$\s?600\.000 cada semana$/);
    expect(debtPlanText({ ...base, plan: { frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-09' } })).toBe('Plan: una sola vez, el 9 ene');
    expect(debtPlanText({ ...base, plan: null })).toBe('Sin plan');
    expect(debtPlanText({ kind: 'OPENING_BALANCE', notes: 'Factura de noviembre', plan: null })).toBe('Sin plan · Factura de noviembre');
  });

  it('suma lo pagado y las rebajas en centavos', () => {
    expect(paidAndDiscounted({ paid: 0.1, discounted: 0.2 })).toBe(0.3);
    expect(paidAndDiscounted({ paid: 1_000_000, discounted: 280_000 })).toBe(1_280_000);
  });

  it('explica cuántas cuotas cubre cada parte del reparto', () => {
    const line = { plan: true, installmentsCovered: 4, installmentsPending: 4, installmentsPaid: 0, installmentsLeft: 0 };
    expect(allocationNote(line)).toBe('Cubre las 4 cuotas');
    expect(allocationNote({ ...line, installmentsCovered: 3, installmentsPaid: 1, installmentsPending: 3 })).toBe('Cubre las 3 cuotas que faltan');
    expect(allocationNote({ ...line, installmentsCovered: 1, installmentsPending: 1 })).toBe('Cubre la cuota');
    expect(allocationNote({ ...line, installmentsCovered: 2, installmentsPending: 4, installmentsLeft: 2 })).toBe('Cubre 2 de las 4 cuotas que faltan');
    expect(allocationNote({ ...line, installmentsCovered: 0, installmentsPending: 4, installmentsLeft: 3 })).toBe('Baja la deuda y recorta las últimas cuotas');
    expect(allocationNote({ ...line, installmentsCovered: 0, installmentsPending: 4, installmentsLeft: 4 })).toBe('Abona a la próxima cuota');
    expect(allocationNote({ ...line, plan: false })).toBe('Sin plan');
  });

  it('titula cada parte del reparto', () => {
    expect(allocationTitle({ kind: 'PURCHASE', purchaseNumber: 'C-0214', purchaseDate: '2026-12-12T14:20:00.000Z', balanceDate: null })).toBe('C-0214 · 12 dic');
    expect(allocationTitle({ kind: 'OPENING_BALANCE', purchaseNumber: 'SI-1', purchaseDate: '2026-11-30T14:20:00.000Z', balanceDate: '2026-11-30' })).toBe('Saldo inicial · 30 nov');
  });

  it('dice a qué fue cada pago', () => {
    const base = { advance: false, split: false, kind: 'PURCHASE' as const, balanceDate: null, purchaseNumber: 'C-0214' };
    expect(paymentTargetText(base)).toBe('C-0214');
    expect(paymentTargetText({ ...base, split: true })).toBe('C-0214 (repartido)');
    expect(paymentTargetText({ ...base, advance: true, purchaseNumber: 'C-0221' })).toBe('Anticipo C-0221');
    expect(paymentTargetText({ ...base, kind: 'OPENING_BALANCE', balanceDate: '2026-11-30', split: true })).toBe('Saldo inicial 30 nov (repartido)');
  });

  it('dice cuántos pagos quedaron y el saldo', () => {
    expect(splitSavedText({ payments: [{}, {}], balance: 270_000 })).toMatch(/^Pago registrado: 2 pagos, uno en cada compra\. Saldo: \$\s?270\.000\.$/);
    expect(splitSavedText({ payments: [{}], balance: 0 })).toMatch(/^Pago registrado\. Saldo: \$\s?0\.$/);
  });

  it('baja el monto al saldo nuevo y detecta que el saldo cambió', () => {
    expect(conflictAmount(2_300_000, 1_970_000)).toBe(1_970_000);
    expect(conflictAmount(500_000, 1_970_000)).toBe(500_000);
    expect(balanceChanged(2_570_000, 1_970_000)).toBe(true);
    expect(balanceChanged(2_570_000, 2_570_000)).toBe(false);
    expect(balanceChanged(2_570_000, undefined)).toBe(false);
  });

  it('dice por qué una deuda sin plan va como va', () => {
    const owed = { notes: null, kind: 'PURCHASE' as const, plan: null, total: 640_000, paid: 240_000, discounted: 0 };
    expect(debtNote(owed)).toMatch(/^Pagado y rebajas \$\s?240\.000 de \$\s?640\.000$/);
    expect(debtNote({ ...owed, discounted: 100_000 })).toMatch(/^Pagado y rebajas \$\s?340\.000 de \$\s?640\.000$/);
    expect(debtNote({ ...owed, kind: 'OPENING_BALANCE', notes: 'Factura de noviembre' })).toBe('Sin plan · Factura de noviembre');
  });

  it('dice qué pasa con una compra que no suma', () => {
    expect(otherNote({ status: 'PENDING', paymentStatus: null, paid: 200_000 })).toMatch(/^Anticipo \$\s?200\.000$/);
    expect(otherNote({ status: 'PENDING', paymentStatus: null, paid: 0 })).toBe('Sin anticipos');
    expect(otherNote({ status: 'RECEIVED', paymentStatus: 'PAID', paid: 720_000 })).toBe('Pagada');
    expect(otherNote({ status: 'RECEIVED', paymentStatus: 'PAID', paid: 0 })).toBe('Pagada al recibirla');
    expect(otherNote({ status: 'RECEIVED', paymentStatus: 'NO_PAYMENT_DATA', paid: 0 })).toBe('Recibida antes de Cuentas por pagar');
  });

  it('da el total, lo pagado y la próxima cuota de una deuda con plan', () => {
    const planned = {
      notes: null,
      kind: 'PURCHASE' as const,
      plan: { frequency: 'WEEKLY' as const, installmentAmount: 600_000, firstDate: '2026-12-19' },
      total: 3_400_000,
      paid: 1_000_000,
      discounted: 280_000,
      overdue: 600_000,
      nextInstallment: { dueDate: '2026-12-26', amount: 600_000 },
    };
    const [figures, next] = debtDetails(planned);
    expect(figures).toMatch(/^Total \$\s?3\.400\.000 · Pagado y rebajas \$\s?1\.280\.000$/);
    expect(next).toMatch(/^Próxima: 26 dic · \$\s?600\.000$/);
    expect(debtDetails({ ...planned, nextInstallment: null })).toHaveLength(1);
  });

  it('no repite lo pagado en una compra sin plan, que ya lo dice su nota', () => {
    const bare = { notes: null, kind: 'PURCHASE' as const, plan: null, total: 640_000, paid: 240_000, discounted: 0, overdue: 0, nextInstallment: null };
    expect(debtDetails(bare)).toEqual([]);
    expect(debtDetails({ ...bare, kind: 'OPENING_BALANCE' as const, total: 450_000, paid: 0 })[0]).toMatch(/^Total \$\s?450\.000 · Pagado y rebajas \$\s?0$/);
  });
});
