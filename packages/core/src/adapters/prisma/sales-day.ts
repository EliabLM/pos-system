import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { COLLECTED_PAYMENT, OTHER_STORE_SALES_MESSAGE, saleScope } from './sale-queries.js';

export interface SalesTotals {
  total: Prisma.Decimal;
  count: number;
  byPaymentMethod: { method: string; amount: Prisma.Decimal }[];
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

export function storeLabels(stores: { name: string; isActive: boolean }[]): string {
  const sorted = [...stores].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, 'es'));
  return sorted.map((store) => (store.isActive ? store.name : `${store.name} (inactiva)`)).join(', ');
}

const inactiveStoreMessage = (stores: { name: string }[]) => {
  const names = stores.map((store) => `«${store.name}»`).join(', ');
  return stores.length === 1
    ? `La tienda ${names} está desactivada: no se puede abrir un turno en ella.`
    : `Las tiendas ${names} están desactivadas: no se puede abrir un turno en ellas.`;
};

export async function findSalesStore(
  db: Pick<PrismaClient, 'store'>,
  actor: Actor,
  name?: string,
  { otherStoreMessage = OTHER_STORE_SALES_MESSAGE, onlyActive = false } = {},
): Promise<{ id: string; name: string } | null> {
  const { storeId } = saleScope(actor);
  if (!storeId && !name) return null;
  const stores = await db.store.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false },
    select: { id: true, name: true, isActive: true },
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
      throw new RuleError('FORBIDDEN', otherStoreMessage);
    }
    return own && { id: own.id, name: own.name };
  }
  const usable = (list: typeof stores) => (onlyActive ? list.filter((store) => store.isActive) : list);
  const [only, ...others] = usable(found);
  if (!only && found.length > 0) throw new RuleError('INVALID', inactiveStoreMessage(found));
  if (!only || others.length > 0) {
    throw new RuleError('INVALID', `No sé cuál tienda es «${name}». Tus tiendas: ${storeLabels(usable(stores)) || 'ninguna'}.`);
  }
  return { id: only.id, name: only.name };
}
