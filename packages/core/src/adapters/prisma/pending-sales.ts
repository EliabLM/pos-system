import type { PendingSaleStatus, Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit } from './audit.js';
import { checkSale, type CreateSaleInput } from './sales.js';
import { stockShortages, type StockShortage } from './stock.js';

/**
 * Venta pendiente de aprobación (GLOSSARY.md, spec #318), shared by the web and
 * the API (ADR 0002). An ADMIN whose sale asks for more units than there are
 * sends it to the owner instead of losing it:
 * - it passes every rule of a sale (`checkSale`) but the stock, in the open
 *   shift of whoever asks, and only when something is short;
 * - it keeps its lines and proposed payments and records nothing else: no sale
 *   number, stock movement or collected payment, so it does not count in the
 *   shift's cash;
 * - the OWNER reads them all; an ADMIN, only the ones it asked for;
 * - only whoever asked withdraws it, while it is pending: it is cancelled;
 * - closing its shift, forced or not, cancels the ones still pending.
 *
 * The status says where it is: pending, approved (`saleId` is the sale it
 * became), rejected or cancelled (`reason` says why). `resolvedBy` and
 * `resolvedAt` say who closed it and when; the audit log keeps the same.
 */
export const PENDING_SALE_NOT_FOUND_MESSAGE = 'Venta pendiente no encontrada';
export const ONLY_ADMIN_REQUESTS_MESSAGE = 'Solo un administrador envía una venta para aprobación';
export const STOCK_IS_ENOUGH_MESSAGE = 'Hay stock suficiente: registra la venta sin pedir aprobación';
export const ONLY_REQUESTER_WITHDRAWS_MESSAGE = 'Solo quien pidió la aprobación puede retirarla';
export const WITHDRAWN_REASON = 'Retirada por quien la pidió';
export const SHIFT_CLOSED_REASON = 'Turno cerrado sin aprobación';

const NOT_PENDING_MESSAGES: Record<Exclude<PendingSaleStatus, 'PENDING'>, string> = {
  APPROVED: 'Esta venta ya fue aprobada',
  REJECTED: 'Esta venta ya fue rechazada por el propietario',
  CANCELLED: 'Esta venta ya está cancelada',
};

/** What an ADMIN sends: a sale, always dated when the owner approves it. */
export type PendingSaleInput = Omit<CreateSaleInput, 'saleDate'>;

/**
 * Keeps the sale as pending inside the caller's transaction and returns its id.
 * Every rule is checked before the first write (ADR 0003).
 */
export async function requestSaleApproval(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: PendingSaleInput,
): Promise<{ id: string }> {
  if (actor.role !== 'ADMIN') throw new RuleError('FORBIDDEN', ONLY_ADMIN_REQUESTS_MESSAGE);
  const sale = await checkSale(tx, actor, input);
  const shortages = await stockShortages(tx, actor.organizationId, sale.lines);
  if (shortages.length === 0) throw new RuleError('CONFLICT', STOCK_IS_ENOUGH_MESSAGE);

  const pending = await tx.pendingSale.create({
    data: {
      organizationId: actor.organizationId,
      storeId: sale.storeId,
      shiftId: sale.shiftId,
      requestedById: actor.userId,
      sellerId: sale.sellerId,
      customerId: sale.customerId,
      saleStatus: input.status,
      dueDate: input.status === 'PENDING' ? (input.dueDate ?? null) : null,
      notes: input.notes ?? null,
      total: sale.total,
      items: {
        create: sale.lines.map((line) => ({
          productId: line.productId,
          unitMeasureId: line.unitMeasureId ?? null,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          subtotal: line.subtotal,
        })),
      },
      payments: {
        create: sale.payments.map((payment) => ({
          paymentMethodId: payment.paymentMethodId,
          amount: payment.amount,
          reference: payment.reference ?? null,
          notes: payment.notes ?? null,
        })),
      },
    },
    select: { id: true },
  });

  await audit(tx, actor, 'sale.approval_requested', {
    targetType: 'pending_sale',
    targetId: pending.id,
    storeId: sale.storeId,
    newValues: {
      total: Number(sale.total),
      shortages: shortages.map(({ productId, requested, available }) => ({ productId, requested, available })),
    },
  });
  return pending;
}

