import type { Prisma, PrismaClient, SaleStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { NO_ASSIGNED_STORE_MESSAGE, RuleError } from '../../domain/errors.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';

/**
 * Reads of the ventas (GLOSSARY.md), shared by the web and the API (ADR 0002).
 * The rules live here once:
 * - only the actor's organization, never what was deleted (an OWNER may ask for it on the web);
 * - an ADMIN only reads the sales of its assigned store; without one, none;
 * - the saldo por cobrar is the total minus the payments (0 for a cancelled sale);
 * - vencida is computed: a venta a crédito with something to collect whose due
 *   date is a past business day. A venta a crédito always has something to
 *   collect: the one collected in full is stored PAID.
 *
 * They take the Prisma client of the entry (or a transaction of it), called
 * after `requireActor()` in the same async chain so the tenant reaches it (#26).
 * Only types are imported from Prisma: the unit tests of the web bundle this module.
 */
type SaleDb = Pick<PrismaClient, 'sale'>;

export const SALE_NOT_FOUND_MESSAGE = 'Venta no encontrada';
/** A payment with the «Crédito» method (older sales) is not money collected: it never counts as paid. */
export const COLLECTED_PAYMENT = {
  isDeleted: false,
  paymentMethod: { type: { not: 'CREDIT' } },
} satisfies Prisma.SalePaymentWhereInput;
export const OTHER_STORE_SALES_MESSAGE = 'Solo puedes ver las ventas de tu tienda asignada';

/** Whose sales the actor reads; the OWNER may narrow them to one store. */
export function saleScope(actor: Actor, storeId?: string): { organizationId: string; storeId?: string } {
  if (actor.role === 'ADMIN') {
    if (!actor.storeId) throw new RuleError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
    return { organizationId: actor.organizationId, storeId: actor.storeId };
  }
  return { organizationId: actor.organizationId, ...(storeId ? { storeId } : {}) };
}

/** How a venta a crédito is stored: OVERDUE is an old status nobody has to set. */
export const AS_CREDIT: SaleStatus[] = ['PENDING', 'OVERDUE'];

/**
 * Vencida, as a filter of the database. `isOverdue` is the same rule over a sale
 * already read: change them together. The status says there is something left to
 * collect (Prisma cannot compare a total with a sum of payments).
 */
export function overdueWhere() {
  return {
    status: { in: AS_CREDIT },
    dueDate: { lt: businessDayStart(businessDayKey(new Date())) },
    total: { gt: 0 },
  } satisfies Prisma.SaleWhereInput;
}

/** A venta a crédito whose due date is a past business day. */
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
  /** The collected ones (`COLLECTED_PAYMENT`). */
  salePayments: { amount: Prisma.Decimal }[];
}

export interface SaleBalance {
  /** What its payments add up to. */
  paid: Prisma.Decimal;
  /** Saldo por cobrar: total minus payments; 0 for a cancelled sale. */
  balance: Prisma.Decimal;
  /** A venta a crédito past its due date with something still to collect. */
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
  // The venta pendiente it came from: only a sale Aprobada sin stock has one.
  pendingSale: { select: { id: true } },
} satisfies Prisma.SaleSelect;

export type SaleListItem = Prisma.SaleGetPayload<{ select: typeof listSelect }> & SaleBalance;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `CREDIT` is every venta a crédito; `OVERDUE`, the ones of them that are vencidas. */
export type SaleListStatus = 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';

export interface SaleListFilters {
  /** First and last business day (`YYYY-MM-DD`, America/Bogota) of `saleDate`, both included. */
  from?: string | undefined;
  to?: string | undefined;
  status?: SaleListStatus | undefined;
  /** An ADMIN may only ask for its own. */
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

/** Newest first; the id breaks the ties, so every sale has one place. */
const NEWEST_FIRST: Prisma.SaleOrderByWithRelationInput[] = [{ saleDate: 'desc' }, { id: 'desc' }];

/**
 * One page by cursor of the sales of `scope`. The cursor carries the id of the
 * last sale seen, and PostgreSQL compares its date with all its precision. That
 * sale may no longer match the filters (it was paid meanwhile), so it is dropped
 * only if it comes back. `read` runs the query with these paging arguments.
 */
async function salesAfterCursor<Row extends { id: string }>(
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
    // It must be a sale the actor may read: otherwise it would page from a row outside the scope.
    const anchor = UUID.test(id) ? await db.sale.findFirst({ where: { ...scope, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await read({
    orderBy: NEWEST_FIRST,
    // One more says there is a next page; another one, the cursor's own row.
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null };
}

/** One page of the sales for the API and the app, newest first. */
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

/**
 * The filters of the web's table. Dates are instants.
 * Of the statuses, `PENDING` is every venta a crédito and `OVERDUE` the vencidas,
 * as `CREDIT` and `OVERDUE` of the API.
 */
export interface SaleSearchFilters {
  storeId?: string | undefined;
  customerId?: string | undefined;
  userId?: string | undefined;
  status?: SaleStatus | undefined;
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
  /** Sale number, notes, or the customer's name or email. */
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

/** A sale with the relations the caller asked for, and whether it is vencida. */
export type SaleRecord<Include extends Prisma.SaleInclude> = Prisma.SaleGetPayload<{ include: Include }> & {
  overdue: boolean;
};

function withOverdue<Include extends Prisma.SaleInclude>(sale: Parameters<typeof isOverdue>[0]): SaleRecord<Include> {
  return { ...sale, overdue: isOverdue(sale) } as unknown as SaleRecord<Include>;
}

/** One page of the web's table, newest first, with the relations the web asks for. */
export async function findSales<Include extends Prisma.SaleInclude>(
  db: SaleDb,
  actor: Actor,
  filters: SaleSearchFilters,
  { include, includeDeleted = false, ...page }: PageRequest & { include: Include; includeDeleted?: boolean },
): Promise<Page<SaleRecord<Include>>> {
  const scope: Prisma.SaleWhereInput = {
    ...saleScope(actor, filters.storeId),
    // Only the OWNER sees deleted sales.
    isDeleted: includeDeleted && actor.role === 'OWNER' ? undefined : false,
  };
  const { data, nextCursor } = await salesAfterCursor(db, scope, page, (paging) =>
    db.sale.findMany({ where: searchWhere(scope, filters), include, ...paging }),
  );
  return { data: data.map((sale) => withOverdue<Include>(sale)), nextCursor };
}

/**
 * The sale of an id, or of a number in a store, with the relations the caller
 * asks for; null when the actor may not read it.
 */
export async function findSaleRecord<Include extends Prisma.SaleInclude>(
  db: SaleDb,
  actor: Actor,
  by: { id: string } | { storeId: string; saleNumber: string },
  include: Include,
): Promise<SaleRecord<Include> | null> {
  const scope = saleScope(actor);
  // Another store than the ADMIN's: nothing to look up (its own may have the same number).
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
    include: { paymentMethod: { select: { id: true, name: true, type: true } }, shift: { select: { status: true } } },
    orderBy: [{ paymentDate: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.SaleInclude;

export type SaleWithRelations = Prisma.SaleGetPayload<{ include: typeof saleDetailInclude }>;

export type SaleDetail = SaleWithRelations &
  SaleBalance & {
    /** Cash collected in shifts already closed: what anular would hand back as a devolución; 0 once cancelled. */
    cashInClosedShifts: Prisma.Decimal;
  };

/** A sale the actor may read with its products, payments and balance, or null. */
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
  return { ...sale, ...balanceOf({ ...sale, salePayments: collected }), cashInClosedShifts };
}
