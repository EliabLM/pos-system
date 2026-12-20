import type { AuditAction, AuditTheme, Prisma } from '../../generated/prisma/client.js';
import type { ActorChannel } from '../../domain/actor.js';

export type { AuditTheme };

interface EventDeclaration {
  action: AuditAction;
  theme: AuditTheme;
}

const EVENTS = {
  'auth.login': { action: 'LOGIN', theme: 'USERS' },
  'auth.logout': { action: 'LOGOUT', theme: 'USERS' },
  'invitation.created': { action: 'CREATE', theme: 'USERS' },
  'invitation.cancelled': { action: 'DELETE', theme: 'USERS' },
  'invitation.accepted': { action: 'CREATE', theme: 'USERS' },
  'user.role_changed': { action: 'ROLE_CHANGE', theme: 'USERS' },
  'user.password_changed': { action: 'PASSWORD_CHANGE', theme: 'USERS' },
  'user.removed': { action: 'SOFT_DELETE', theme: 'USERS' },
  'user.restored': { action: 'RESTORE', theme: 'USERS' },
  'sale.created': { action: 'CREATE', theme: 'SALES' },
  'sale.updated': { action: 'UPDATE', theme: 'SALES' },
  'sale.cancelled': { action: 'UPDATE', theme: 'SALES' },
  'sale.discount_applied': { action: 'UPDATE', theme: 'SALES' },
  'sale.price_raised': { action: 'UPDATE', theme: 'SALES' },
  'sale.approval_requested': { action: 'CREATE', theme: 'SALES' },
  'sale.approval_withdrawn': { action: 'UPDATE', theme: 'SALES' },
  'sale.approval_cancelled': { action: 'UPDATE', theme: 'SALES' },
  'sale.approval_approved': { action: 'UPDATE', theme: 'SALES' },
  'sale.approval_rejected': { action: 'UPDATE', theme: 'SALES' },
  'sale_payment.created': { action: 'CREATE', theme: 'SALES' },
  'sale_payment.updated': { action: 'UPDATE', theme: 'SALES' },
  'sale_payment.deleted': { action: 'SOFT_DELETE', theme: 'SALES' },
  'shift.opened': { action: 'CREATE', theme: 'CASH' },
  'shift.counted': { action: 'UPDATE', theme: 'CASH' },
  'shift.closed': { action: 'UPDATE', theme: 'CASH' },
  'cash_movement.created': { action: 'CREATE', theme: 'CASH' },
  'stock.adjusted': { action: 'UPDATE', theme: 'INVENTORY' },
  'purchase.received': { action: 'UPDATE', theme: 'PURCHASES' },
  'purchase.cancelled': { action: 'UPDATE', theme: 'PURCHASES' },
  'product.price_changed': { action: 'UPDATE', theme: 'CATALOG' },
  'expense.created': { action: 'CREATE', theme: 'EXPENSES' },
  'expense.updated': { action: 'UPDATE', theme: 'EXPENSES' },
  'expense.deleted': { action: 'SOFT_DELETE', theme: 'EXPENSES' },
  'expense_category.created': { action: 'CREATE', theme: 'EXPENSES' },
  'expense_category.updated': { action: 'UPDATE', theme: 'EXPENSES' },
  'expense_category.deleted': { action: 'SOFT_DELETE', theme: 'EXPENSES' },
  'assistant.sale_created': { action: 'CREATE', theme: 'SALES' },
  'assistant.payment_added': { action: 'CREATE', theme: 'SALES' },
  'assistant.shift_opened': { action: 'CREATE', theme: 'CASH' },
  'assistant.cash_movement_recorded': { action: 'CREATE', theme: 'CASH' },
} as const satisfies Record<string, EventDeclaration>;

export type AuditEvent = keyof typeof EVENTS;

export const AUDIT_EVENTS = Object.keys(EVENTS) as [AuditEvent, ...AuditEvent[]];

export const READ_ONLY_EVENTS = [
  'assistant.sale_created',
  'assistant.payment_added',
  'assistant.shift_opened',
  'assistant.cash_movement_recorded',
] as const satisfies readonly AuditEvent[];

export const AUDIT_THEMES = [
  'SALES',
  'CASH',
  'INVENTORY',
  'PURCHASES',
  'EXPENSES',
  'CATALOG',
  'USERS',
  'BUSINESS',
] as const satisfies readonly AuditTheme[];

export const themeOf = (event: AuditEvent): AuditTheme => EVENTS[event].theme;

export interface AuditActor {
  userId: string;
  organizationId: string | null;
  channel?: ActorChannel | undefined;
}

const channelMetadata = (channel: ActorChannel | undefined) => {
  if (!channel) return {};
  if (channel.kind !== 'ASSISTANT') return { channel: channel.kind };
  return { channel: channel.kind, assistant: { clientId: channel.clientId, name: channel.clientName } };
};

export interface AuditData {
  targetType: string;
  targetId?: string | null;
  storeId?: string | null;
  oldValues?: Prisma.InputJsonObject;
  newValues?: Prisma.InputJsonObject;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export type AuditDb = Pick<Prisma.TransactionClient, 'auditLog'>;

export const audit = async (
  db: AuditDb,
  actor: AuditActor,
  event: AuditEvent,
  data: AuditData
): Promise<void> => {
  await db.auditLog.create({
    data: {
      ...data,
      actorUserId: actor.userId,
      organizationId: actor.organizationId,
      action: EVENTS[event].action,
      theme: EVENTS[event].theme,
      metadata: { event, ...channelMetadata(actor.channel) },
    },
  });
};

export const auditSafely = async (...args: Parameters<typeof audit>): Promise<void> => {
  try {
    await audit(...args);
  } catch (error) {
    console.error(`Error writing audit event ${args[2]}:`, error);
  }
};

export type AuditValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | Prisma.Decimal
  | readonly AuditValue[]
  | { readonly [key: string]: AuditValue };

export type AuditValues = Readonly<Record<string, AuditValue>>;

type Json = Prisma.InputJsonValue | null;

const isDecimal = (value: AuditValue): value is Prisma.Decimal =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as { toNumber?: unknown }).toNumber === 'function';

const toJson = (value: AuditValue): Json => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (isDecimal(value)) return value.toNumber();
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === 'object') return auditValues(value as AuditValues);
  return value as string | number | boolean;
};

export const auditValues = (values: AuditValues): Prisma.InputJsonObject =>
  Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [[key, toJson(value)]])),
  );

export const auditChanges = (
  before: AuditValues,
  after: AuditValues,
): { oldValues: Prisma.InputJsonObject; newValues: Prisma.InputJsonObject } | null => {
  const previous = auditValues(before);
  const next = auditValues(after);
  const changed = Object.keys(next).filter(
    (key) => JSON.stringify(previous[key] ?? null) !== JSON.stringify(next[key] ?? null),
  );
  if (changed.length === 0) return null;
  return {
    oldValues: Object.fromEntries(changed.map((key) => [key, previous[key] ?? null])),
    newValues: Object.fromEntries(changed.map((key) => [key, next[key] ?? null])),
  };
};

export const auditChange = async (
  db: AuditDb,
  actor: AuditActor,
  event: AuditEvent,
  data: Omit<AuditData, 'oldValues' | 'newValues'>,
  before: AuditValues,
  after: AuditValues,
): Promise<boolean> => {
  const changes = auditChanges(before, after);
  if (!changes) return false;
  await audit(db, actor, event, { ...data, ...changes });
  return true;
};
