import { CashShiftStatus, type PendingSaleStatus, type Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit, auditValues } from './audit.js';
import { holdAccount } from './removed-account.js';
import { checkSale, holdActiveCustomer, recordSale, type CheckedSale, type CreateSaleInput } from './sales.js';
import { AUTOMATIC_ENTRY_REASON, lockProducts, recordStockLines, stockShortages, type StockShortage } from './stock.js';

export const PENDING_SALE_NOT_FOUND_MESSAGE = 'Venta pendiente no encontrada';
export const ONLY_ADMIN_REQUESTS_MESSAGE = 'Solo un administrador envía una venta para aprobación';
export const STOCK_IS_ENOUGH_MESSAGE = 'Hay stock suficiente: registra la venta sin pedir aprobación';
export const ONLY_REQUESTER_WITHDRAWS_MESSAGE = 'Solo quien pidió la aprobación puede retirarla';
export const WITHDRAWN_REASON = 'Retirada por quien la pidió';
export const SHIFT_CLOSED_REASON = 'Turno cerrado sin aprobación';
export const ONLY_OWNER_DECIDES_MESSAGE = 'Solo el propietario decide sobre las ventas por aprobar';
export const SHIFT_CLOSING_NO_APPROVAL_MESSAGE = 'No se puede aprobar: el turno de quien la pidió está en cierre';
export const SHIFT_CLOSED_NO_APPROVAL_MESSAGE = 'No se puede aprobar: el turno de quien la pidió ya se cerró';
export const REQUESTER_REMOVED_MESSAGE = 'No se puede aprobar: la cuenta de quien la pidió está dada de baja';
export const PRODUCT_GONE_MESSAGE = 'Un producto de esta venta ya no existe: recházala';
export const ONLY_OWNER_APPROVES_STOCK_MESSAGE = 'Solo el propietario aprueba una venta sin stock';

const NOT_PENDING_MESSAGES: Record<Exclude<PendingSaleStatus, 'PENDING'>, string> = {
  APPROVED: 'Esta venta ya fue aprobada',
  REJECTED: 'Esta venta ya fue rechazada por el propietario',
  CANCELLED: 'Esta venta ya está cancelada',
};

export type PendingSaleInput = Omit<CreateSaleInput, 'saleDate'>;

const pendingSaleData = (
  actor: Actor,
  sale: CheckedSale,
  input: Pick<CreateSaleInput, 'status' | 'dueDate' | 'notes'>,
) => ({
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
});

export async function requestSaleApproval(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: PendingSaleInput,
): Promise<{ id: string }> {
  if (actor.role !== 'ADMIN') throw new RuleError('FORBIDDEN', ONLY_ADMIN_REQUESTS_MESSAGE);
  const sale = await checkSale(tx, actor, input);
  const shortages = await stockShortages(tx, actor.organizationId, sale.lines);
  if (shortages.length === 0) throw new RuleError('CONFLICT', STOCK_IS_ENOUGH_MESSAGE);

  const pending = await tx.pendingSale.create({ data: pendingSaleData(actor, sale, input), select: { id: true } });

  await audit(tx, actor, 'sale.approval_requested', {
    targetType: 'pending_sale',
    targetId: pending.id,
    storeId: sale.storeId,
    newValues: auditValues({
      status: 'PENDING',
      storeId: sale.storeId,
      cashRegisterId: sale.cashRegisterId,
      shiftId: sale.shiftId,
      sellerId: sale.sellerId,
      customerId: sale.customerId,
      saleStatus: input.status,
      dueDate: input.status === 'PENDING' ? (input.dueDate ?? null) : null,
      notes: input.notes ?? null,
      total: sale.total,
      items: sale.lines.map((line) => ({
        productId: line.productId,
        unitMeasureId: line.unitMeasureId ?? null,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        subtotal: line.subtotal,
      })),
      payments: sale.payments.map((payment) => ({
        paymentMethodId: payment.paymentMethodId,
        amount: payment.amount,
        reference: payment.reference ?? null,
      })),
      shortages: shortages.map(({ productId, requested, available }) => ({ productId, requested, available })),
    }),
  });
  return pending;
}

export const pendingSaleInclude = {
  store: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  customer: { select: { id: true, firstName: true, lastName: true } },
  sale: { select: { saleNumber: true } },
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
  shortages: StockShortage[];
};

