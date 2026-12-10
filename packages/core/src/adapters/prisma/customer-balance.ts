import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { AS_CREDIT, balanceOf, COLLECTED_PAYMENT, listSelect, saleScope, type SaleListItem } from './sale-queries.js';

/** How many abonos a customer's balance brings: the latest ones. */
const LATEST_PAYMENTS = 50;

const paymentSelect = {
  id: true,
  amount: true,
  reference: true,
  paymentDate: true,
  paymentMethod: { select: { id: true, name: true, type: true } },
  sale: { select: { id: true, saleNumber: true } },
} satisfies Prisma.SalePaymentSelect;

export interface CustomerBalance {
  /** Saldo por cobrar (GLOSSARY.md): what its ventas a crédito add up to. */
  balance: Prisma.Decimal;
  /** The ones with something to collect, the one that falls due first, first. */
  sales: SaleListItem[];
  /** The latest abonos to its ventas a crédito, also the settled ones, newest first. */
  payments: Prisma.SalePaymentGetPayload<{ select: typeof paymentSelect }>[];
}

/**
 * What a customer owes in the sales the actor may read: an OWNER in every store,
 * an ADMIN in its own. The caller checks that the actor may read the customer.
 */
export async function getCustomerBalance(
  db: Pick<PrismaClient, 'sale' | 'salePayment'>,
  actor: Actor,
  customerId: string,
): Promise<CustomerBalance> {
  const scope = { ...saleScope(actor), customerId, isDeleted: false };
  const [credit, payments] = await Promise.all([
    db.sale.findMany({
      where: { ...scope, status: { in: AS_CREDIT } },
      select: listSelect,
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { saleDate: 'asc' }, { id: 'asc' }],
    }),
    db.salePayment.findMany({
      where: {
        ...COLLECTED_PAYMENT,
        // A venta a crédito keeps its due date once the abonos settle it.
        sale: { ...scope, status: { not: 'CANCELLED' }, OR: [{ status: { in: AS_CREDIT } }, { dueDate: { not: null } }] },
      },
      select: paymentSelect,
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
      take: LATEST_PAYMENTS,
    }),
  ]);
  const sales = credit.map((sale) => ({ ...sale, ...balanceOf(sale) })).filter((sale) => !sale.balance.isZero());
  const balance = sales.reduce((sum, sale) => sum.plus(sale.balance), new Prisma.Decimal(0));
  return { balance, sales, payments };
}
