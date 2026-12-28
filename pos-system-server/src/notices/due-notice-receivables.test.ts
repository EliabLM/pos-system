import { describe, expect, it } from 'vitest';
import { dueNoticeOf, type DueNoticeDebt } from '@pos/core/due-notice';
import { purchasePayable } from '@pos/core/purchase-payable';
import type { DueReceivable } from '@pos/core/receivables-due';

const at7 = (value: string) => new Date(`${value}T07:00:00.000-05:00`);

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => new Date(Date.parse(`${from}T00:00:00.000Z`) + index * 86_400_000).toISOString().slice(0, 10));

const debtOf = (id: string, firstName: string, lastName: string, dueDate: string, balance: number): DueReceivable => ({
  customer: { id, firstName, lastName, document: null, documentType: null, phone: null, isActive: true },
  dueDate,
  balance,
  date: '2026-12-01',
});

const marta = debtOf('c-marta', 'Marta', 'Gómez', '2027-01-05', 100_000);
const luis = debtOf('c-luis', 'Luis', 'Herrera', '2027-01-07', 80_000);

const noticeOn = (value: string, receivables: DueReceivable[] = [marta, luis]) => dueNoticeOf([], at7(value), { receivables });

describe('ejemplo de referencia de #882', () => {
  it('sale exactamente los días de la tabla, del 4 de enero al 12 de abril', () => {
    const sent = days('2027-01-04', 99).filter((value) => noticeOn(value) !== null);
    expect(sent).toEqual([
      '2027-01-06',
      '2027-01-08',
      '2027-01-11',
      '2027-01-18',
      '2027-01-25',
      '2027-02-01',
      '2027-02-08',
      '2027-02-15',
      '2027-02-22',
      '2027-03-01',
      '2027-03-08',
      '2027-03-15',
      '2027-03-22',
      '2027-03-29',
      '2027-04-05',
    ]);
  });

  it('el martes 5 la de Marta vence hoy y no sale', () => {
    expect(noticeOn('2027-01-05')).toBeNull();
  });

  it('el miércoles 6 trae $100.000 vencidos y $80.000 en los próximos 7 días', () => {
    expect(noticeOn('2027-01-06')).toEqual({
      day: '2027-01-06',
      reasons: ['DUE_YESTERDAY'],
      installments: 0,
      overdue: { total: 0, count: 0, items: [], more: 0 },
      upcoming: { from: '2027-01-06', to: '2027-01-13', total: 0, count: 0, items: [], more: 0 },
      receivables: {
        overdue: {
          total: 100_000,
          customers: 1,
          sales: 1,
          lines: [{ customerName: 'Marta Gómez', sales: 1, oldestDueDate: '2027-01-05', balance: 100_000 }],
          more: 0,
        },
        upcoming: {
          from: '2027-01-06',
          to: '2027-01-13',
          total: 80_000,
          customers: 1,
          sales: 1,
          lines: [{ customerName: 'Luis Herrera', sales: 1, oldestDueDate: '2027-01-07', balance: 80_000 }],
          more: 0,
        },
      },
    });
  });

  it('el jueves 7 la de Luis vence hoy y no sale', () => {
    expect(noticeOn('2027-01-07')).toBeNull();
  });

  it('el viernes 8 trae $180.000 vencidos, Marta primero', () => {
    const notice = noticeOn('2027-01-08');
    expect(notice?.reasons).toEqual(['DUE_YESTERDAY']);
    expect(notice?.receivables?.overdue.total).toBe(180_000);
    expect(notice?.receivables?.overdue.lines.map((line) => line.customerName)).toEqual(['Marta Gómez', 'Luis Herrera']);
    expect(notice?.receivables?.upcoming.total).toBe(0);
  });

  it('el lunes 11 sale porque hay ventas vencidas', () => {
    expect(noticeOn('2027-01-11')?.reasons).toEqual(['MONDAY_OVERDUE']);
  });

  it('el lunes 5 de abril la de Marta cumple 90 días de vencida y todavía lo hace salir', () => {
    expect(noticeOn('2027-04-05', [marta])?.reasons).toEqual(['MONDAY_OVERDUE']);
  });

  it('el lunes 12 de abril las dos pasan de 90 días y no sale', () => {
    expect(noticeOn('2027-04-12')).toBeNull();
  });
});

describe('ventas con más de 90 días de vencidas', () => {
  const cuota = (firstDate: string): DueNoticeDebt => ({
    supplier: { id: 's1', name: 'Distribuidora La Sabana', taxId: null, isActive: true },
    purchaseNumber: 'COMP-0001',
    kind: 'PURCHASE',
    payable: purchasePayable(
      {
        status: 'RECEIVED',
        total: 600_000,
        paymentsTracked: true,
        payments: [],
        discounts: [],
        planFrequency: 'ONCE',
        planInstallment: null,
        planFirstDate: new Date(`${firstDate}T00:00:00.000Z`),
      },
      at7('2027-04-12'),
    ),
  });

  it('el 12 de abril, si sale por una cuota a un proveedor, trae también los $180.000', () => {
    const notice = dueNoticeOf([cuota('2027-04-15')], at7('2027-04-12'), { receivables: [marta, luis] });
    expect(notice?.reasons).toEqual(['DUE_SOON']);
    expect(notice?.receivables?.overdue.total).toBe(180_000);
    expect(notice?.receivables?.overdue.customers).toBe(2);
  });

  it('un lunes, la venta en su día 90 de vencida hace salir el correo y la del día 91 no', () => {
    const day90 = { ...marta, dueDate: '2027-01-12' };
    const day91 = { ...luis, dueDate: '2027-01-11' };
    expect(dueNoticeOf([], at7('2027-04-12'), { receivables: [day90] })?.reasons).toEqual(['MONDAY_OVERDUE']);
    expect(dueNoticeOf([], at7('2027-04-12'), { receivables: [day91] })).toBeNull();
  });
});
