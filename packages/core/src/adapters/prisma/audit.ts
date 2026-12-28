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
  'auth.login_failed': { action: 'LOGIN_FAILED', theme: 'USERS' },
  'report.exported': { action: 'EXPORT', theme: 'BUSINESS' },
  'invitation.created': { action: 'CREATE', theme: 'USERS' },
  'invitation.cancelled': { action: 'DELETE', theme: 'USERS' },
  'invitation.accepted': { action: 'CREATE', theme: 'USERS' },
  'user.role_changed': { action: 'ROLE_CHANGE', theme: 'USERS' },
  'user.password_changed': { action: 'PASSWORD_CHANGE', theme: 'USERS' },
  'user.removed': { action: 'SOFT_DELETE', theme: 'USERS' },
  'user.restored': { action: 'RESTORE', theme: 'USERS' },
  'user.email_verified': { action: 'EMAIL_VERIFIED', theme: 'USERS' },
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
  'customer_collection.opened': { action: 'CREATE', theme: 'SALES' },
  'sale_payment.created': { action: 'CREATE', theme: 'SALES' },
  'sale_payment.updated': { action: 'UPDATE', theme: 'SALES' },
  'sale_payment.deleted': { action: 'SOFT_DELETE', theme: 'SALES' },
  'customer_opening_balance.created': { action: 'CREATE', theme: 'SALES' },
  'customer_opening_balance.updated': { action: 'UPDATE', theme: 'SALES' },
  'customer_opening_balance.deleted': { action: 'SOFT_DELETE', theme: 'SALES' },
  'sale.written_off': { action: 'UPDATE', theme: 'SALES' },
  'sale.write_off_undone': { action: 'UPDATE', theme: 'SALES' },
  'customer_opening_balance.written_off': { action: 'UPDATE', theme: 'SALES' },
  'customer_opening_balance.write_off_undone': { action: 'UPDATE', theme: 'SALES' },
  'shift.opened': { action: 'CREATE', theme: 'CASH' },
  'shift.counted': { action: 'UPDATE', theme: 'CASH' },
  'shift.closed': { action: 'UPDATE', theme: 'CASH' },
  'cash_movement.created': { action: 'CREATE', theme: 'CASH' },
  'stock.adjusted': { action: 'UPDATE', theme: 'INVENTORY' },
  'purchase.received': { action: 'UPDATE', theme: 'PURCHASES' },
  'purchase.cancelled': { action: 'UPDATE', theme: 'PURCHASES' },
  'product.price_changed': { action: 'UPDATE', theme: 'CATALOG' },
  'product.created': { action: 'CREATE', theme: 'CATALOG' },
  'product.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'product.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'category.created': { action: 'CREATE', theme: 'CATALOG' },
  'category.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'category.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'brand.created': { action: 'CREATE', theme: 'CATALOG' },
  'brand.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'brand.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'unit_measure.created': { action: 'CREATE', theme: 'CATALOG' },
  'unit_measure.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'unit_measure.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'payment_method.created': { action: 'CREATE', theme: 'CATALOG' },
  'payment_method.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'payment_method.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'seller.created': { action: 'CREATE', theme: 'CATALOG' },
  'seller.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'seller.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'customer.created': { action: 'CREATE', theme: 'CATALOG' },
  'customer.updated': { action: 'UPDATE', theme: 'CATALOG' },
  'customer.deleted': { action: 'SOFT_DELETE', theme: 'CATALOG' },
  'supplier.created': { action: 'CREATE', theme: 'PURCHASES' },
  'supplier.updated': { action: 'UPDATE', theme: 'PURCHASES' },
  'supplier.deleted': { action: 'SOFT_DELETE', theme: 'PURCHASES' },
  'purchase.created': { action: 'CREATE', theme: 'PURCHASES' },
  'supplier_payment.created': { action: 'CREATE', theme: 'PURCHASES' },
  'supplier_payment.updated': { action: 'UPDATE', theme: 'PURCHASES' },
  'supplier_payment.deleted': { action: 'SOFT_DELETE', theme: 'PURCHASES' },
  'supplier_payment.receipt_added': { action: 'CREATE', theme: 'PURCHASES' },
  'supplier_payment.receipt_removed': { action: 'DELETE', theme: 'PURCHASES' },
  'supplier_discount.created': { action: 'CREATE', theme: 'PURCHASES' },
  'supplier_discount.updated': { action: 'UPDATE', theme: 'PURCHASES' },
  'supplier_discount.deleted': { action: 'SOFT_DELETE', theme: 'PURCHASES' },
  'payment_plan.created': { action: 'CREATE', theme: 'PURCHASES' },
  'payment_plan.updated': { action: 'UPDATE', theme: 'PURCHASES' },
  'payment_plan.removed': { action: 'DELETE', theme: 'PURCHASES' },
  'opening_balance.created': { action: 'CREATE', theme: 'PURCHASES' },
  'opening_balance.updated': { action: 'UPDATE', theme: 'PURCHASES' },
  'opening_balance.deleted': { action: 'SOFT_DELETE', theme: 'PURCHASES' },
  'purchase.still_owed': { action: 'UPDATE', theme: 'PURCHASES' },
  'purchase.still_owed_undone': { action: 'UPDATE', theme: 'PURCHASES' },
  'stock_movement.created': { action: 'CREATE', theme: 'INVENTORY' },
  'stock_movement.deleted': { action: 'DELETE', theme: 'INVENTORY' },
  'store.created': { action: 'CREATE', theme: 'BUSINESS' },
  'store.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'store.deleted': { action: 'SOFT_DELETE', theme: 'BUSINESS' },
  'cash_register.created': { action: 'CREATE', theme: 'BUSINESS' },
  'cash_register.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'business_setting.created': { action: 'CREATE', theme: 'BUSINESS' },
  'business_setting.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'organization.created': { action: 'CREATE', theme: 'BUSINESS' },
  'user.updated': { action: 'UPDATE', theme: 'USERS' },
  'notice_preference.updated': { action: 'UPDATE', theme: 'USERS' },
  'assistant_connection.deleted': { action: 'DELETE', theme: 'USERS' },
  'expense.created': { action: 'CREATE', theme: 'EXPENSES' },
  'expense.updated': { action: 'UPDATE', theme: 'EXPENSES' },
  'expense.deleted': { action: 'SOFT_DELETE', theme: 'EXPENSES' },
  'expense_category.created': { action: 'CREATE', theme: 'EXPENSES' },
  'expense_category.updated': { action: 'UPDATE', theme: 'EXPENSES' },
  'expense_category.deleted': { action: 'SOFT_DELETE', theme: 'EXPENSES' },
  'loan.created': { action: 'CREATE', theme: 'BUSINESS' },
  'loan.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'loan.deleted': { action: 'SOFT_DELETE', theme: 'BUSINESS' },
  'loan.receipt_added': { action: 'CREATE', theme: 'BUSINESS' },
  'loan.receipt_removed': { action: 'DELETE', theme: 'BUSINESS' },
  'loan_plan.created': { action: 'CREATE', theme: 'BUSINESS' },
  'loan_plan.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'loan_plan.removed': { action: 'DELETE', theme: 'BUSINESS' },
  'loan_payment.created': { action: 'CREATE', theme: 'BUSINESS' },
  'loan_payment.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'loan_payment.deleted': { action: 'SOFT_DELETE', theme: 'BUSINESS' },
  'loan_payment.receipt_added': { action: 'CREATE', theme: 'BUSINESS' },
  'loan_payment.receipt_removed': { action: 'DELETE', theme: 'BUSINESS' },
  'loan_plan.replaced': { action: 'UPDATE', theme: 'BUSINESS' },
  'loan_plan.restored': { action: 'UPDATE', theme: 'BUSINESS' },
  'loan_prepayment.created': { action: 'CREATE', theme: 'BUSINESS' },
  'loan_prepayment.updated': { action: 'UPDATE', theme: 'BUSINESS' },
  'loan_prepayment.deleted': { action: 'SOFT_DELETE', theme: 'BUSINESS' },
  'loan_discount.created': { action: 'CREATE', theme: 'BUSINESS' },
  'loan_discount.deleted': { action: 'SOFT_DELETE', theme: 'BUSINESS' },
  'assistant.sale_created': { action: 'CREATE', theme: 'SALES' },
  'assistant.payment_added': { action: 'CREATE', theme: 'SALES' },
  'assistant.shift_opened': { action: 'CREATE', theme: 'CASH' },
  'assistant.cash_movement_recorded': { action: 'CREATE', theme: 'CASH' },
} as const satisfies Record<string, EventDeclaration>;

export type AuditEvent = keyof typeof EVENTS;

export const AUDIT_EVENTS = Object.keys(EVENTS) as [AuditEvent, ...AuditEvent[]];

export const READ_ONLY_EVENTS = [
  'sale.updated',
  'product.price_changed',
  'stock.adjusted',
  'user.role_changed',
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
  userId: string | null;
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
