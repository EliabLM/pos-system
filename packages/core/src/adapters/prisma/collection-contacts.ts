import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import {
  collectionLinkOf,
  collectionMessageOf,
  collectionPhoneLabel,
  collectionPhoneOf,
  collectionRepeatWarning,
  collectionScheduleWarning,
  type CollectionWarning,
} from '../../domain/collection-message.js';
import { RuleError } from '../../domain/errors.js';
import { audit } from './audit.js';
import { getCustomerAccount } from './customer-account.js';

export const COLLECTION_UNAVAILABLE_MESSAGE =
  'Este cliente no tiene un celular válido ni saldo por cobrar en lo que ves, así que no hay mensaje para abrir';

type Db = Pick<
  PrismaClient,
  'sale' | 'salePayment' | 'store' | 'customer' | 'customerOpeningBalance' | 'organization' | 'customerCollectionContact'
>;

export interface CollectionMessage {
  customer: { id: string; firstName: string };
  unavailable: 'NO_PHONE' | 'NO_BALANCE' | null;
  phone: string | null;
  phoneLabel: string | null;
  message: string | null;
  url: string | null;
  warnings: CollectionWarning[];
}

const dayOf = (now: Date): Date => new Date(`${businessDayKey(now)}T00:00:00.000Z`);

export async function getCollectionMessage(
  db: Db,
  actor: Actor,
  customerId: string,
  now: Date = new Date(),
): Promise<CollectionMessage> {
  const account = await getCustomerAccount(db, actor, { customerId }, now);
  const customer = account.customer;
  if (!customer) throw new RuleError('NOT_FOUND', 'No existe ese cliente');
  const base = { customer: { id: customer.id, firstName: customer.firstName }, phone: null, phoneLabel: null, message: null, url: null };
  if (account.summary.balance <= 0) return { ...base, unavailable: 'NO_BALANCE', warnings: [] };
  const phone = collectionPhoneOf(customer.phone);
  if (!phone) return { ...base, unavailable: 'NO_PHONE', warnings: [] };

  const organization = await db.organization.findUnique({ where: { id: actor.organizationId }, select: { name: true } });
  const dueDates = (state: 'OVERDUE' | 'OTHER') =>
    account.debts
      .filter((debt) => (state === 'OVERDUE') === (debt.state === 'OVERDUE'))
      .flatMap((debt) => (debt.dueDate ? [debt.dueDate] : []))
      .sort();
  const message = collectionMessageOf({
    business: organization?.name ?? '',
    firstName: customer.firstName,
    balance: account.summary.balance,
    overdue: account.summary.overdue,
    overdueSince: dueDates('OVERDUE')[0] ?? null,
    nextDue: dueDates('OTHER')[0] ?? null,
  });

  const warnings: CollectionWarning[] = [];
  const schedule = collectionScheduleWarning(now);
  if (schedule) warnings.push(schedule);
  const last = await db.customerCollectionContact.findFirst({
    where: { organizationId: actor.organizationId, customerId, openedOn: dayOf(now) },
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    select: { openedAt: true, openedBy: { select: { name: true } } },
  });
  if (last) {
    warnings.push(collectionRepeatWarning({ firstName: customer.firstName, openedAt: last.openedAt, openedBy: last.openedBy.name }));
  }
  return {
    ...base,
    unavailable: null,
    phone,
    phoneLabel: collectionPhoneLabel(phone),
    message,
    url: collectionLinkOf(phone, message),
    warnings,
  };
}

export async function recordCollectionOpened(
  tx: Prisma.TransactionClient,
  actor: Actor,
  customerId: string,
  now: Date = new Date(),
): Promise<{ openedAt: Date }> {
  const preview = await getCollectionMessage(tx, actor, customerId, now);
  if (preview.unavailable) throw new RuleError('CONFLICT', COLLECTION_UNAVAILABLE_MESSAGE);
  const contact = await tx.customerCollectionContact.create({
    data: { organizationId: actor.organizationId, customerId, openedById: actor.userId, openedAt: now, openedOn: dayOf(now) },
    select: { id: true, openedAt: true },
  });
  await audit(tx, actor, 'customer_collection.opened', {
    targetType: 'customer',
    targetId: customerId,
    newValues: { customerId, openedOn: businessDayKey(now) },
  });
  return { openedAt: contact.openedAt };
}
