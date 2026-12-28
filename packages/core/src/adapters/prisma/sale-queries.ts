import { Prisma, type PrismaClient, type SaleStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { isPastDue } from '../../domain/receivable-figures.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from '../../domain/errors.js';
import { paymentLockReason } from '../../domain/sale-access.js';
import { isBeforeRecoveryDay, isRecoveredPayment, recoveryDateMessage, writeOffFigures, type WriteOffFigures } from '../../domain/write-off-figures.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';

type SaleDb = Pick<PrismaClient, 'sale'>;

export const SALE_NOT_FOUND_MESSAGE = 'Venta no encontrada';
export const COLLECTED_PAYMENT = {
  isDeleted: false,
  paymentMethod: { type: { not: 'CREDIT' } },
} satisfies Prisma.SalePaymentWhereInput;
export const OTHER_STORE_SALES_MESSAGE = 'Solo puedes ver las ventas de tu tienda asignada';

export function saleScope(actor: Actor, storeId?: string): { organizationId: string; storeId?: string } {
  if (actor.role === 'ADMIN') {
    if (!actor.storeId) throw new RuleError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
    return { organizationId: actor.organizationId, storeId: actor.storeId };
  }
  return { organizationId: actor.organizationId, ...(storeId ? { storeId } : {}) };
}

export const AS_CREDIT: SaleStatus[] = ['PENDING', 'OVERDUE'];

export const ACTIVE_WRITE_OFF = { undoneAt: null } satisfies Prisma.ReceivableWriteOffWhereInput;

export const NOT_WRITTEN_OFF = { writeOffs: { none: ACTIVE_WRITE_OFF } } satisfies Prisma.SaleWhereInput;

export const activeWriteOff = {
  where: ACTIVE_WRITE_OFF,
  select: { id: true, reason: true, markedAt: true, markedBy: { select: { id: true, name: true } } },
  take: 1,
} satisfies Prisma.Sale$writeOffsArgs;

export async function assertRecoveryDate(
  db: Pick<PrismaClient, 'receivableWriteOff'>,
  target: { saleId: string } | { customerOpeningBalanceId: string },
  payment: { paymentDate: Date | undefined; createdAt?: Date },
): Promise<void> {
  if (!payment.paymentDate) return;
  const active = await db.receivableWriteOff.findFirst({ where: { ...target, ...ACTIVE_WRITE_OFF }, select: { markedAt: true, undoneAt: true } });
  if (!active) return;
  if (payment.createdAt && !isRecoveredPayment({ createdAt: payment.createdAt }, active)) return;
  if (isBeforeRecoveryDay(payment.paymentDate, active)) throw new RuleError('INVALID', recoveryDateMessage(active));
}

export type ActiveWriteOff = Prisma.ReceivableWriteOffGetPayload<{ select: typeof activeWriteOff.select }>;

export type RecoveredWriteOff = ActiveWriteOff & WriteOffFigures;

export const withFigures = (
  writeOff: ActiveWriteOff,
  total: Prisma.Decimal,
  payments: { amount: Prisma.Decimal; createdAt: Date }[],
): RecoveredWriteOff => ({
  ...writeOff,
  ...writeOffFigures(
    total.toNumber(),
    { markedAt: writeOff.markedAt, undoneAt: null },
    payments.map((payment) => ({ amount: payment.amount.toNumber(), createdAt: payment.createdAt })),
  ),
});

export function overdueWhere(now: Date = new Date()) {
  return {
    status: { in: AS_CREDIT },
    dueDate: { lt: businessDayStart(businessDayKey(now)) },
    total: { gt: 0 },
    ...NOT_WRITTEN_OFF,
  } satisfies Prisma.SaleWhereInput;
}

export function isOverdue(
  sale: { status: SaleStatus; total: Prisma.Decimal; dueDate: Date | null; writeOffs: unknown[] },
  now: Date = new Date(),
): boolean {
  return (
    AS_CREDIT.includes(sale.status) &&
    Number(sale.total) > 0 &&
    !!sale.dueDate &&
    sale.writeOffs.length === 0 &&
    isPastDue(businessDayKey(sale.dueDate), now)
  );
}

interface MoneyOfSale {
  status: SaleStatus;
  total: Prisma.Decimal;
  dueDate: Date | null;
  salePayments: { amount: Prisma.Decimal }[];
  writeOffs: unknown[];
}

export interface SaleBalance {
  paid: Prisma.Decimal;
  balance: Prisma.Decimal;
  overdue: boolean;
}

export function balanceOf(sale: MoneyOfSale): SaleBalance {
  const zero = sale.total.minus(sale.total);
  const paid = sale.salePayments.reduce((sum, payment) => sum.plus(payment.amount), zero);
  const owed = sale.total.minus(paid);
  const balance = sale.status === 'CANCELLED' || owed.lessThan(zero) ? zero : owed;
  return { paid, balance, overdue: isOverdue(sale) };
}

export const listSelect = {
  id: true,
  saleNumber: true,
  status: true,
  saleDate: true,
  dueDate: true,
  total: true,
  store: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  customer: { select: { id: true, firstName: true, lastName: true } },
  user: { select: { id: true, name: true } },
  salePayments: { where: COLLECTED_PAYMENT, select: { amount: true, createdAt: true } },
  pendingSale: { select: { id: true } },
  writeOffs: activeWriteOff,
  _count: { select: { saleItems: { where: { isDeleted: false } } } },
} satisfies Prisma.SaleSelect;

export type SaleListItem = Prisma.SaleGetPayload<{ select: typeof listSelect }> &
  SaleBalance & { writeOff: RecoveredWriteOff | null };

export const listWriteOffOf = (sale: {
  status: SaleStatus;
  total: Prisma.Decimal;
  writeOffs: ActiveWriteOff[];
  salePayments: { amount: Prisma.Decimal; createdAt: Date }[];
}): RecoveredWriteOff | null => {
  const active = sale.status === 'CANCELLED' ? null : (sale.writeOffs[0] ?? null);
  return active && withFigures(active, sale.total, sale.salePayments);
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaleListStatus = 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';

export interface SaleListFilters {
  from?: string | undefined;
  to?: string | undefined;
  status?: SaleListStatus | undefined;
  storeId?: string | undefined;
  customerId?: string | undefined;
  search?: string | undefined;
  minTotal?: number | undefined;
  maxTotal?: number | undefined;
}

function statusWhere(status: SaleListStatus, now: Date): Prisma.SaleWhereInput {
  if (status === 'PAID' || status === 'CANCELLED') return { status };
  if (status === 'CREDIT') return { status: { in: AS_CREDIT } };
  return overdueWhere(now);
}

const dateWhere = ({ from, to }: SaleListFilters): Prisma.SaleWhereInput =>
  from || to
    ? {
        saleDate: {
          ...(from ? { gte: businessDayStart(from) } : {}),
          ...(to ? { lt: businessDayBounds(to).lt } : {}),
        },
      }
    : {};

const totalWhere = ({ minTotal, maxTotal }: SaleListFilters): Prisma.SaleWhereInput =>
  minTotal !== undefined || maxTotal !== undefined
    ? {
        total: {
          ...(minTotal !== undefined ? { gte: minTotal } : {}),
          ...(maxTotal !== undefined ? { lte: maxTotal } : {}),
        },
      }
    : {};

function searchWhere(search: string | undefined): Prisma.SaleWhereInput {
  if (!search) return {};
  const contains = { contains: search, mode: 'insensitive' as const };
  return {
    OR: [
      { saleNumber: contains },
      { notes: contains },
      { customer: { OR: [{ firstName: contains }, { lastName: contains }, { email: contains }] } },
    ],
  };
}

const NEWEST_FIRST: Prisma.SaleOrderByWithRelationInput[] = [{ saleDate: 'desc' }, { id: 'desc' }];

export async function salesAfterCursor<Row extends { id: string }>(
  db: SaleDb,
  scope: Prisma.SaleWhereInput,
  page: PageRequest,
  read: (paging: {
    orderBy: Prisma.SaleOrderByWithRelationInput[];
    take: number;
    cursor?: { id: string };
  }) => Promise<Row[]>,
): Promise<Page<Row>> {
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.sale.findFirst({ where: { ...scope, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await read({
    orderBy: NEWEST_FIRST,
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null };
}

export async function listSales(
  db: SaleDb,
  actor: Actor,
  filters: SaleListFilters,
  page: PageRequest,
): Promise<Page<SaleListItem>> {
  if (actor.role === 'ADMIN' && actor.storeId && filters.storeId && filters.storeId !== actor.storeId) {
    throw new RuleError('FORBIDDEN', OTHER_STORE_SALES_MESSAGE);
  }
  const scope = { ...saleScope(actor, filters.storeId), isDeleted: false };
  const { data, nextCursor } = await salesAfterCursor(db, scope, page, (paging) =>
    db.sale.findMany({ where: listWhere(actor, filters, new Date()), select: listSelect, ...paging }),
  );
  return { data: data.map((sale) => ({ ...sale, ...balanceOf(sale), writeOff: listWriteOffOf(sale) })), nextCursor };
}

function listWhere(actor: Actor, filters: SaleListFilters, now: Date): Prisma.SaleWhereInput {
  return {
    ...saleScope(actor, filters.storeId),
    isDeleted: false,
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    AND: [
      dateWhere(filters),
      filters.status ? statusWhere(filters.status, now) : {},
      totalWhere(filters),
      searchWhere(filters.search),
    ],
  };
}

export interface OverdueReceivable {
  total: Prisma.Decimal;
  salesCount: number;
  customersCount: number;
  withoutCustomerCount: number;
}

export async function overdueReceivable(
  db: SaleDb,
  where: Prisma.SaleWhereInput,
  now: Date = new Date(),
): Promise<OverdueReceivable> {
  const sales = await db.sale.findMany({
    where: { AND: [where, overdueWhere(now)] },
    select: {
      status: true,
      total: true,
      dueDate: true,
      customerId: true,
      salePayments: { where: COLLECTED_PAYMENT, select: { amount: true } },
      writeOffs: activeWriteOff,
    },
  });
  const customers = new Set(sales.flatMap((sale) => (sale.customerId ? [sale.customerId] : [])));
  return {
    total: sales.reduce((sum, sale) => sum.plus(balanceOf(sale).balance), new Prisma.Decimal(0)),
    salesCount: sales.length,
    customersCount: customers.size,
    withoutCustomerCount: sales.filter((sale) => !sale.customerId).length,
  };
}

export async function listOverdueTotal(
  db: SaleDb,
  actor: Actor,
  filters: SaleListFilters,
  now: Date = new Date(),
): Promise<OverdueReceivable | null> {
  if (filters.status !== 'OVERDUE') return null;
  if (actor.role === 'ADMIN' && actor.storeId && filters.storeId && filters.storeId !== actor.storeId) {
    throw new RuleError('FORBIDDEN', OTHER_STORE_SALES_MESSAGE);
  }
  return overdueReceivable(db, listWhere(actor, filters, now), now);
}

export type SaleRecord<Include extends Prisma.SaleInclude> = Prisma.SaleGetPayload<{ include: Include }> & {
  overdue: boolean;
};

function withOverdue<Include extends Prisma.SaleInclude>(sale: Parameters<typeof isOverdue>[0]): SaleRecord<Include> {
  return { ...sale, overdue: isOverdue(sale) } as unknown as SaleRecord<Include>;
}

export async function findSaleRecord<Include extends Prisma.SaleInclude & { writeOffs: typeof activeWriteOff }>(
  db: SaleDb,
  actor: Actor,
  by: { id: string } | { storeId: string; saleNumber: string },
  include: Include,
): Promise<SaleRecord<Include> | null> {
  const scope = saleScope(actor);
  if ('storeId' in by && scope.storeId && by.storeId !== scope.storeId) return null;
  const sale = await db.sale.findFirst({ where: { ...by, ...scope, isDeleted: false }, include });
  return sale && withOverdue<Include>(sale as unknown as Parameters<typeof isOverdue>[0]);
}

export const saleDetailInclude = {
  store: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  customer: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      document: true,
      documentType: true,
    },
  },
  user: { select: { id: true, name: true } },
  pendingSale: { select: { id: true } },
  writeOffs: activeWriteOff,
  saleItems: {
    where: { isDeleted: false },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          sku: true,
          image: true,
          description: true,
          volume: true,
          alcoholGrade: true,
          size: true,
          color: true,
          unitMeasure: { select: { abbreviation: true } },
        },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  salePayments: {
    where: { isDeleted: false },
    include: { paymentMethod: { select: { id: true, name: true, type: true } }, shift: { select: { status: true, openedById: true } } },
    orderBy: [{ paymentDate: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.SaleInclude;

export type SaleWithRelations = Prisma.SaleGetPayload<{ include: typeof saleDetailInclude }>;

export type SaleDetail = Omit<SaleWithRelations, 'salePayments'> &
  SaleBalance & {
    cashInClosedShifts: Prisma.Decimal;
    salePayments: (SaleWithRelations['salePayments'][number] & { lockReason: string | null; recovered: boolean })[];
    writeOff: RecoveredWriteOff | null;
  };

export async function findSale(db: SaleDb, actor: Actor, id: string): Promise<SaleDetail | null> {
  const sale = await findSaleRecord(db, actor, { id }, saleDetailInclude);
  if (!sale) return null;
  const cashInClosedShifts = sale.salePayments
    .filter(
      (payment) =>
        sale.status !== 'CANCELLED' && payment.paymentMethod.type === 'CASH' && payment.shift.status === 'CLOSED',
    )
    .reduce((sum, payment) => sum.plus(payment.amount), sale.total.minus(sale.total));
  const collected = sale.salePayments.filter((payment) => payment.paymentMethod.type !== 'CREDIT');
  const active = sale.status === 'CANCELLED' ? null : (sale.writeOffs[0] ?? null);
  const writeOff = active && withFigures(active, sale.total, collected);
  const salePayments = sale.salePayments.map((payment) => ({
    ...payment,
    lockReason: paymentLockReason(actor, payment.shift),
    recovered: !!active && payment.paymentMethod.type !== 'CREDIT' && isRecoveredPayment(payment, { ...active, undoneAt: null }),
  }));
  return { ...sale, salePayments, ...balanceOf({ ...sale, salePayments: collected }), cashInClosedShifts, writeOff };
}
