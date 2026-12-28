import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import {
  accountsReceivableOf,
  dueStateOf,
  type DueState,
  type ReceivableCustomer,
} from '../../domain/receivable-figures.js';
import { loadReceivableDebts, type ReceivableLine } from './accounts-receivable.js';
import { COLLECTED_PAYMENT, saleScope } from './sale-queries.js';
import { loadWrittenOffRows, type WrittenOffRow } from './written-off-receivables.js';
import { writtenOffSummaryOf, type WrittenOffSummary } from '../../domain/written-off-figures.js';

export const RECEIVABLE_CUSTOMER_NOT_FOUND_MESSAGE = 'No existe ese cliente';
export const ACCOUNT_PAYMENTS_LIMIT = 50;

type Db = Pick<PrismaClient, 'sale' | 'salePayment' | 'store' | 'customer' | 'customerOpeningBalance'>;

const paymentSelect = {
  id: true,
  amount: true,
  reference: true,
  paymentDate: true,
  allocationId: true,
  paymentMethod: { select: { id: true, name: true, type: true } },
  sale: { select: { id: true, saleNumber: true, store: { select: { id: true, name: true } } } },
  openingBalance: { select: { id: true, store: { select: { id: true, name: true } } } },
} satisfies Prisma.SalePaymentSelect;

export type CustomerAccountDebt = ReceivableLine & { state: DueState };

export interface CustomerAccountPayment {
  id: string;
  paymentDate: Date;
  amount: number;
  allocationId: string | null;
  reference: string | null;
  paymentMethod: { id: string; name: string; type: string };
  sale: { id: string; saleNumber: string } | null;
  openingBalance: { id: string } | null;
  store: { id: string; name: string };
}

export interface CustomerAccount {
  customer: (ReceivableCustomer & { createdAt: Date }) | null;
  store: { id: string; name: string } | null;
  summary: {
    balance: number;
    overdue: number;
    salesCount: number;
    openingBalancesCount: number;
    storesCount: number;
    upcoming: { from: string; to: string; amount: number; count: number };
  };
  debts: CustomerAccountDebt[];
  writtenOff: { summary: WrittenOffSummary; rows: WrittenOffRow[] };
  payments: CustomerAccountPayment[];
}

export type AccountOwner = { customerId: string } | { withoutCustomer: true };

export async function getCustomerAccount(
  db: Db,
  actor: Actor,
  owner: AccountOwner,
  now: Date = new Date(),
): Promise<CustomerAccount> {
  const scope = saleScope(actor);
  const customerId = 'customerId' in owner ? owner.customerId : null;
  let customer: CustomerAccount['customer'] = null;
  if (customerId !== null) {
    customer = /^[0-9a-f-]{36}$/i.test(customerId)
      ? await db.customer.findFirst({
          where: { id: customerId, organizationId: actor.organizationId, isDeleted: false },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            document: true,
            documentType: true,
            phone: true,
            isActive: true,
            createdAt: true,
          },
        })
      : null;
    if (!customer) throw new RuleError('NOT_FOUND', RECEIVABLE_CUSTOMER_NOT_FOUND_MESSAGE);
  }
  const store = scope.storeId
    ? await db.store.findFirst({
        where: { id: scope.storeId, organizationId: actor.organizationId, isDeleted: false },
        select: { id: true, name: true },
      })
    : null;

  const lines = await loadReceivableDebts(db, { ...scope, customerId });
  const writtenOff = await loadWrittenOffRows(db, { ...scope, customerId });
  const { summary } = accountsReceivableOf(lines, now);
  const payments = await db.salePayment.findMany({
    where: {
      ...COLLECTED_PAYMENT,
      OR: [
        {
          sale: {
            ...scope,
            customerId,
            isDeleted: false,
            status: { not: 'CANCELLED' },
            OR: [{ status: { in: ['PENDING', 'OVERDUE'] } }, { dueDate: { not: null } }],
          },
        },
        ...(customerId === null ? [] : [{ openingBalance: { ...scope, customerId, isDeleted: false } }]),
      ],
    },
    select: paymentSelect,
    orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    take: ACCOUNT_PAYMENTS_LIMIT,
  });

  return {
    customer,
    store,
    summary: {
      balance: summary.total,
      overdue: summary.overdue,
      salesCount: lines.filter((line) => line.kind === 'SALE').length,
      openingBalancesCount: lines.filter((line) => line.kind === 'OPENING_BALANCE').length,
      storesCount: new Set(lines.map((line) => line.store.id)).size,
      upcoming: { from: summary.upcoming.from, to: summary.upcoming.to, amount: summary.upcoming.amount, count: summary.upcoming.count },
    },
    debts: lines.map((line) => ({ ...line, state: dueStateOf(line.dueDate, now) })),
    writtenOff: { summary: writtenOffSummaryOf(writtenOff), rows: writtenOff },
    payments: payments.flatMap((payment) => {
      const store = payment.sale?.store ?? payment.openingBalance?.store;
      if (!store) return [];
      return [
        {
          id: payment.id,
          paymentDate: payment.paymentDate,
          amount: payment.amount.toNumber(),
          allocationId: payment.allocationId,
          reference: payment.reference,
          paymentMethod: payment.paymentMethod,
          sale: payment.sale ? { id: payment.sale.id, saleNumber: payment.sale.saleNumber } : null,
          openingBalance: payment.openingBalance ? { id: payment.openingBalance.id } : null,
          store,
        },
      ];
    }),
  };
}
