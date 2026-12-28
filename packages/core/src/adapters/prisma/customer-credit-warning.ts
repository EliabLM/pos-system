import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { accountsReceivableOf } from '../../domain/receivable-figures.js';
import { loadReceivableDebts } from './accounts-receivable.js';
import { ACTIVE_WRITE_OFF, activeWriteOff, COLLECTED_PAYMENT, saleScope, withFigures } from './sale-queries.js';

export const CREDIT_WARNING_CUSTOMER_NOT_FOUND_MESSAGE = 'No existe ese cliente';

type Db = Pick<PrismaClient, 'sale' | 'customer' | 'customerOpeningBalance' | 'store'>;

export interface CreditWarning {
  overdue: number;
  lost: number;
  store: { id: string; name: string } | null;
}

const cents = (amount: number) => Math.round(amount * 100);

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

  const [debts, sales, openingBalances] = await Promise.all([
    loadReceivableDebts(db, { ...scope, customerId }),
    db.sale.findMany({
      where: { ...scope, customerId, isDeleted: false, status: { not: 'CANCELLED' }, writeOffs: { some: ACTIVE_WRITE_OFF } },
      select: { total: true, writeOffs: activeWriteOff, salePayments: { where: COLLECTED_PAYMENT, select: { amount: true, createdAt: true } } },
    }),
    db.customerOpeningBalance.findMany({
      where: { ...scope, customerId, isDeleted: false, writeOffs: { some: ACTIVE_WRITE_OFF } },
      select: {
        amount: true,
        writeOffs: activeWriteOff,
        payments: { where: COLLECTED_PAYMENT, select: { amount: true, createdAt: true } },
      },
    }),
  ]);

  const lostCents = [
    ...sales.map((sale) => ({ total: sale.total, writeOffs: sale.writeOffs, payments: sale.salePayments })),
    ...openingBalances.map((row) => ({ total: row.amount, writeOffs: row.writeOffs, payments: row.payments })),
  ].reduce((sum, row) => {
    const active = row.writeOffs[0];
    return active ? sum + cents(withFigures(active, row.total, row.payments).stillLost) : sum;
  }, 0);

  return { overdue: accountsReceivableOf(debts, now).summary.overdue, lost: lostCents / 100, store };
}