type PendingSaleDb = Pick<PrismaClient, 'pendingSale' | 'product'>;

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

export async function findPendingSale(db: PendingSaleDb, actor: Actor, id: string): Promise<PendingSaleRecord | null> {
  const sale = await db.pendingSale.findFirst({ where: { ...visibleTo(actor), id }, include: pendingSaleInclude });
  if (!sale) return null;
  const [record] = await withShortages(db, actor, [sale]);
  return record ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listPendingSales(
  db: PendingSaleDb,
  actor: Actor,
  filters: { status?: PendingSaleStatus | undefined; storeId?: string | undefined },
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
    where: {
      ...scope,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.storeId ? { storeId: filters.storeId } : {}),
    },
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

const requireOwner = (actor: Actor) => {
  if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', ONLY_OWNER_DECIDES_MESSAGE);
};

export async function countPendingSales(db: Pick<PrismaClient, 'pendingSale'>, actor: Actor): Promise<number> {
  requireOwner(actor);
  return db.pendingSale.count({ where: { organizationId: actor.organizationId, status: 'PENDING' } });
}

async function lockWaiting(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  const [locked] = await tx.$queryRaw<{ status: PendingSaleStatus }[]>`
    SELECT "status"::text AS "status" FROM "pending_sales"
    WHERE "id" = ${id}::uuid AND "organization_id" = ${actor.organizationId}::uuid
    FOR UPDATE`;
  if (!locked) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
  if (locked.status !== 'PENDING') throw new RuleError('CONFLICT', NOT_PENDING_MESSAGES[locked.status]);
}

export async function approvePendingSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
): Promise<{ saleId: string; entries: { productId: string; quantity: number }[] }> {
  requireOwner(actor);
  const where = { id, organizationId: actor.organizationId };
  const pending = await tx.pendingSale.findFirst({ where, include: { items: true, payments: true } });
  if (!pending) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
  const requester = await holdAccount(tx, pending.requestedById);
  const [shift] = await tx.$queryRaw<{ status: CashShiftStatus; cashRegisterId: string }[]>`
    SELECT "status"::text AS "status", "cash_register_id"::text AS "cashRegisterId" FROM "cash_shifts"
    WHERE "id" = ${pending.shiftId}::uuid AND "organization_id" = ${actor.organizationId}::uuid
    FOR SHARE`;
  await lockWaiting(tx, actor, id);
  if (shift?.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_CLOSING_NO_APPROVAL_MESSAGE);
  if (!shift || shift.status !== CashShiftStatus.OPEN) {
    throw new RuleError('CONFLICT', SHIFT_CLOSED_NO_APPROVAL_MESSAGE);
  }

  if (requester.isDeleted) throw new RuleError('CONFLICT', REQUESTER_REMOVED_MESSAGE);
  if (pending.customerId) await holdActiveCustomer(tx, actor.organizationId, pending.customerId, 'CONFLICT');

  const lines = [...pending.items]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((item) => ({
      productId: item.productId,
      unitMeasureId: item.unitMeasureId,
      quantity: item.quantity,
      listPrice: item.unitPrice,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
    }));
  const payments = pending.payments.map(({ paymentMethodId, amount, reference, notes }) => ({
    paymentMethodId,
    amount,
    reference,
    notes,
  }));
  let entries: MissingEntry[] = [];
  const sale = await recordSale(
    tx,
    { ...actor, userId: pending.requestedById, role: 'ADMIN', storeId: pending.storeId, channel: undefined },
    {
      storeId: pending.storeId,
      sellerId: pending.sellerId,
      customerId: pending.customerId,
      shiftId: pending.shiftId,
      cashRegisterId: shift.cashRegisterId,
      lines,
      total: pending.total,
      payments,
      paid: payments.reduce((sum, payment) => sum.plus(payment.amount), pending.total.minus(pending.total)),
    },
    { status: pending.saleStatus === 'PAID' ? 'PAID' : 'PENDING', dueDate: pending.dueDate, notes: pending.notes },
    {
      beforeStockOut: async ({ id: saleId }) => {
        entries = await recordMissingEntries(tx, actor, { storeId: pending.storeId, saleId, lines });
      },
      productGone: new RuleError('CONFLICT', PRODUCT_GONE_MESSAGE),
      decidedBy: actor,
    },
  );

  await tx.pendingSale.update({
    where,
    data: { status: 'APPROVED', saleId: sale.id, resolvedById: actor.userId, resolvedAt: new Date() },
  });
  await auditApproval(tx, actor, { id, storeId: pending.storeId, total: pending.total, sale, entries, requested: true });
  return { saleId: sale.id, entries: entries.map(({ productId, quantity }) => ({ productId, quantity })) };
}

