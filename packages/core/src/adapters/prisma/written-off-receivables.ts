import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import { matchesReceivableSearch, type ReceivableCustomer } from '../../domain/receivable-figures.js';
import {
  writtenOffSummaryOf,
  type WrittenOffKind,
  type WrittenOffSummary,
} from '../../domain/written-off-figures.js';
import { writeOffFigures, type WriteOffFigures } from '../../domain/write-off-figures.js';
import { scopedReceivableStore } from './accounts-receivable.js';
import { activeWriteOff, ACTIVE_WRITE_OFF, COLLECTED_PAYMENT } from './sale-queries.js';

const CUSTOMER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  document: true,
  documentType: true,
  phone: true,
  isActive: true,
} satisfies Prisma.CustomerSelect;

const paymentSelect = { amount: true, createdAt: true } satisfies Prisma.SalePaymentSelect;

type Db = Pick<PrismaClient, 'sale' | 'store' | 'customerOpeningBalance'>;

export interface WrittenOffRow extends WriteOffFigures {
  kind: WrittenOffKind;
  id: string;
  number: string | null;
  customer: ReceivableCustomer | null;
  store: { id: string; name: string };
  dueDate: string | null;
  markedAt: Date;
  reason: string;
  markedBy: { id: string; name: string };
}

export interface WrittenOffReceivables {
  store: { id: string; name: string } | null;
  summary: WrittenOffSummary;
  rows: WrittenOffRow[];
}

export interface WrittenOffScope {
  organizationId: string;
  storeId?: string;
  customerId?: string | null;
}

export async function loadWrittenOffRows(db: Pick<PrismaClient, 'sale' | 'customerOpeningBalance'>, scope: WrittenOffScope): Promise<WrittenOffRow[]> {
  const [sales, openingBalances] = await Promise.all([
    db.sale.findMany({
      where: { ...scope, isDeleted: false, status: { not: 'CANCELLED' }, writeOffs: { some: ACTIVE_WRITE_OFF } },
      select: {
        id: true,
        saleNumber: true,
        total: true,
        dueDate: true,
        customer: { select: CUSTOMER_SELECT },
        store: { select: { id: true, name: true } },
        writeOffs: activeWriteOff,
        salePayments: { where: COLLECTED_PAYMENT, select: paymentSelect },
      },
    }),
    scope.customerId === null
      ? Promise.resolve([])
      : db.customerOpeningBalance.findMany({
          where: { ...scope, customerId: scope.customerId, isDeleted: false, writeOffs: { some: ACTIVE_WRITE_OFF } },
          select: {
            id: true,
            amount: true,
            dueDate: true,
            customer: { select: CUSTOMER_SELECT },
            store: { select: { id: true, name: true } },
            writeOffs: activeWriteOff,
            payments: { where: COLLECTED_PAYMENT, select: paymentSelect },
          },
        }),
  ]);
  const figures = (total: Prisma.Decimal, markedAt: Date, payments: { amount: Prisma.Decimal; createdAt: Date }[]) =>
    writeOffFigures(
      total.toNumber(),
      { markedAt, undoneAt: null },
      payments.map((payment) => ({ amount: payment.amount.toNumber(), createdAt: payment.createdAt })),
    );
  const rows: WrittenOffRow[] = [];
  for (const sale of sales) {
    const mark = sale.writeOffs[0];
    if (!mark) continue;
    rows.push({
      kind: 'SALE',
      id: sale.id,
      number: sale.saleNumber,
      customer: sale.customer,
      store: sale.store,
      dueDate: sale.dueDate ? businessDayKey(sale.dueDate) : null,
      markedAt: mark.markedAt,
      reason: mark.reason,
      markedBy: mark.markedBy,
      ...figures(sale.total, mark.markedAt, sale.salePayments),
    });
  }
  for (const balance of openingBalances) {
    const mark = balance.writeOffs[0];
    if (!mark) continue;
    rows.push({
      kind: 'OPENING_BALANCE',
      id: balance.id,
      number: null,
      customer: balance.customer,
      store: balance.store,
      dueDate: balance.dueDate.toISOString().slice(0, 10),
      markedAt: mark.markedAt,
      reason: mark.reason,
      markedBy: mark.markedBy,
      ...figures(balance.amount, mark.markedAt, balance.payments),
    });
  }
  return rows.sort((a, b) => b.markedAt.getTime() - a.markedAt.getTime() || b.id.localeCompare(a.id));
}

export interface WrittenOffFilters {
  storeId?: string | undefined;
  search?: string | undefined;
}

export async function getWrittenOffReceivables(db: Db, actor: Actor, filters: WrittenOffFilters = {}): Promise<WrittenOffReceivables> {
  const { scope, store } = await scopedReceivableStore(db, actor, filters.storeId);
  const rows = await loadWrittenOffRows(db, scope);
  const search = filters.search?.trim() ?? '';
  return {
    store,
    summary: writtenOffSummaryOf(rows),
    rows: search ? rows.filter((row) => matchesReceivableSearch(row.customer, search)) : rows,
  };
}
