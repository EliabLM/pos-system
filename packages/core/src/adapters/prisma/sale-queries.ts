import type { Prisma, PrismaClient, SaleStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from '../../domain/errors.js';
import { paymentLockReason } from '../../domain/sale-access.js';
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

export function overdueWhere() {
  return {
    status: { in: AS_CREDIT },
    dueDate: { lt: businessDayStart(businessDayKey(new Date())) },
    total: { gt: 0 },
  } satisfies Prisma.SaleWhereInput;
}

export function isOverdue(sale: { status: SaleStatus; total: Prisma.Decimal; dueDate: Date | null }): boolean {
  return (
    AS_CREDIT.includes(sale.status) &&
    Number(sale.total) > 0 &&
    !!sale.dueDate &&
    businessDayKey(sale.dueDate) < businessDayKey(new Date())
  );
}

interface MoneyOfSale {
  status: SaleStatus;
  total: Prisma.Decimal;
  dueDate: Date | null;
  salePayments: { amount: Prisma.Decimal }[];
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
  salePayments: { where: COLLECTED_PAYMENT, select: { amount: true } },
  pendingSale: { select: { id: true } },
} satisfies Prisma.SaleSelect;

export type SaleListItem = Prisma.SaleGetPayload<{ select: typeof listSelect }> & SaleBalance;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaleListStatus = 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';

export interface SaleListFilters {
  from?: string | undefined;
  to?: string | undefined;
  status?: SaleListStatus | undefined;
  storeId?: string | undefined;
}

function statusWhere(status: SaleListStatus): Prisma.SaleWhereInput {
  if (status === 'PAID' || status === 'CANCELLED') return { status };
  if (status === 'CREDIT') return { status: { in: AS_CREDIT } };
  return overdueWhere();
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
    db.sale.findMany({
      where: {
        ...scope,
        AND: [dateWhere(filters), filters.status ? statusWhere(filters.status) : {}],
      },
      select: listSelect,
      ...paging,
    }),
  );
  return { data: data.map((sale) => ({ ...sale, ...balanceOf(sale) })), nextCursor };
}

export interface SaleSearchFilters {
  storeId?: string | undefined;
  customerId?: string | undefined;
  userId?: string | undefined;
  status?: SaleStatus | undefined;
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
  search?: string | undefined;
  minAmount?: number | undefined;
  maxAmount?: number | undefined;
}

function searchWhere(scope: Prisma.SaleWhereInput, filters: SaleSearchFilters): Prisma.SaleWhereInput {
  const { customerId, userId, status, dateFrom, dateTo, search, minAmount, maxAmount } = filters;
  const where: Prisma.SaleWhereInput = { ...scope };
  if (customerId) where.customerId = customerId;
  if (userId) where.userId = userId;
  if (status) where.AND = statusWhere(status === 'PENDING' ? 'CREDIT' : status);
  if (dateFrom || dateTo) {
    where.saleDate = { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) };
  }
  if (minAmount !== undefined || maxAmount !== undefined) {
    where.total = {
      ...(minAmount !== undefined ? { gte: minAmount } : {}),
      ...(maxAmount !== undefined ? { lte: maxAmount } : {}),
    };
  }
  if (search) {
    const contains = { contains: search, mode: 'insensitive' as const };
    where.OR = [
      { saleNumber: contains },
      { notes: contains },
      { customer: { OR: [{ firstName: contains }, { lastName: contains }, { email: contains }] } },
    ];
  }
  return where;
}

export type SaleRecord<Include extends Prisma.SaleInclude> = Prisma.SaleGetPayload<{ include: Include }> & {
  overdue: boolean;
};

function withOverdue<Include extends Prisma.SaleInclude>(sale: Parameters<typeof isOverdue>[0]): SaleRecord<Include> {
  return { ...sale, overdue: isOverdue(sale) } as unknown as SaleRecord<Include>;
}

export async function findSales<Include extends Prisma.SaleInclude>(
  db: SaleDb,
  actor: Actor,
  filters: SaleSearchFilters,
  { include, includeDeleted = false, ...page }: PageRequest & { include: Include; includeDeleted?: boolean },
): Promise<Page<SaleRecord<Include>>> {
  const scope: Prisma.SaleWhereInput = {
    ...saleScope(actor, filters.storeId),
    isDeleted: includeDeleted && actor.role === 'OWNER' ? undefined : false,
  };
  const { data, nextCursor } = await salesAfterCursor(db, scope, page, (paging) =>
    db.sale.findMany({ where: searchWhere(scope, filters), include, ...paging }),
  );
  return { data: data.map((sale) => withOverdue<Include>(sale)), nextCursor };
}

export async function findSaleRecord<Include extends Prisma.SaleInclude>(
  db: SaleDb,
  actor: Actor,
  by: { id: string } | { storeId: string; saleNumber: string },
  include: Include,
): Promise<SaleRecord<Include> | null> {
  const scope = saleScope(actor);
  if ('storeId' in by && scope.storeId && by.storeId !== scope.storeId) return null;
  const sale = await db.sale.findFirst({ where: { ...by, ...scope, isDeleted: false }, include });
  return sale && withOverdue<Include>(sale);
}

export const saleDetailInclude = {
  store: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  customer: { select: { id: true, firstName: true, lastName: true } },
  user: { select: { id: true, name: true } },
  pendingSale: { select: { id: true } },
  saleItems: {
    where: { isDeleted: false },
    include: { product: { select: { id: true, name: true, sku: true } } },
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
    salePayments: (SaleWithRelations['salePayments'][number] & { lockReason: string | null })[];
    cashInClosedShifts: Prisma.Decimal;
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
  const salePayments = sale.salePayments.map((payment) => ({
    ...payment,
    lockReason: paymentLockReason(actor, payment.shift),
  }));
  return { ...sale, salePayments, ...balanceOf({ ...sale, salePayments: collected }), cashInClosedShifts };
}