interface MissingEntry {
  productId: string;
  quantity: number;
  stock: number;
}

const auditApproval = (
  tx: Prisma.TransactionClient,
  actor: Actor,
  approval: {
    id: string;
    storeId: string;
    total: Prisma.Decimal;
    sale: { id: string; saleNumber: string };
    entries: MissingEntry[];
    requested: boolean;
  },
) =>
  audit(tx, actor, 'sale.approval_approved', {
    targetType: 'pending_sale',
    targetId: approval.id,
    storeId: approval.storeId,
    oldValues: {
      ...(approval.requested ? { status: 'PENDING' } : {}),
      stock: approval.entries.map(({ productId, stock }) => ({ productId, stock })),
    },
    newValues: auditValues({
      status: 'APPROVED',
      saleId: approval.sale.id,
      saleNumber: approval.sale.saleNumber,
      total: approval.total,
      entries: approval.entries.map(({ productId, quantity }) => ({ productId, quantity })),
    }),
  });

export async function createSaleApprovingShortages(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: CreateSaleInput,
): Promise<{ id: string; saleNumber: string; entries: { productId: string; quantity: number }[] }> {
  if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', ONLY_OWNER_APPROVES_STOCK_MESSAGE);
  const checked = await checkSale(tx, actor, input);
  let entries: MissingEntry[] = [];
  const sale = await recordSale(tx, actor, checked, input, {
    beforeStockOut: async ({ id: saleId }) => {
      entries = await recordMissingEntries(tx, actor, { storeId: checked.storeId, saleId, lines: checked.lines });
    },
    productGone: new RuleError('CONFLICT', PRODUCT_GONE_MESSAGE),
  });
  const recorded = entries.map(({ productId, quantity }) => ({ productId, quantity }));
  if (entries.length === 0) return { ...sale, entries: recorded };

  const { id } = await tx.pendingSale.create({
    data: {
      ...pendingSaleData(actor, checked, input),
      status: 'APPROVED',
      saleId: sale.id,
      resolvedById: actor.userId,
      resolvedAt: new Date(),
    },
    select: { id: true },
  });
  await auditApproval(tx, actor, { id, storeId: checked.storeId, total: checked.total, sale, entries, requested: false });
  return { ...sale, entries: recorded };
}

async function recordMissingEntries(
  tx: Prisma.TransactionClient,
  actor: Actor,
  sale: { storeId: string; saleId: string; lines: { productId: string; quantity: number }[] },
): Promise<MissingEntry[]> {
  const requested = new Map<string, number>();
  for (const line of sale.lines) requested.set(line.productId, (requested.get(line.productId) ?? 0) + line.quantity);
  const productIds = [...requested.keys()].sort();
  const locked = await lockProducts(tx, actor.organizationId, productIds);
  if (locked.length !== productIds.length) throw new RuleError('CONFLICT', PRODUCT_GONE_MESSAGE);
  const entries = locked.flatMap((product) => {
    const missing = (requested.get(product.id) ?? 0) - product.current_stock;
    return missing > 0 ? [{ productId: product.id, quantity: missing, stock: product.current_stock }] : [];
  });
  await recordStockLines(
    tx,
    actor,
    entries.map(({ productId, quantity }) => ({
      productId,
      quantity,
      storeId: sale.storeId,
      type: 'IN' as const,
      reason: AUTOMATIC_ENTRY_REASON,
      reference: sale.saleId,
    })),
  );
  return entries;
}

export async function rejectPendingSale(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  requireOwner(actor);
  await lockWaiting(tx, actor, id);
  const { storeId } = await tx.pendingSale.update({
    where: { id, organizationId: actor.organizationId },
    data: { status: 'REJECTED', resolvedById: actor.userId, resolvedAt: new Date() },
    select: { storeId: true },
  });
  await audit(tx, actor, 'sale.approval_rejected', {
    targetType: 'pending_sale',
    targetId: id,
    storeId,
    oldValues: { status: 'PENDING' },
    newValues: { status: 'REJECTED' },
  });
}
