import type { AuditAction, Prisma } from '../../generated/prisma/client.js';
import type { ActorChannel } from '../../domain/actor.js';

/**
 * Audit trail of sensitive events (#27) over `audit_logs`. NOT a server action:
 * the caller already resolved the actor, and passes the transaction client so
 * the row commits or rolls back together with the change it records.
 *
 * `metadata.event` names the business event; `action` is the closest value of
 * the existing `audit_action` enum.
 */
const EVENT_ACTIONS = {
  'auth.login': 'LOGIN',
  'auth.logout': 'LOGOUT',
  'invitation.created': 'CREATE',
  'invitation.cancelled': 'DELETE',
  'invitation.accepted': 'CREATE',
  'user.role_changed': 'ROLE_CHANGE',
  'user.password_changed': 'PASSWORD_CHANGE',
  'user.removed': 'SOFT_DELETE',
  'user.restored': 'RESTORE',
  'sale.cancelled': 'UPDATE',
  'sale.discount_applied': 'UPDATE',
  'sale.price_raised': 'UPDATE',
  'sale.approval_requested': 'CREATE',
  'sale.approval_withdrawn': 'UPDATE',
  'sale.approval_cancelled': 'UPDATE',
  'sale.approval_approved': 'UPDATE',
  'sale.approval_rejected': 'UPDATE',
  'stock.adjusted': 'UPDATE',
  'purchase.received': 'UPDATE',
  'purchase.cancelled': 'UPDATE',
  'product.price_changed': 'UPDATE',
  // Writes of an assistant (#334): the web and the app do not audit these.
  'assistant.sale_created': 'CREATE',
  'assistant.payment_added': 'CREATE',
  'assistant.shift_opened': 'CREATE',
  'assistant.cash_movement_recorded': 'CREATE',
} as const satisfies Record<string, AuditAction>;

export type AuditEvent = keyof typeof EVENT_ACTIONS;

export const AUDIT_EVENTS = Object.keys(EVENT_ACTIONS) as [AuditEvent, ...AuditEvent[]];

export interface AuditActor {
  userId: string;
  /** null only for a sign-in of a user without organization yet. */
  organizationId: string | null;
  /** Where the action came from (#334, #358): every row it causes says so. */
  channel?: ActorChannel | undefined;
}

/** The channel as `metadata.channel` stores it: `WEB`, `APP` or `ASSISTANT` with the assistant's id and name. */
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
      action: EVENT_ACTIONS[event],
      metadata: { event, ...channelMetadata(actor.channel) },
    },
  });
};

/**
 * For events that already happened outside our transaction (Better Auth owns
 * sessions and invitations): a failed audit write is logged, never turns the
 * successful operation into an error.
 */
export const auditSafely = async (...args: Parameters<typeof audit>): Promise<void> => {
  try {
    await audit(...args);
  } catch (error) {
    console.error(`Error writing audit event ${args[2]}:`, error);
  }
};
