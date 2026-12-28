import { describe, expect, it } from 'vitest';
import {
  allocateReceivable,
  receivableTotal,
  sameReceivableAllocation,
  type AllocatableReceivable,
} from '@pos/core/receivable-allocation';

const debt = (id: string, balance: number, dueDate: string | null, date = '2026-11-01'): AllocatableReceivable => ({
  id,
  balance,
  dueDate,
  date,
});

const marta = [debt('v3', 50_000, '2027-01-20', '2026-12-23'), debt('v1', 80_000, '2026-12-12', '2026-11-28'), debt('v2', 120_000, '2027-01-02', '2026-12-18')];

describe('abono repartido entre las ventas de un cliente (#899)', () => {
  it('el ejemplo de #893: $150.000 quedan en $80.000 a la venta 1 y $70.000 a la 2, y la 3 no recibe nada', () => {
    expect(allocateReceivable(marta, 150_000)).toEqual([
      { id: 'v1', balance: 80_000, amount: 80_000, remaining: 0 },
      { id: 'v2', balance: 120_000, amount: 70_000, remaining: 50_000 },
      { id: 'v3', balance: 50_000, amount: 0, remaining: 50_000 },
    ]);
    expect(receivableTotal(marta)).toBe(250_000);
  });

  it('lo que no tiene vencimiento va al final, y los empates van por la fecha de la venta', () => {
    const debts = [
      debt('sin-fecha', 10_000, null, '2026-01-01'),
      debt('nueva', 20_000, '2026-12-20', '2026-12-10'),
      debt('vieja', 30_000, '2026-12-20', '2026-12-01'),
    ];

    expect(allocateReceivable(debts, 55_000)).toEqual([
      { id: 'vieja', balance: 30_000, amount: 30_000, remaining: 0 },
      { id: 'nueva', balance: 20_000, amount: 20_000, remaining: 0 },
      { id: 'sin-fecha', balance: 10_000, amount: 5_000, remaining: 5_000 },
    ]);
  });

  it('dos ventas del mismo día y el mismo vencimiento van por la hora de la venta, como en la cuenta del cliente', () => {
    const debts = [
      debt('a-tarde', 10_000, '2026-12-20', '2026-12-10T21:00:00.000Z'),
      debt('b-manana', 10_000, '2026-12-20', '2026-12-10T13:00:00.000Z'),
    ];

    expect(allocateReceivable(debts, 15_000).map((line) => [line.id, line.amount])).toEqual([
      ['b-manana', 10_000],
      ['a-tarde', 5_000],
    ]);
  });

  it('con centavos reparte exacto y nunca pasa del saldo de cada venta', () => {
    const lines = allocateReceivable([debt('a', 0.1, '2026-12-01'), debt('b', 0.2, '2026-12-02')], 0.3);

    expect(lines).toEqual([
      { id: 'a', balance: 0.1, amount: 0.1, remaining: 0 },
      { id: 'b', balance: 0.2, amount: 0.2, remaining: 0 },
    ]);
  });

  it('un monto mayor que lo que debe se reparte hasta el saldo y lo que sobra no se asigna', () => {
    expect(allocateReceivable(marta, 300_000).map((line) => line.amount)).toEqual([80_000, 120_000, 50_000]);
  });

  it('las ventas sin saldo no salen en el reparto', () => {
    expect(allocateReceivable([debt('pagada', 0, '2026-12-01'), debt('debe', 5_000, '2026-12-02')], 5_000)).toEqual([
      { id: 'debe', balance: 5_000, amount: 5_000, remaining: 0 },
    ]);
  });

  it('el reparto enviado es el mismo si coinciden las ventas, el orden y los montos', () => {
    const lines = allocateReceivable(marta, 150_000);

    expect(sameReceivableAllocation(lines, [{ saleId: 'v1', amount: 80_000 }, { saleId: 'v2', amount: 70_000 }])).toBe(true);
    expect(sameReceivableAllocation(lines, [{ saleId: 'v1', amount: 50_000 }, { saleId: 'v2', amount: 100_000 }])).toBe(false);
    expect(sameReceivableAllocation(lines, [{ saleId: 'v2', amount: 70_000 }, { saleId: 'v1', amount: 80_000 }])).toBe(false);
    expect(sameReceivableAllocation(lines, [{ saleId: 'v1', amount: 80_000 }])).toBe(false);
  });
});
