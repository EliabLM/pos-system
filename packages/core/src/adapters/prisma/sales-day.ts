import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { COLLECTED_PAYMENT, OTHER_STORE_SALES_MESSAGE, saleScope } from './sale-queries.js';

/**
 * What was sold between two business days (#333, the `ventas_de_hoy` tool of the
 * assistant), with the rules of the reads of ventas: whose sales (`saleScope`),
 * what counts as collected (`COLLECTED_PAYMENT`) and never a cancelled sale.
 */
export interface SalesTotals {
  /** What the sales add up to. */
  total: Prisma.Decimal;
  count: number;
  /** What those sales have collected, by payment method, the largest first. */
  byPaymentMethod: { method: string; amount: Prisma.Decimal }[];
  /** What is still to collect of them. */
  onCredit: Prisma.Decimal;
}

export async function getSalesTotals(
  db: Pick<PrismaClient, 'sale' | 'salePayment' | 'paymentMethod'>,
  actor: Actor,
  { from, to, storeId }: { from: string; to: string; storeId?: string | undefined },
): Promise<SalesTotals> {
  const sales = {
    ...saleScope(actor, storeId),
    isDeleted: false,
    status: { not: 'CANCELLED' },
    saleDate: { gte: businessDayStart(from), lt: businessDayBounds(to).lt },
  } satisfies Prisma.SaleWhereInput;
  const [sold, collected] = await Promise.all([
    db.sale.aggregate({ where: sales, _sum: { total: true }, _count: { _all: true } }),
    db.salePayment.groupBy({
      by: ['paymentMethodId'],
      where: { ...COLLECTED_PAYMENT, sale: sales },
      _sum: { amount: true },
    }),
  ]);
  const methods = await db.paymentMethod.findMany({
    where: { organizationId: actor.organizationId, id: { in: collected.map((row) => row.paymentMethodId) } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(methods.map((method) => [method.id, method.name]));
  const byPaymentMethod = collected
    .map((row) => ({
      method: nameOf.get(row.paymentMethodId) ?? 'Otro',
      amount: row._sum.amount ?? new Prisma.Decimal(0),
    }))
    .sort((a, b) => b.amount.comparedTo(a.amount) || a.method.localeCompare(b.method, 'es'));
  const total = sold._sum.total ?? new Prisma.Decimal(0);
  const paid = byPaymentMethod.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
  return {
    total,
    count: sold._count._all,
    byPaymentMethod,
    onCredit: Prisma.Decimal.max(total.minus(paid), 0),
  };
}

/**
 * The store whose sales the actor asks for by name, as a person says it («la del
 * norte»). Without a name: the ADMIN's own, or `null` (all of them) for the
 * OWNER. An ADMIN may only name its own.
 */
export async function findSalesStore(
  db: Pick<PrismaClient, 'store'>,
  actor: Actor,
  name?: string,
): Promise<{ id: string; name: string } | null> {
  // Throws for an ADMIN without an assigned store.
  const { storeId } = saleScope(actor);
  if (!storeId && !name) return null;
  const stores = await db.store.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false },
    select: { id: true, name: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const wanted = name?.trim().toLocaleLowerCase('es');
  const matching = (match: (storeName: string) => boolean) =>
    stores.filter((store) => match(store.name.toLocaleLowerCase('es')));
  let found = stores;
  if (wanted) {
    const exact = matching((storeName) => storeName === wanted);
    found = exact.length > 0 ? exact : matching((storeName) => storeName.includes(wanted));
  }

  if (storeId) {
    const own = stores.find((store) => store.id === storeId) ?? null;
    if (wanted && !(found.length === 1 && found[0]?.id === storeId)) {
      throw new RuleError('FORBIDDEN', OTHER_STORE_SALES_MESSAGE);
    }
    return own;
  }
  const [only, ...others] = found;
  if (!only || others.length > 0) {
    throw new RuleError(
      'INVALID',
      `No sé cuál tienda es «${name}». Tus tiendas: ${stores.map((store) => store.name).join(', ')}.`,
    );
  }
  return only;
}
