import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor, EntryChannel } from '../../domain/actor.js';
import { businessDayBounds, businessDayStart } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { describeAuditEntry, EVENT_LABELS } from './audit-descriptions.js';
import type { AuditEvent } from './audit.js';

/**
 * Reading the audit trail (#27, #358), the owner's only: the administrator runs
 * a single store and does not supervise the organization. What comes out is
 * ready to show; `targetId` and the raw values stay here (an invitation id is
 * the secret of its link).
 */
export { AUDIT_EVENTS, type AuditEvent } from './audit.js';

export type AuditChannel = EntryChannel | 'ASSISTANT';

export interface AuditEntryView {
  id: string;
  createdAt: Date;
  event: AuditEvent | null;
  /** The event in Spanish. */
  eventLabel: string | null;
  /** One line in Spanish with the key data; empty when the label says it all. */
  description: string;
  /** Who did it; null when that user no longer exists. */
  user: { id: string; name: string } | null;
  /** null in the rows written before the channel was recorded (#358). */
  channel: AuditChannel | null;
  /**
   * The assistant of channel `ASSISTANT`. The name is whatever the assistant
   * says it is; the domain of its `client_id` is where its metadata really
   * comes from (#335).
   */
  assistant: { name: string; domain: string | null } | null;
}

export interface AuditLogFilters {
  event?: AuditEvent | undefined;
  /** Who did it. */
  userId?: string | undefined;
  /** Business days (`YYYY-MM-DD`), both included. */
  from?: string | undefined;
  to?: string | undefined;
}

type AuditReadDb = Pick<PrismaClient, 'auditLog' | 'product' | 'user'>;

const include = { user: { select: { id: true, name: true } } } satisfies Prisma.AuditLogInclude;
type Row = Prisma.AuditLogGetPayload<{ include: typeof include }>;

const NEWEST_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.AuditLogOrderByWithRelationInput[];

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

/** The rows with the names of what they are about, looked up only inside the organization. */
async function toEntries(db: AuditReadDb, actor: Actor, rows: Row[]): Promise<AuditEntryView[]> {
  const targetIds = (type: string) =>
    rows.flatMap((row) => (row.targetType === type && row.targetId ? [row.targetId] : []));
  const [products, users] = await Promise.all([
    db.product.findMany({
      where: { id: { in: targetIds('product') }, organizationId: actor.organizationId },
      select: { id: true, name: true },
    }),
    db.user.findMany({
      where: { id: { in: targetIds('user') }, memberships: { some: { organizationId: actor.organizationId } } },
      select: { id: true, name: true },
    }),
  ]);
  const names = new Map([...products, ...users].map((target) => [target.id, target.name]));

  return rows.map((row) => {
    const metadata = asObject(row.metadata);
    const event = typeof metadata.event === 'string' ? (metadata.event as AuditEvent) : null;
    return {
      id: row.id,
      createdAt: row.createdAt,
      event,
      eventLabel: (event && EVENT_LABELS[event]) ?? null,
      description: describeAuditEntry({
        event,
        targetName: (row.targetId && names.get(row.targetId)) || null,
        oldValues: row.oldValues,
        newValues: row.newValues,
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

/**
 * One page of the trail, newest first. The cursor carries the id of the last
 * entry seen, and PostgreSQL compares its time with all its precision.
 */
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
    // One more says there is a next page; another one, the cursor's own row.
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

/** The trail as the web reads it: numbered pages, newest first. */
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
