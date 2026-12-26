import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor, EntryChannel } from '../../domain/actor.js';
import { businessDayBounds, businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import {
  costChangeProductIds,
  describeAuditEntry,
  EVENT_LABELS,
  referencedIds,
  referencedNameIds,
  type AuditPurchase,
  UNKNOWN_EVENT_LABEL,
} from './audit-descriptions.js';
import { AUDIT_EVENTS, themeOf, type AuditEvent, type AuditTheme } from './audit.js';
import { changesOf, shiftName, THEME_LABELS, UUID, uuidsIn, type AuditChangeView } from './audit-values.js';

export { AUDIT_EVENTS, AUDIT_THEMES, type AuditEvent, type AuditTheme } from './audit.js';
export { describeAuditEntry, EVENT_LABELS, UNKNOWN_EVENT_LABEL } from './audit-descriptions.js';
export { THEME_LABELS, type AuditChangeView } from './audit-values.js';

export type AuditChannel = EntryChannel | 'ASSISTANT';

export interface AuditEntryView {
  id: string;
  createdAt: Date;
  event: AuditEvent | null;
  eventLabel: string | null;
  theme: AuditTheme | null;
  themeLabel: string | null;
  description: string;
  user: { id: string; name: string } | null;
  channel: AuditChannel | null;
  assistant: { name: string; domain: string | null } | null;
}

export interface AuditLink {
  type: 'sale' | 'product' | 'purchase';
  id: string;
  label: string;
  kind?: 'OPENING_BALANCE';
}

export interface AuditEntryDetail extends AuditEntryView {
  changes: AuditChangeView[];
  link: AuditLink | null;
}

export interface AuditLogFilters {
  event?: AuditEvent | undefined;
  theme?: AuditTheme | undefined;
  userId?: string | undefined;
  channel?: AuditChannel | undefined;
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
  | 'supplierPayment'
  | 'supplierDiscount'
  | 'organization'
  | 'cashShift'
  | 'loan'
  | 'loanPayment'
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
    db.loan.findMany({ where, select: { id: true, lender: true } }).then((rows) => rows.map((row) => ({ id: row.id, name: row.lender }))),
    db.loanPayment
      .findMany({ where, select: { id: true, loan: { select: { lender: true } } } })
      .then((rows) => rows.map((row) => ({ id: row.id, name: row.loan.lender }))),
    db.organization
      .findMany({ where: { id: { in: ids.filter((id) => id === actor.organizationId) } }, select })
      .then((rows) => rows),
  ]);
  return lists.flat();
}

const eventOf = (row: { metadata: unknown }): string | null => {
  const { event } = asObject(row.metadata);
  return typeof event === 'string' ? event : null;
};

const include = { user: { select: { id: true, name: true } } } satisfies Prisma.AuditLogInclude;
type Row = Prisma.AuditLogGetPayload<{ include: typeof include }>;

