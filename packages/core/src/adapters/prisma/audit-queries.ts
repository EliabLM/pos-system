import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor, EntryChannel } from '../../domain/actor.js';
import { businessDayBounds, businessDayStart } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import {
  costChangeProductIds,
  describeAuditEntry,
  EVENT_LABELS,
  referencedIds,
  referencedNameIds,
  UNKNOWN_EVENT_LABEL,
} from './audit-descriptions.js';
import type { AuditEvent } from './audit.js';

export { AUDIT_EVENTS, type AuditEvent } from './audit.js';

export type AuditChannel = EntryChannel | 'ASSISTANT';

export interface AuditEntryView {
  id: string;
  createdAt: Date;
  event: AuditEvent | null;
  eventLabel: string | null;
  description: string;
  user: { id: string; name: string } | null;
  channel: AuditChannel | null;
  assistant: { name: string; domain: string | null } | null;
}

export interface AuditLogFilters {
  event?: AuditEvent | undefined;
  userId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

type AuditReadDb = Pick<
  PrismaClient,
  | 'auditLog'
  | 'product'
  | 'user'
  | 'sale'
  | 'cashRegister'
  | 'category'
  | 'brand'
  | 'unitMeasure'
  | 'paymentMethod'
  | 'seller'
  | 'customer'
  | 'supplier'
  | 'store'
  | 'expenseCategory'
  | 'systemConfig'
  | 'purchase'
  | 'organization'
>;

type Named = { id: string; name: string };

async function catalogNames(db: AuditReadDb, actor: Actor, rows: Row[]): Promise<Named[]> {
  const ids = [
    ...new Set(
      rows.flatMap((row) => [
        ...(row.targetId && row.targetType !== 'user' && row.targetType !== 'invitation' && UUID.test(row.targetId)
          ? [row.targetId]
          : []),
        ...referencedNameIds(row.newValues),
        ...referencedNameIds(row.oldValues),
      ]),
    ),
  ].filter((id) => UUID.test(id));
  if (ids.length === 0) return [];
  const where = { id: { in: ids }, organizationId: actor.organizationId };
  const select = { id: true, name: true } as const;
  const lists = await Promise.all([
    db.category.findMany({ where, select }),
    db.brand.findMany({ where, select }),
    db.unitMeasure.findMany({ where, select }),
    db.paymentMethod.findMany({ where, select }),
    db.seller.findMany({ where, select }),
    db.supplier.findMany({ where, select }),
    db.store.findMany({ where, select }),
    db.cashRegister.findMany({ where, select }),
    db.expenseCategory.findMany({ where, select }),
    db.customer
      .findMany({ where, select: { id: true, firstName: true, lastName: true } })
      .then((rows) => rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}`.trim() }))),
    db.systemConfig
      .findMany({ where, select: { id: true, key: true } })
      .then((rows) => rows.map((row) => ({ id: row.id, name: row.key }))),
    db.purchase
      .findMany({ where, select: { id: true, purchaseNumber: true } })
      .then((rows) => rows.map((row) => ({ id: row.id, name: row.purchaseNumber }))),
    db.organization
      .findMany({ where: { id: { in: ids.filter((id) => id === actor.organizationId) } }, select })
      .then((rows) => rows),
  ]);
  return lists.flat();
}

const include = { user: { select: { id: true, name: true } } } satisfies Prisma.AuditLogInclude;
type Row = Prisma.AuditLogGetPayload<{ include: typeof include }>;

const NEWEST_FIRST = [
  { sequence: { sort: 'desc', nulls: 'last' } },
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.AuditLogOrderByWithRelationInput[];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
};

function channelOf(metadata: Record<string, unknown>): Pick<AuditEntryView, 'channel' | 'assistant'> {
  const { channel } = metadata;
  if (channel === 'WEB' || channel === 'APP') return { channel, assistant: null };
  if (channel !== 'ASSISTANT') return { channel: null, assistant: null };
  const { name, clientId } = asObject(metadata.assistant);
  return {
    channel,
    assistant: {
      name: typeof name === 'string' ? name : 'Asistente',
      domain: typeof clientId === 'string' ? hostOf(clientId) : null,
    },
  };
}

async function toEntries(db: AuditReadDb, actor: Actor, rows: Row[]): Promise<AuditEntryView[]> {
  const targetIds = (type: string) =>
    rows.flatMap((row) => (row.targetType === type && row.targetId ? [row.targetId] : []));
  const valuesOf = (key: 'saleId' | 'cashRegisterId') =>
    rows.flatMap((row) => [...referencedIds(row.newValues, key), ...referencedIds(row.oldValues, key)]);
  const saleIds = [...new Set([...targetIds('sale'), ...valuesOf('saleId')])];
  const registerIds = [...new Set(valuesOf('cashRegisterId'))];
  const [products, users, sales, registers, catalog] = await Promise.all([
    db.product.findMany({
      where: {
        id: {
          in: [
            ...targetIds('product'),
            ...rows.flatMap((row) => [
              ...costChangeProductIds(row.newValues),
              ...referencedNameIds(row.newValues),
              ...referencedNameIds(row.oldValues),
            ]),
          ].filter((id) => UUID.test(id)),
        },
        organizationId: actor.organizationId,
      },
      select: { id: true, name: true },
    }),
    db.user.findMany({
      where: { id: { in: targetIds('user') }, memberships: { some: { organizationId: actor.organizationId } } },
      select: { id: true, name: true },
    }),
    saleIds.length === 0
      ? []
      : db.sale.findMany({
          where: { id: { in: saleIds }, organizationId: actor.organizationId },
          select: { id: true, saleNumber: true, total: true },
        }),
    registerIds.length === 0
      ? []
      : db.cashRegister.findMany({
          where: { id: { in: registerIds }, organizationId: actor.organizationId },
          select: { id: true, name: true },
        }),
    catalogNames(db, actor, rows),
  ]);
  const names = new Map([...catalog, ...products, ...users].map((target) => [target.id, target.name]));
  const saleById = new Map(sales.map((sale) => [sale.id, { saleNumber: sale.saleNumber, total: sale.total.toNumber() }]));
  const registerById = new Map(registers.map((register) => [register.id, register.name]));

  return rows.map((row) => {
    const metadata = asObject(row.metadata);
    const code = typeof metadata.event === 'string' ? metadata.event : null;
    const event = code && code in EVENT_LABELS ? (code as AuditEvent) : null;
    const [registerId] = [...referencedIds(row.newValues, 'cashRegisterId'), ...referencedIds(row.oldValues, 'cashRegisterId')];
    return {
      id: row.id,
      createdAt: row.createdAt,
      event,
      eventLabel: event ? EVENT_LABELS[event] : UNKNOWN_EVENT_LABEL,
      description: describeAuditEntry({
        event,
        targetName: (row.targetId && names.get(row.targetId)) || null,
        oldValues: row.oldValues,
        newValues: row.newValues,
        productNames: names,
        names,
        sales: saleById,
        targetId: row.targetId,
        registerName: (registerId && registerById.get(registerId)) || null,
      }),
      user: row.user,
      ...channelOf(metadata),
    };
  });
}

const whereOf = (actor: Actor, { event, userId, from, to }: AuditLogFilters): Prisma.AuditLogWhereInput => ({
  organizationId: actor.organizationId,
  ...(event ? { metadata: { path: ['event'], equals: event } } : {}),
  ...(userId ? { actorUserId: userId } : {}),
  ...(from || to
    ? {
        createdAt: {
          ...(from ? { gte: businessDayStart(from) } : {}),
          ...(to ? { lt: businessDayBounds(to).lt } : {}),
        },
      }
    : {}),
});

export async function listAuditLogs(
  db: AuditReadDb,
  actor: Actor,
  filters: AuditLogFilters,
  page: PageRequest,
): Promise<Page<AuditEntryView>> {
  assertOwner(actor);
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id)
      ? await db.auditLog.findFirst({ where: { organizationId: actor.organizationId, id }, select: { id: true } })
      : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await db.auditLog.findMany({
    where: whereOf(actor, filters),
    include,
    orderBy: NEWEST_FIRST,
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const visible = next.slice(0, page.limit);
  const last = visible.at(-1);
  return {
    data: await toEntries(db, actor, visible),
    nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null,
  };
}

export async function findAuditLogs(
  db: AuditReadDb,
  actor: Actor,
  page: { skip: number; take: number },
): Promise<{ entries: AuditEntryView[]; total: number }> {
  assertOwner(actor);
  const where = whereOf(actor, {});
  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ where, include, orderBy: NEWEST_FIRST, ...page }),
  ]);
  return { entries: await toEntries(db, actor, rows), total };
}
