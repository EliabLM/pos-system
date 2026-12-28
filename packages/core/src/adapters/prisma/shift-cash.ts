import { CashMovementType, PaymentType, Prisma } from '../../generated/prisma/client.js';

export async function expectedCash(
  db: Pick<Prisma.TransactionClient, 'salePayment' | 'cashMovement'>,
  shift: { id: string; base: Prisma.Decimal },
): Promise<Prisma.Decimal> {
  const [cashPayments, movementTotals] = await Promise.all([
    db.salePayment.findMany({
      where: {
        shiftId: shift.id,
        isDeleted: false,
        paymentMethod: { type: PaymentType.CASH },
        OR: [{ sale: { isDeleted: false, status: { not: 'CANCELLED' } } }, { customerOpeningBalanceId: { not: null } }],
      },
      select: { amount: true },
    }),
    db.cashMovement.groupBy({ by: ['type'], where: { shiftId: shift.id }, _sum: { amount: true } }),
  ]);
  const netMovements = movementTotals.reduce(
    (sum, movement) =>
      movement.type === CashMovementType.DEPOSIT
        ? sum.plus(movement._sum.amount ?? 0)
        : sum.minus(movement._sum.amount ?? 0),
    new Prisma.Decimal(0),
  );
  return cashPayments.reduce((sum, payment) => sum.plus(payment.amount), shift.base).plus(netMovements);
}

export async function lockShift(tx: Prisma.TransactionClient, organizationId: string, shiftId: string): Promise<boolean> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "cash_shifts"
    WHERE "id" = ${shiftId}::uuid AND "organization_id" = ${organizationId}::uuid
    FOR UPDATE`;
  return locked.length > 0;
}