export const pendingSaleInclude = {
  store: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  customer: { select: { id: true, firstName: true, lastName: true } },
  requestedBy: { select: { id: true, name: true } },
  resolvedBy: { select: { id: true, name: true } },
  items: {
    include: { product: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  payments: {
    include: { paymentMethod: { select: { id: true, name: true, type: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.PendingSaleInclude;

export type PendingSaleRecord = Prisma.PendingSaleGetPayload<{ include: typeof pendingSaleInclude }> & {
  /** What is missing now, by product; only while it is pending. */
  shortages: StockShortage[];
};

type PendingSaleDb = Pick<PrismaClient, 'pendingSale' | 'product'>;

/** The pending sales the actor reads: all of them for the OWNER, its own for an ADMIN. */
const visibleTo = (actor: Actor): Prisma.PendingSaleWhereInput => ({
  organizationId: actor.organizationId,
  ...(actor.role === 'OWNER' ? {} : { requestedById: actor.userId }),
});

async function withShortages(
  db: PendingSaleDb,
  actor: Actor,
  sales: Prisma.PendingSaleGetPayload<{ include: typeof pendingSaleInclude }>[],
): Promise<PendingSaleRecord[]> {
  const waiting = sales.filter((sale) => sale.status === 'PENDING');
  const productIds = [...new Set(waiting.flatMap((sale) => sale.items.map((item) => item.productId)))];
  // One read of the stock for the whole page.
  const products =
    productIds.length === 0
      ? []
      : await db.product.findMany({
          where: { id: { in: productIds }, organizationId: actor.organizationId },
          select: { id: true, currentStock: true },
        });
  const current = new Map(products.map((product) => [product.id, Math.max(product.currentStock, 0)]));
  return sales.map((sale) => {
    if (sale.status !== 'PENDING') return { ...sale, shortages: [] };
    const requested = new Map<string, { productName: string; units: number }>();
    for (const item of sale.items) {
      const entry = requested.get(item.productId) ?? { productName: item.product.name, units: 0 };
      requested.set(item.productId, { ...entry, units: entry.units + item.quantity });
    }
    const shortages = [...requested].flatMap(([productId, { productName, units }]) => {
      const available = current.get(productId) ?? 0;
      return units > available ? [{ productId, productName, requested: units, available }] : [];
    });
    return { ...sale, shortages };
  });
}

/** A pending sale the actor may read, with what is missing now, or null. */
export async function findPendingSale(db: PendingSaleDb, actor: Actor, id: string): Promise<PendingSaleRecord | null> {
  const sale = await db.pendingSale.findFirst({ where: { ...visibleTo(actor), id }, include: pendingSaleInclude });
  if (!sale) return null;
  const [record] = await withShortages(db, actor, [sale]);
  return record ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One page of the pending sales the actor reads, newest first; `status` narrows them. */
export async function listPendingSales(
  db: PendingSaleDb,
  actor: Actor,
  filters: { status?: PendingSaleStatus | undefined },
  page: PageRequest,
): Promise<Page<PendingSaleRecord>> {
  const scope = visibleTo(actor);
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.pendingSale.findFirst({ where: { ...scope, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await db.pendingSale.findMany({
    where: { ...scope, ...(filters.status ? { status: filters.status } : {}) },
    include: pendingSaleInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = await withShortages(db, actor, next.slice(0, page.limit));
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null };
}

/**
 * Whoever asked for the approval withdraws it while it is pending: it is
 * cancelled and records nothing. Inside the caller's transaction; the row is
 * locked first, so an approval or a rejection at the same time waits for it.
 */
export async function withdrawPendingSale(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  const [locked] = await tx.$queryRaw<{ status: PendingSaleStatus; requestedById: string; storeId: string }[]>`
    SELECT "status"::text AS "status", "requested_by_id"::text AS "requestedById", "store_id"::text AS "storeId"
    FROM "pending_sales"
    WHERE "id" = ${id}::uuid AND "organization_id" = ${actor.organizationId}::uuid
    FOR UPDATE`;
  if (!locked || (actor.role !== 'OWNER' && locked.requestedById !== actor.userId)) {
    throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
  }
  if (locked.requestedById !== actor.userId) throw new RuleError('FORBIDDEN', ONLY_REQUESTER_WITHDRAWS_MESSAGE);
  if (locked.status !== 'PENDING') throw new RuleError('CONFLICT', NOT_PENDING_MESSAGES[locked.status]);

  await tx.pendingSale.update({
    where: { id, organizationId: actor.organizationId },
    data: { status: 'CANCELLED', reason: WITHDRAWN_REASON, resolvedById: actor.userId, resolvedAt: new Date() },
  });
  await audit(tx, actor, 'sale.approval_withdrawn', {
    targetType: 'pending_sale',
    targetId: id,
    storeId: locked.storeId,
    oldValues: { status: 'PENDING' },
    newValues: { status: 'CANCELLED', reason: WITHDRAWN_REASON },
  });
}

/**
 * The shift is closing: its ventas pendientes de aprobación are cancelled, and
 * whoever closes it is who resolved them. Returns how many. Inside the
 * transaction of the close, which holds the shift row, so no new one lands.
 */
export async function cancelShiftPendingSales(
  tx: Prisma.TransactionClient,
  actor: Actor,
  shiftId: string,
): Promise<number> {
  const cancelled = await tx.pendingSale.updateManyAndReturn({
    where: { organizationId: actor.organizationId, shiftId, status: 'PENDING' },
    data: { status: 'CANCELLED', reason: SHIFT_CLOSED_REASON, resolvedById: actor.userId, resolvedAt: new Date() },
    select: { id: true, storeId: true },
  });
  for (const { id, storeId } of cancelled) {
    await audit(tx, actor, 'sale.approval_cancelled', {
      targetType: 'pending_sale',
      targetId: id,
      storeId,
      oldValues: { status: 'PENDING' },
      newValues: { status: 'CANCELLED', reason: SHIFT_CLOSED_REASON },
    });
  }
  return cancelled.length;
}
