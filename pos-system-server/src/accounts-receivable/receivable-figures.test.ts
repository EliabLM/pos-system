import { describe, expect, it } from 'vitest';
import {
  accountsReceivableOf,
  matchesReceivableSearch,
  type ReceivableCustomer,
  type ReceivableDebt,
} from '@pos/core/receivable-figures';

const now = new Date('2026-12-28T15:00:00.000Z');

const person = (id: string, firstName: string, lastName: string, extra: Partial<ReceivableCustomer> = {}): ReceivableCustomer => ({
  id,
  firstName,
  lastName,
  document: null,
  documentType: null,
  phone: null,
  isActive: true,
  ...extra,
});

const marta = person('c1', 'Marta', 'Gómez', { document: '1047392115', documentType: 'CC', phone: '300 482 1937' });
const rosa = person('c2', 'Rosa', 'Díaz', { phone: '3015528841' });
const jorge = person('c3', 'Jorge', 'Pineda');
const clavo = person('c4', 'Ferretería', 'El Clavo', { isActive: false });

const debt = (customer: ReceivableCustomer | null, balance: number, dueDate: string | null, date = '2026-11-01'): ReceivableDebt => ({
  customer,
  balance,
  dueDate,
  date,
});

describe('cuentas por cobrar: el ejemplo de referencia del spec #893', () => {
  const debts = [debt(marta, 80_000, '2026-12-12'), debt(marta, 120_000, '2027-01-02'), debt(marta, 50_000, '2027-01-20')];

  it('el propietario ve $250.000 por cobrar: $80.000 vencidos y $120.000 en los próximos 7 días', () => {
    const { summary, customers } = accountsReceivableOf(debts, now);
    expect(summary).toEqual({
      total: 250_000,
      overdue: 80_000,
      customers: 1,
      overdueCustomers: 1,
      withoutCustomer: null,
      openingBalances: null,
      upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 120_000, count: 1 },
    });
    expect(customers).toEqual([{ customer: marta, balance: 250_000, overdue: 80_000, salesCount: 3, openingBalancesCount: 0, oldestDueDate: '2026-12-12' }]);
  });

  it('lo de Centro solo: $130.000, $80.000 vencidos y nada en los próximos 7 días', () => {
    const { summary } = accountsReceivableOf([debts[0]!, debts[2]!], now);
    expect(summary.total).toBe(130_000);
    expect(summary.overdue).toBe(80_000);
    expect(summary.upcoming.amount).toBe(0);
    expect(summary.upcoming.count).toBe(0);
  });
});

describe('cuentas por cobrar: filas y orden', () => {
  it('primero lo vencido, del vencimiento más viejo al más nuevo; después lo demás por vencimiento, sin fecha al final', () => {
    const { customers } = accountsReceivableOf(
      [
        debt(jorge, 350_000, '2026-12-31'),
        debt(marta, 80_000, '2026-12-12'),
        debt(null, 180_000, '2026-12-18'),
        debt(rosa, 300_000, '2026-11-27'),
        debt(rosa, 150_000, '2027-01-10'),
        debt(clavo, 640_000, '2026-10-02'),
        debt(person('c5', 'Sin', 'Fecha'), 10_000, null),
      ],
      now,
    );
    expect(customers.map((row) => row.customer?.firstName ?? 'Sin cliente')).toEqual([
      'Ferretería',
      'Rosa',
      'Marta',
      'Sin cliente',
      'Jorge',
      'Sin',
    ]);
    expect(customers[1]).toMatchObject({ balance: 450_000, overdue: 300_000, salesCount: 2, oldestDueDate: '2026-11-27' });
    expect(customers.at(-1)).toMatchObject({ overdue: 0, oldestDueDate: null });
  });

  it('las ventas sin cliente van juntas en una sola fila', () => {
    const { summary, customers } = accountsReceivableOf(
      [debt(null, 180_000, '2026-12-18'), debt(null, 80_000, '2027-01-03')],
      now,
    );
    expect(customers).toEqual([{ customer: null, balance: 260_000, overdue: 180_000, salesCount: 2, openingBalancesCount: 0, oldestDueDate: '2026-12-18' }]);
    expect(summary.customers).toBe(1);
    expect(summary.withoutCustomer).toEqual({ balance: 260_000, overdue: 180_000 });
  });

  it('lo que vence hoy no está vencido y cuenta en los próximos 7 días; lo del día 8 no', () => {
    const { summary } = accountsReceivableOf(
      [debt(marta, 1_000, '2026-12-28'), debt(marta, 2_000, '2027-01-04'), debt(marta, 4_000, '2027-01-05'), debt(marta, 8_000, '2026-12-27')],
      now,
    );
    expect(summary.overdue).toBe(8_000);
    expect(summary.upcoming).toMatchObject({ amount: 3_000, count: 2 });
    expect(summary.total).toBe(15_000);
  });

  it('suma en centavos, sin errores de coma flotante', () => {
    const { summary } = accountsReceivableOf([debt(marta, 0.1, '2026-12-01'), debt(rosa, 0.2, '2026-12-01')], now);
    expect(summary.total).toBe(0.3);
    expect(summary.overdue).toBe(0.3);
  });

  it('sin saldos no hay filas y todo queda en cero', () => {
    expect(accountsReceivableOf([debt(marta, 0, '2026-12-01')], now)).toEqual({
      summary: {
        total: 0,
        overdue: 0,
        customers: 0,
        overdueCustomers: 0,
        withoutCustomer: null,
        openingBalances: null,
        upcoming: { from: '2026-12-28', to: '2027-01-04', amount: 0, count: 0 },
      },
      customers: [],
    });
  });
});

describe('cuentas por cobrar: búsqueda', () => {
  it.each([
    ['marta', true],
    ['GOMEZ', true],
    ['marta gómez', true],
    ['1047392', true],
    ['1.047.392', true],
    ['300 482', true],
    ['3004821937', true],
    ['rosa', false],
    ['555', false],
  ])('%s encuentra a Marta: %s', (search, found) => {
    expect(matchesReceivableSearch(marta, search)).toBe(found);
  });

  it('la fila Sin cliente se encuentra por su nombre', () => {
    expect(matchesReceivableSearch(null, 'sin cli')).toBe(true);
    expect(matchesReceivableSearch(null, 'marta')).toBe(false);
  });

  it('una búsqueda en blanco encuentra a todos', () => {
    expect(matchesReceivableSearch(rosa, '  ')).toBe(true);
  });
});

describe('cuentas por cobrar: saldos iniciales (#900)', () => {
  it('suman en el total, lo vencido y los próximos 7 días, y se cuentan aparte de las ventas', () => {
    const { summary, customers } = accountsReceivableOf(
      [
        debt(clavo, 400_000, '2026-10-02'),
        { ...debt(clavo, 240_000, '2026-12-30'), kind: 'OPENING_BALANCE' },
        { ...debt(clavo, 90_000, '2026-11-15'), kind: 'OPENING_BALANCE' },
      ],
      now,
    );

    expect(summary).toMatchObject({
      total: 730_000,
      overdue: 490_000,
      openingBalances: { balance: 330_000, overdue: 90_000, count: 2 },
      upcoming: { amount: 240_000, count: 1 },
    });
    expect(customers).toEqual([
      { customer: clavo, balance: 730_000, overdue: 490_000, salesCount: 1, openingBalancesCount: 2, oldestDueDate: '2026-10-02' },
    ]);
  });
});
