import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { AS_CREDIT, balanceOf, COLLECTED_PAYMENT, listSelect, NOT_WRITTEN_OFF, saleScope, type SaleListItem } from './sale-queries.js';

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
  balance: Prisma.Decimal;
  sales: SaleListItem[];
  payments: SaleAbono[];
}

type Abono = Prisma.SalePaymentGetPayload<{ select: typeof paymentSelect }>;

export type SaleAbono = Omit<Abono, 'sale'> & { sale: NonNullable<Abono['sale']> };

export async function getCustomerBalance(
  db: Pick<PrismaClient, 'sale' | 'salePayment'>,
  actor: Actor,
  customerId: string,
): Promise<CustomerBalance> {
  const scope = { ...saleScope(actor), customerId, isDeleted: false };
  const [credit, payments] = await Promise.all([
    db.sale.findMany({
      where: { ...scope, status: { in: AS_CREDIT }, ...NOT_WRITTEN_OFF },
      select: listSelect,
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { saleDate: 'asc' }, { id: 'asc' }],
    }),
    db.salePayment.findMany({
      where: {
        ...COLLECTED_PAYMENT,
        sale: { ...scope, status: { not: 'CANCELLED' }, OR: [{ status: { in: AS_CREDIT } }, { dueDate: { not: null } }] },
      },
      select: paymentSelect,
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
      take: LATEST_PAYMENTS,
    }),
  ]);
  const sales = credit.map((sale) => ({ ...sale, ...balanceOf(sale), writeOff: null })).filter((sale) => !sale.balance.isZero());
  const balance = sales.reduce((sum, sale) => sum.plus(sale.balance), new Prisma.Decimal(0));
  return { balance, sales, payments: payments.flatMap((payment) => (payment.sale ? [{ ...payment, sale: payment.sale }] : [])) };
}