const NEWEST_FIRST = [
  { sequence: { sort: 'desc', nulls: 'last' } },
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.AuditLogOrderByWithRelationInput[];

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

const PURCHASE_EVENT = /^(supplier_payment|supplier_discount|payment_plan)\./;

async function purchasesOf(db: AuditReadDb, actor: Actor, rows: Row[]): Promise<Map<string, AuditPurchase>> {
  const scoped = rows.filter((row) => row.targetId && UUID.test(row.targetId) && PURCHASE_EVENT.test(eventOf(row) ?? ''));
  const idsOf = (type: string) => scoped.flatMap((row) => (row.targetType === type && row.targetId ? [row.targetId] : []));
  const where = (ids: string[]) => ({ id: { in: ids }, organizationId: actor.organizationId });
  const [payments, discounts] = await Promise.all([
    db.supplierPayment.findMany({ where: where(idsOf('supplier_payment')), select: { id: true, purchaseId: true } }),
    db.supplierDiscount.findMany({ where: where(idsOf('supplier_discount')), select: { id: true, purchaseId: true } }),
  ]);
  const parentOf = new Map([...payments, ...discounts].map((child) => [child.id, child.purchaseId]));
  const purchaseIdOf = (row: Row): string | null => {
    if (row.targetType === 'purchase') return row.targetId;
    const recorded = referencedIds(row.newValues, 'purchaseId')[0] ?? referencedIds(row.oldValues, 'purchaseId')[0];
    return (row.targetId && parentOf.get(row.targetId)) || recorded || null;
  };
  const ids = [...new Set(scoped.flatMap((row) => purchaseIdOf(row) ?? []))].filter((id) => UUID.test(id));
  const purchases = ids.length === 0
    ? []
    : await db.purchase.findMany({
        where: where(ids),
        select: { id: true, purchaseNumber: true, kind: true, purchaseDate: true },
      });
  const byId = new Map(
    purchases.map((purchase) => [
      purchase.id,
      { purchaseNumber: purchase.purchaseNumber, kind: purchase.kind, date: businessDayKey(purchase.purchaseDate) },
    ]),
  );
  return new Map(scoped.flatMap((row) => {
    const purchase = byId.get(purchaseIdOf(row) ?? '');
    return purchase ? [[row.id, purchase] as const] : [];
  }));
}

async function toEntries(db: AuditReadDb, actor: Actor, rows: Row[]): Promise<AuditEntryView[]> {
  const targetIds = (type: string) =>
    rows.flatMap((row) => (row.targetType === type && row.targetId ? [row.targetId] : []));
  const valuesOf = (key: 'saleId' | 'cashRegisterId') =>
    rows.flatMap((row) => [...referencedIds(row.newValues, key), ...referencedIds(row.oldValues, key)]);
  const saleIds = [...new Set([...targetIds('sale'), ...valuesOf('saleId')])];
  const registerIds = [...new Set(valuesOf('cashRegisterId'))];
  const [products, users, sales, registers, catalog, purchaseByRow] = await Promise.all([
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
    purchasesOf(db, actor, rows),
  ]);
  const names = new Map([...catalog, ...products, ...users].map((target) => [target.id, target.name]));
  const saleById = new Map(sales.map((sale) => [sale.id, { saleNumber: sale.saleNumber, total: sale.total.toNumber() }]));
  const registerById = new Map(registers.map((register) => [register.id, register.name]));

  return rows.map((row) => {
    const metadata = asObject(row.metadata);
    const code = typeof metadata.event === 'string' ? metadata.event : null;
    const event = code && code in EVENT_LABELS ? (code as AuditEvent) : null;
    const theme = row.theme ?? (event ? themeOf(event) : null);
    const [registerId] = [...referencedIds(row.newValues, 'cashRegisterId'), ...referencedIds(row.oldValues, 'cashRegisterId')];
    return {
      id: row.id,
      createdAt: row.createdAt,
      event,
      eventLabel: event ? EVENT_LABELS[event] : UNKNOWN_EVENT_LABEL,
      theme,
      themeLabel: theme ? THEME_LABELS[theme] : null,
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
        purchase: purchaseByRow.get(row.id) ?? null,
      }),
      user: row.user,
      ...channelOf(metadata),
    };
  });
}

const eventIs = (event: AuditEvent): Prisma.AuditLogWhereInput => ({ metadata: { path: ['event'], equals: event } });

const themeIs = (theme: AuditTheme): Prisma.AuditLogWhereInput => ({
  OR: [{ theme }, { theme: null, OR: AUDIT_EVENTS.filter((event) => themeOf(event) === theme).map(eventIs) }],
});

