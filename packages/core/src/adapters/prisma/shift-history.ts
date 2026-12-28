import { CashShiftStatus, PaymentType, Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { movementInclude, type CashMovementWithCreator } from './shift-movements.js';
import { SHIFT_IN_CLOSING_MESSAGE, shiftInclude, type ShiftWithRelations } from './shifts.js';

type HistoryDb = Pick<PrismaClient, 'cashShift'>;
type ReportDb = Pick<PrismaClient, 'salePayment' | 'sale' | 'cashMovement' | 'paymentMethod'>;

export interface ShiftHistoryFilters {
  date?: string | undefined;
  cashRegisterId?: string | undefined;
}

const historyWhere = (actor: Actor, { date, cashRegisterId }: ShiftHistoryFilters): Prisma.CashShiftWhereInput => ({
  organizationId: actor.organizationId,
  ...(actor.role === 'ADMIN' ? { openedById: actor.userId } : {}),
  ...(cashRegisterId ? { cashRegisterId } : {}),
  ...(date ? { openedAt: businessDayBounds(date) } : {}),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listShifts(
  db: HistoryDb,
  actor: Actor,
  filters: ShiftHistoryFilters,
  page: PageRequest,
): Promise<Page<ShiftWithRelations>> {
  const where = historyWhere(actor, filters);
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.cashShift.findFirst({ where: { ...where, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await db.cashShift.findMany({
    where,
    include: shiftInclude,
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    take: page.limit + 1,
    ...(after ? { cursor: { id: after }, skip: 1 } : {}),
  });
  const data = rows.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: rows.length > page.limit && last ? encodeCursor([last.id]) : null };
}

export interface ShiftReport {
  shift: ShiftWithRelations;
  paymentTotals: { paymentMethodId: string; name: string; type: PaymentType; total: Prisma.Decimal }[];
  salesCount: number;
  cancelledSales: { id: string; saleNumber: string; total: Prisma.Decimal; cancelledAt: Date | null; afterClose: boolean }[];
  movements: CashMovementWithCreator[];
}

const countedSale = (closedAt: Date | null): Prisma.SaleWhereInput => ({
  isDeleted: false,
  OR: [{ status: { not: 'CANCELLED' } }, ...(closedAt ? [{ cancelledAt: { gt: closedAt } }] : [])],
});

export async function buildShiftReport(db: ReportDb, shift: ShiftWithRelations): Promise<ShiftReport> {
  const closedAt = shift.status === CashShiftStatus.CLOSED ? shift.closedAt : null;
  const [groupedPayments, salesCount, cancelled, movements] = await Promise.all([
    db.salePayment.groupBy({
      by: ['paymentMethodId'],
      where: {
        shiftId: shift.id,
        isDeleted: false,
        OR: [{ sale: countedSale(closedAt) }, { customerOpeningBalanceId: { not: null } }],
      },
      _sum: { amount: true },
    }),
    db.sale.count({ where: { shiftId: shift.id, ...countedSale(closedAt) } }),
    db.sale.findMany({
      where: { shiftId: shift.id, isDeleted: false, status: 'CANCELLED' },
      select: { id: true, saleNumber: true, total: true, cancelledAt: true },
      orderBy: [{ saleNumber: 'asc' }],
    }),
    db.cashMovement.findMany({
      where: { shiftId: shift.id },
      include: movementInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const methods = await db.paymentMethod.findMany({
    where: { id: { in: groupedPayments.map((payment) => payment.paymentMethodId) } },
    select: { id: true, name: true, type: true },
  });
  const methodById = new Map(methods.map((method) => [method.id, method]));

  const paymentTotals = groupedPayments
    .map((payment) => {
      const method = methodById.get(payment.paymentMethodId);
      return {
        paymentMethodId: payment.paymentMethodId,
        name: method?.name ?? 'Método de pago',
        type: method?.type ?? PaymentType.OTHER,
        total: payment._sum.amount ?? new Prisma.Decimal(0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const cancelledSales = cancelled.map((sale) => ({
    ...sale,
    afterClose: closedAt !== null && sale.cancelledAt !== null && sale.cancelledAt > closedAt,
  }));

  return { shift, paymentTotals, salesCount, cancelledSales, movements };
}

export async function getShiftReport(db: HistoryDb & ReportDb, actor: Actor, shiftId: string): Promise<ShiftReport> {
  const shift = await db.cashShift.findFirst({
    where: { id: shiftId, organizationId: actor.organizationId },
    include: shiftInclude,
  });
  if (!shift) throw new RuleError('NOT_FOUND', 'Turno no encontrado');
  if (actor.role === 'ADMIN' && shift.openedById !== actor.userId) {
    throw new RuleError('FORBIDDEN', 'Solo puedes ver los reportes de tus turnos');
  }
  if (shift.status !== CashShiftStatus.CLOSED) {
    throw new RuleError(
      'CONFLICT',
      shift.status === CashShiftStatus.CLOSING
        ? `${SHIFT_IN_CLOSING_MESSAGE}. Ciérralo para ver el reporte`
        : 'El turno sigue abierto. Cierra el turno para ver el reporte',
    );
  }
  return buildShiftReport(db, shift);
}
