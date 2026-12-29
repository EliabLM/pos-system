import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { accountsReceivableOf } from '../../domain/receivable-figures.js';
import { writtenOffSummaryOf } from '../../domain/written-off-figures.js';
import { loadReceivableDebts } from './accounts-receivable.js';
import { saleScope } from './sale-queries.js';
import { loadWrittenOffRows } from './written-off-receivables.js';

export const CREDIT_WARNING_CUSTOMER_NOT_FOUND_MESSAGE = 'No existe ese cliente';

type Db = Pick<PrismaClient, 'sale' | 'customer' | 'customerOpeningBalance' | 'store'>;

export interface CreditWarning {
  overdue: number;
  lost: number;
  store: { id: string; name: string } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getCreditWarning(db: Db, actor: Actor, customerId: string, now: Date = new Date()): Promise<CreditWarning> {
  const found = UUID.test(customerId)
    ? await db.customer.findFirst({ where: { id: customerId, organizationId: actor.organizationId, isDeleted: false }, select: { id: true } })
    : null;
  if (!found) throw new RuleError('NOT_FOUND', CREDIT_WARNING_CUSTOMER_NOT_FOUND_MESSAGE);

  const scope = saleScope(actor);
  const store = scope.storeId
    ? await db.store.findFirst({ where: { id: scope.storeId, organizationId: actor.organizationId, isDeleted: false }, select: { id: true, name: true } })
    : null;

  const [debts, writtenOff] = await Promise.all([
    loadReceivableDebts(db, { ...scope, customerId }),
    loadWrittenOffRows(db, { ...scope, customerId }),
  ]);

  return { overdue: accountsReceivableOf(debts, now).summary.overdue, lost: writtenOffSummaryOf(writtenOff).stillLost, store };
}
