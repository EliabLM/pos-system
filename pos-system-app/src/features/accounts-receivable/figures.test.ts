import { describe, expect, it } from 'vitest';

import {
  accountSubtitle,
  accountTitle,
  customerCountText,
  debtLine,
  debtStateOf,
  debtTitle,
  debtsCountText,
  footerText,
  noDebtsText,
  paymentSubtitle,
  paymentTitle,
  rowDueText,
  rowSubtitle,
  totalHint,
  visibleRows,
} from './figures';

const marta = { id: 'c1', firstName: 'Marta', lastName: 'Gómez', document: '1.047.392.115', documentType: 'CC', phone: '300 482 1937', isActive: true };

describe('cifras de Cuentas por cobrar', () => {
  it('cuenta clientes en singular y plural', () => {
    expect(customerCountText(1)).toBe('1 cliente');
    expect(customerCountText(6)).toBe('6 clientes');
  });

  it('dice cuántas ventas y saldos iniciales suma un cliente', () => {
    expect(debtsCountText({ salesCount: 1, openingBalancesCount: 0 })).toBe('1 venta');
    expect(debtsCountText({ salesCount: 3, openingBalancesCount: 0 })).toBe('3 ventas');
    expect(debtsCountText({ salesCount: 0, openingBalancesCount: 1 })).toBe('1 saldo inicial');
    expect(debtsCountText({ salesCount: 2, openingBalancesCount: 1 })).toBe('2 ventas y 1 saldo inicial');
    expect(debtsCountText({ salesCount: 0, openingBalancesCount: 2 })).toBe('2 saldos iniciales');
  });

  it('dice desde cuándo está vencido o cuándo vence lo primero', () => {
    expect(rowDueText({ overdue: 640_000, oldestDueDate: '2026-10-02' })).toBe('Desde el 2 oct');
    expect(rowDueText({ overdue: 0, oldestDueDate: '2026-12-31' })).toBe('Vence el 31 dic');
    expect(rowDueText({ overdue: 0, oldestDueDate: null })).toBe('Sin vencimiento');
    expect(rowSubtitle({ overdue: 80_000, oldestDueDate: '2026-12-12', salesCount: 3, openingBalancesCount: 0 })).toBe('Desde el 12 dic · 3 ventas');
  });

  it('el total dice cuántos clientes, la tienda y si incluye saldos iniciales', () => {
    expect(totalHint({ customers: 6, openingBalances: { count: 1 } }, null)).toBe('6 clientes · incluye saldos iniciales');
    expect(totalHint({ customers: 4, openingBalances: null }, { id: 's', name: 'Tienda Centro' })).toBe('4 clientes · Tienda Centro');
    expect(totalHint({ customers: 1, openingBalances: null }, null)).toBe('1 cliente');
  });

  it('Vencidos deja solo a quien debe algo vencido y respeta el orden de la API', () => {
    const rows = [{ overdue: 5, id: 'a' }, { overdue: 0, id: 'b' }, { overdue: 2, id: 'c' }];
    expect(visibleRows(rows, 'ALL').map((row) => row.id)).toEqual(['a', 'b', 'c']);
    expect(visibleRows(rows, 'OVERDUE').map((row) => row.id)).toEqual(['a', 'c']);
  });

  it('el pie cuenta lo que se ve contra el total', () => {
    expect(footerText({ shown: 6, total: 6, store: null })).toBe('6 clientes');
    expect(footerText({ shown: 2, total: 6, store: null })).toBe('2 de 6 clientes');
    expect(footerText({ shown: 4, total: 4, store: { id: 's', name: 'Tienda Centro' } })).toBe('4 clientes en Tienda Centro');
  });

  it('nombra la cuenta de un cliente y la de Sin cliente', () => {
    expect(accountTitle(marta)).toBe('Marta Gómez');
    expect(accountTitle(null)).toBe('Sin cliente');
    expect(accountSubtitle(marta)).toBe('CC 1.047.392.115 · 300 482 1937');
    expect(accountSubtitle({ ...marta, document: null, documentType: null, phone: null })).toBe('Sin teléfono');
    expect(accountSubtitle(null)).toBe('');
  });

  it('marca el estado de cada venta o saldo inicial con lo que dice la API', () => {
    expect(debtStateOf('OVERDUE')).toEqual({ label: 'Vencida', tone: 'danger' });
    expect(debtStateOf('UPCOMING')).toEqual({ label: 'Vence pronto', tone: 'warning' });
    expect(debtStateOf('LATER')).toEqual({ label: 'Al día', tone: 'plain' });
    expect(debtStateOf('UNDATED')).toEqual({ label: 'Sin vencimiento', tone: 'plain' });
    expect(debtStateOf('WRITTEN_OFF')).toEqual({ label: 'Perdido', tone: 'plain' });
  });

  it('titula y explica cada deuda', () => {
    const sale = { kind: 'SALE' as const, saleNumber: 'V-0961', store: { id: 's', name: 'Tienda Centro' }, saleDate: '2026-11-20', dueDate: '2026-12-12', total: 180_000, paid: 100_000, state: 'OVERDUE' as const };
    expect(debtTitle(sale)).toBe('V-0961 · Tienda Centro');
    expect(debtLine(sale)).toMatch(/^Venció el 12 dic · abonado \$\s?100\.000 de \$\s?180\.000$/);
    const later = { ...sale, saleNumber: 'V-1002', dueDate: '2027-01-02', paid: 0, total: 120_000, state: 'UPCOMING' as const };
    expect(debtLine(later)).toMatch(/^Vence el 2 ene · de \$\s?120\.000$/);
    const opening = { ...sale, kind: 'OPENING_BALANCE' as const, saleNumber: null, dueDate: null, paid: 0, state: 'UNDATED' as const };
    expect(debtTitle(opening)).toBe('Saldo inicial · Tienda Centro');
    expect(debtLine(opening)).toMatch(/^Sin vencimiento · de \$\s?180\.000$/);
  });

  it('titula un abono con su día en Colombia', () => {
    const payment = { paymentDate: '2026-12-06T03:30:00.000Z', paymentMethod: { name: 'Efectivo' }, sale: { saleNumber: 'V-0961' }, store: { name: 'Tienda Centro' } };
    expect(paymentTitle(payment)).toBe('5 dic · Efectivo');
  });

  it('marca «(repartido)» el abono que vino de un reparto y deja la tienda en el que no', () => {
    const centro = { name: 'Tienda Centro' };
    const alone = { sale: { saleNumber: 'V-0961' }, store: centro, allocationId: null };
    expect(paymentSubtitle(alone)).toBe('V-0961 · Tienda Centro');
    expect(paymentSubtitle({ ...alone, allocationId: '0198a3c4-7d11-7c0e-9a52-4f6b2d1e8a90' })).toBe('V-0961 (repartido)');
    expect(paymentSubtitle({ sale: null, store: centro, allocationId: null })).toBe('Saldo inicial · Tienda Centro');
    expect(paymentSubtitle({ sale: null, store: centro, allocationId: '0198a3c4-7d11-7c0e-9a52-4f6b2d1e8a90' })).toBe('Saldo inicial (repartido)');
  });

  it('dice que no debe nada, en una tienda o en general', () => {
    expect(noDebtsText(marta, null)).toBe('Marta Gómez no te debe nada.');
    expect(noDebtsText(marta, { id: 's', name: 'Tienda Centro' })).toBe('Marta Gómez no te debe nada en Tienda Centro.');
    expect(noDebtsText(null, null)).toBe('No hay ventas sin cliente con saldo.');
  });
});