const whereOf = (actor: Actor, { event, theme, userId, channel, from, to }: AuditLogFilters): Prisma.AuditLogWhereInput => ({
  organizationId: actor.organizationId,
  AND: [
    ...(event ? [eventIs(event)] : []),
    ...(theme ? [themeIs(theme)] : []),
    ...(userId ? [{ actorUserId: userId }] : []),
    ...(channel ? [{ metadata: { path: ['channel'], equals: channel } }] : []),
    ...(from || to
      ? [
          {
            createdAt: {
              ...(from ? { gte: businessDayStart(from) } : {}),
              ...(to ? { lt: businessDayBounds(to).lt } : {}),
            },
          },
        ]
      : []),
  ],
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

const LINKED = ['sale', 'product', 'purchase'] as const;

async function linkOf(db: AuditReadDb, actor: Actor, row: Row): Promise<AuditLink | null> {
  const values = { ...asObject(row.oldValues), ...asObject(row.newValues) };
  const candidates: [string, unknown][] = [
    [row.targetType ?? '', row.targetId],
    ['sale', values.saleId],
    ['product', values.productId],
    ['purchase', values.purchaseId],
  ];
  if (row.targetType === 'supplier_payment' && typeof row.targetId === 'string' && UUID.test(row.targetId)) {
    const payment = await db.supplierPayment.findFirst({
      where: { id: row.targetId, organizationId: actor.organizationId },
      select: { purchaseId: true },
    });
    candidates.push(['purchase', payment?.purchaseId]);
  }
  if (row.targetType === 'supplier_discount' && typeof row.targetId === 'string' && UUID.test(row.targetId)) {
    const discount = await db.supplierDiscount.findFirst({
      where: { id: row.targetId, organizationId: actor.organizationId },
      select: { purchaseId: true },
    });
    candidates.push(['purchase', discount?.purchaseId]);
  }
  for (const [type, id] of candidates) {
    if (typeof id !== 'string' || !UUID.test(id) || !LINKED.some((linked) => linked === type)) continue;
    const where = { id, organizationId: actor.organizationId, isDeleted: false };
    if (type === 'sale') {
      const sale = await db.sale.findFirst({ where, select: { saleNumber: true } });
      if (sale) return { type: 'sale', id, label: sale.saleNumber };
    } else if (type === 'product') {
      const product = await db.product.findFirst({ where, select: { name: true } });
      if (product) return { type: 'product', id, label: product.name };
    } else {
      const purchase = await db.purchase.findFirst({
        where,
        select: { purchaseNumber: true, kind: true, supplier: { select: { name: true } } },
      });
      if (purchase?.kind === 'OPENING_BALANCE') {
        return { type: 'purchase', id, label: purchase.supplier.name, kind: purchase.kind };
      }
      if (purchase) return { type: 'purchase', id, label: purchase.purchaseNumber };
    }
  }
  return null;
}

async function valueNames(db: AuditReadDb, actor: Actor, row: Row): Promise<Map<string, string>> {
  const ids = [...new Set([...uuidsIn(row.oldValues), ...uuidsIn(row.newValues)])];
  if (ids.length === 0) return new Map();
  const where = { id: { in: ids }, organizationId: actor.organizationId };
  const select = { id: true, name: true } as const;
  const lists = await Promise.all([
    db.product.findMany({ where, select }),
    db.category.findMany({ where, select }),
    db.brand.findMany({ where, select }),
    db.unitMeasure.findMany({ where, select }),
    db.paymentMethod.findMany({ where, select }),
    db.seller.findMany({ where, select }),
    db.supplier.findMany({ where, select }),
    db.store.findMany({ where, select }),
    db.cashRegister.findMany({ where, select }),
    db.expenseCategory.findMany({ where, select }),
    db.user.findMany({
      where: { id: { in: ids }, memberships: { some: { organizationId: actor.organizationId } } },
      select,
    }),
    db.customer
      .findMany({ where, select: { id: true, firstName: true, lastName: true } })
      .then((rows) => rows.map((customer) => ({ id: customer.id, name: `${customer.firstName} ${customer.lastName}`.trim() }))),
    db.sale
      .findMany({ where, select: { id: true, saleNumber: true } })
      .then((rows) => rows.map((sale) => ({ id: sale.id, name: sale.saleNumber }))),
    db.purchase
      .findMany({ where, select: { id: true, purchaseNumber: true } })
      .then((rows) => rows.map((purchase) => ({ id: purchase.id, name: purchase.purchaseNumber }))),
    db.loan.findMany({ where, select: { id: true, lender: true } }).then((rows) => rows.map((loan) => ({ id: loan.id, name: loan.lender }))),
    db.cashShift
      .findMany({ where, select: { id: true, openedAt: true, cashRegister: { select: { name: true } } } })
      .then((rows) => rows.map((shift) => ({ id: shift.id, name: shiftName(shift.cashRegister.name, shift.openedAt) }))),
  ]);
  return new Map(lists.flat().map((named) => [named.id, named.name]));
}

export async function getAuditLog(db: AuditReadDb, actor: Actor, id: string): Promise<AuditEntryDetail | null> {
  assertOwner(actor);
  if (!UUID.test(id)) return null;
  const row = await db.auditLog.findFirst({ where: { id, organizationId: actor.organizationId }, include });
  if (!row) return null;
  const [[entry], names, link] = await Promise.all([toEntries(db, actor, [row]), valueNames(db, actor, row), linkOf(db, actor, row)]);
  if (!entry) return null;
  return { ...entry, changes: changesOf(row.oldValues, row.newValues, names), link };
}
