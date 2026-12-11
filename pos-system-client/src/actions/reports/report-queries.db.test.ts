import assert from 'node:assert/strict';
import { after, before, test as nodeTest } from 'node:test';
import {
  customerPurchaseMonths,
  dailyPaymentsByMethod,
  dailySales,
  salesBySeller,
  salesTotalsByBucket,
  reportableSales,
  salePaymentsByMethod,
  topProductsByRevenue,
} from '@pos/core/report-queries';
import { runAsTenant } from '@pos/core/tenant';
import { prisma } from '../utils';
import { ownerDb } from '../../../test/db-clients';

/**
 * #28: the SQL aggregations of reports and dashboard against real PostgreSQL.
 * Business days and months are America/Bogota (UTC-5): a sale at 23:30 of the
 * 14th is 04:30 UTC of the 15th and must land on the 14th. Creates its own
 * store, products and sales in the demo organization and deletes them.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const TAG = `CI-28-${Date.now()}`;
let organizationId: string;
let foreignOrgId: string;
let storeId: string;
let registerId: string;
let userId: string;
let sellerId: string;
let customerId: string;
let cashId: string;
let cardId: string;
const productIds: string[] = [];

// 23:30 Bogotá del 14, 00:05 y 20:00 Bogotá del 15, 00:30 Bogotá del 1 de diciembre
const AT = {
  late14: new Date('2026-11-15T04:30:00.000Z'),
  early15: new Date('2026-11-15T05:05:00.000Z'),
  evening15: new Date('2026-11-16T01:00:00.000Z'),
  dec1: new Date('2026-12-01T05:30:00.000Z'),
};

before(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  organizationId = org.id;
  foreignOrgId = (await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org', isDeleted: false } })).id;
  const user = await db.user.create({
    data: { email: `${TAG.toLowerCase()}@test.co`, name: TAG, emailVerified: true },
  });
  userId = user.id;
  storeId = (await db.store.create({
    data: { organizationId, name: TAG, address: 'Prueba CI', saleNumberPrefix: 'T28' },
  })).id;
  registerId = (await db.cashRegister.create({ data: { organizationId, storeId, name: `${TAG}-caja` } })).id;
  const shift = await db.cashShift.create({
    data: { organizationId, cashRegisterId: registerId, openedById: userId, base: 0 },
  });
  sellerId = (await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } })).id;
  customerId = (await db.customer.create({ data: { organizationId, firstName: TAG, lastName: 'Cliente' } })).id;
  cashId = (await db.paymentMethod.findFirstOrThrow({ where: { organizationId, name: 'Efectivo' } })).id;
  cardId = (await db.paymentMethod.findFirstOrThrow({ where: { organizationId, name: 'Tarjeta' } })).id;
  for (const [cost, price] of [[400, 1000], [100, 500]]) {
    const product = await db.product.create({
      data: { organizationId, name: `${TAG}-${productIds.length}`, costPrice: cost, salePrice: price, currentStock: 100 },
    });
    productIds.push(product.id);
  }

  const sell = async (
    saleDate: Date,
    lines: Array<[number, number]>,
    methodId: string,
    n: number,
    status: 'PAID' | 'CANCELLED' = 'PAID'
  ) => {
    const total = lines.reduce((sum, [p, q]) => sum + (p === 0 ? 1000 : 500) * q, 0);
    await db.sale.create({
      data: {
        organizationId, storeId, userId, sellerId, shiftId: shift.id, customerId,
        saleNumber: `T28-${n}`, subtotal: total, total, status, saleDate,
        saleItems: {
          create: lines.map(([p, q]) => ({
            productId: productIds[p], quantity: q, unitPrice: p === 0 ? 1000 : 500, subtotal: (p === 0 ? 1000 : 500) * q,
          })),
        },
        salePayments: { create: [{ paymentMethodId: methodId, shiftId: shift.id, amount: total, paymentDate: saleDate }] },
      },
    });
  };
  await sell(AT.late14, [[0, 1]], cashId, 1); // 1000, costo 400
  await sell(AT.early15, [[0, 2], [1, 1]], cashId, 2); // 2500, costo 900
  await sell(AT.evening15, [[1, 4]], cardId, 3); // 2000, costo 400
  await sell(AT.dec1, [[1, 1]], cashId, 4); // 500, costo 100
  // #124: una venta anulada no suma en ningún reporte
  await sell(AT.evening15, [[0, 5]], cashId, 5, 'CANCELLED'); // 5000
  await sell(new Date('2026-10-15T15:00:00.000Z'), [[1, 1]], cashId, 6, 'CANCELLED'); // solo en octubre
});

after(async () => {
  await db.salePayment.deleteMany({ where: { sale: { storeId } } });
  await db.saleItem.deleteMany({ where: { sale: { storeId } } });
  await db.sale.deleteMany({ where: { storeId } });
  await db.cashShift.deleteMany({ where: { cashRegisterId: registerId } });
  await db.cashRegister.deleteMany({ where: { id: registerId } });
  await db.seller.deleteMany({ where: { id: sellerId } });
  await db.customer.deleteMany({ where: { id: customerId } });
  await db.paymentMethod.deleteMany({ where: { organizationId, name: `${TAG}-credito` } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await db.store.deleteMany({ where: { id: storeId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

/** The reports run inside the actor's organization, as the app role (#26). */
const test = (name: string, work: () => Promise<void>) => nodeTest(name, () => runAsTenant(organizationId, work));

const scope = (startDate: string, endDate: string) => ({ organizationId, storeId, startDate, endDate });

test('ventas por día de negocio: las 23:30 Bogotá quedan en su día, con ingresos, unidades y costo', async () => {
  const days = await dailySales(prisma, scope('2026-11-14', '2026-11-15'));
  assert.deepEqual(
    days.sort((a, b) => a.day.localeCompare(b.day)).map((d) => [d.day, d.sales, d.revenue, d.items, d.cost]),
    [
      ['2026-11-14', 1, 1000, 1, 400],
      ['2026-11-15', 2, 4500, 7, 1300],
    ]
  );
  assert.deepEqual(await dailySales(prisma, scope('2026-11-16', '2026-11-16')), [], 'la venta de las 20:00 del 15 no es del 16');
});

test('el SQL solo lee la organización pedida y la tienda pedida', async () => {
  assert.deepEqual(await dailySales(prisma, { ...scope('2026-11-01', '2026-12-31'), organizationId: foreignOrgId }), []);
  const otherStore = await db.store.findFirstOrThrow({ where: { organizationId, id: { not: storeId } } });
  const days = await dailySales(prisma, { ...scope('2026-11-14', '2026-11-15'), storeId: otherStore.id });
  assert.ok(days.every((d) => d.day !== '2026-11-14' || d.revenue !== 1000));
});

test('vendedor, medios de pago y top productos se agregan en la BD', async () => {
  const sellers = await salesBySeller(prisma, scope('2026-11-01', '2026-12-31'));
  assert.deepEqual(sellers.map((s) => [s.sellerId, s.sellerName, s.sales, s.revenue, s.items]), [
    [sellerId, `${TAG}-vendedor`, 4, 6000, 9],
  ]);

  const payments = await dailyPaymentsByMethod(prisma, scope('2026-11-14', '2026-11-15'));
  assert.deepEqual(
    payments.map((p) => [p.day, p.method, p.amount]).sort(),
    [['2026-11-14', 'Efectivo', 1000], ['2026-11-15', 'Efectivo', 2500], ['2026-11-15', 'Tarjeta', 2000]]
  );

  const { rows, totalRevenue } = await topProductsByRevenue(prisma, scope('2026-11-01', '2026-12-31'), 1);
  assert.equal(totalRevenue, 6000, 'el total cuenta todos los productos aunque el ranking traiga uno');
  assert.deepEqual(rows, [{ productId: productIds[0], quantity: 3, revenue: 3000, sales: 2 }]);
});

test('cubetas por hora, día y mes usan las claves de businessPeriodKey en Bogotá', async () => {
  const range = { gte: new Date('2026-11-14T00:00:00.000Z'), lte: new Date('2026-12-02T00:00:00.000Z') };
  const base = { organizationId, storeId };
  const hours = await salesTotalsByBucket(prisma, base, range, 'hour');
  assert.deepEqual(hours.map((h) => h.key).sort(), ['2026-11-14 23:00', '2026-11-15 00:00', '2026-11-15 20:00', '2026-12-01 00:00']);
  const months = await salesTotalsByBucket(prisma, base, range, 'month');
  assert.deepEqual(months.map((m) => [m.key, m.sales, m.total]).sort(), [['2026-11-01', 3, 5500], ['2026-12-01', 1, 500]]);
});

test('meses con compra por cliente en hora de Bogotá', async () => {
  const months = (await customerPurchaseMonths(prisma, organizationId)).filter((m) => m.customerId === customerId);
  assert.deepEqual(months.map((m) => m.month).sort(), ['2026-11', '2026-12']);
  assert.deepEqual((await customerPurchaseMonths(prisma, foreignOrgId)).filter((m) => m.customerId === customerId), []);
});

test('#124: las ventas anuladas no suman en ventas, vendedores, pagos, productos ni cohortes', async () => {
  // fixture: 2026-11-15 20:00 tiene una venta CANCELLED de 5000 que no debe contar
  const days = await dailySales(prisma, scope('2026-11-15', '2026-11-15'));
  assert.deepEqual(days.map((d) => [d.sales, d.revenue]), [[2, 4500]]);
  const [seller] = await salesBySeller(prisma, scope('2026-11-01', '2026-12-31'));
  assert.deepEqual([seller.sales, seller.revenue], [4, 6000]);
  const payments = await dailyPaymentsByMethod(prisma, scope('2026-11-15', '2026-11-15'));
  assert.equal(payments.reduce((sum, p) => sum + p.amount, 0), 4500);
  const { totalRevenue } = await topProductsByRevenue(prisma, scope('2026-11-01', '2026-12-31'), 5);
  assert.equal(totalRevenue, 6000);
  const months = await salesTotalsByBucket(prisma, { organizationId, storeId }, { gte: new Date('2026-10-01T00:00:00Z'), lte: new Date('2026-12-31T00:00:00Z') }, 'month');
  assert.deepEqual(months.map((m) => [m.key, m.sales, m.total]).sort(), [['2026-11-01', 3, 5500], ['2026-12-01', 1, 500]]);
  const cohort = (await customerPurchaseMonths(prisma, organizationId)).filter((m) => m.customerId === customerId);
  assert.ok(!cohort.some((m) => m.month === '2026-10'), 'una venta anulada no cuenta como mes de compra');
});

test('#124: reportableSales (los reportes con Prisma) deja fuera anuladas y borradas', async () => {
  const total = await db.sale.aggregate({ where: { organizationId, storeId, ...reportableSales }, _count: { id: true }, _sum: { total: true } });
  assert.equal(total._count.id, 4);
  assert.equal(Number(total._sum.total), 6000);
});

test('#124: una venta Pendiente cuenta en reportes y tablero; la anulada no', async () => {
  const shift = await db.cashShift.findFirstOrThrow({ where: { cashRegisterId: registerId } });
  const saleDate = new Date('2026-09-10T15:00:00.000Z');
  const make = (n: number, status: 'PENDING' | 'CANCELLED', total: number) =>
    db.sale.create({
      data: {
        organizationId, storeId, userId, sellerId, shiftId: shift.id, saleNumber: `T28-${n}`,
        subtotal: total, total, status, saleDate,
        saleItems: { create: [{ productId: productIds[0], quantity: 1, unitPrice: total, subtotal: total }] },
      },
    });
  await make(7, 'PENDING', 700); // a crédito, sin pago: es una venta
  await make(8, 'CANCELLED', 9000);
  const septScope = scope('2026-09-10', '2026-09-10');

  assert.deepEqual((await dailySales(prisma, septScope)).map((d) => [d.sales, d.revenue]), [[1, 700]]);
  const { rows, totalRevenue } = await topProductsByRevenue(prisma, septScope, 5); // top productos del tablero
  assert.equal(totalRevenue, 700);
  assert.deepEqual(rows.map((r) => [r.productId, r.sales]), [[productIds[0], 1]]);
  const buckets = await salesTotalsByBucket(prisma, { organizationId, storeId }, { gte: new Date('2026-09-01T05:00:00Z'), lte: new Date('2026-09-30T05:00:00Z') }, 'day'); // ventas por periodo del tablero
  assert.deepEqual(buckets.map((b) => [b.sales, b.total]), [[1, 700]]);
  // KPIs y alertas de stock del tablero leen con Prisma y reportableSales
  const kpi = await db.sale.aggregate({
    where: { organizationId, storeId, ...reportableSales, saleDate: { gte: new Date('2026-09-01T05:00:00Z'), lte: new Date('2026-09-30T05:00:00Z') } },
    _count: { id: true },
    _sum: { total: true },
  });
  assert.deepEqual([kpi._count.id, Number(kpi._sum.total)], [1, 700]);
});

test('#177: lo cobrado por método no suma además el total de la venta a crédito', async () => {
  const shift = await db.cashShift.findFirstOrThrow({ where: { cashRegisterId: registerId } });
  const creditId = (await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-credito`, type: 'CREDIT' } })).id;
  const saleDate = new Date('2026-08-10T15:00:00.000Z');
  const sell = (n: number, status: 'PAID' | 'PENDING', total: number, payments: Array<[string, number]>) =>
    db.sale.create({
      data: {
        organizationId, storeId, userId, sellerId, shiftId: shift.id, saleNumber: `T28-${n}`,
        subtotal: total, total, status, saleDate,
        salePayments: {
          create: payments.map(([paymentMethodId, amount]) => ({ paymentMethodId, shiftId: shift.id, amount, paymentDate: saleDate })),
        },
      },
    });
  // Las filas con método Crédito son de ventas anteriores a #120: hoy ya no se guardan.
  await sell(20, 'PAID', 20000, [[cashId, 20000]]); // contado
  await sell(21, 'PENDING', 15000, [[creditId, 15000]]); // a crédito sin abonos
  await sell(22, 'PENDING', 5000, []); // a crédito sin abonos, como se guarda hoy
  await sell(23, 'PAID', 30000, [[creditId, 30000], [cashId, 10000], [cashId, 20000]]); // a crédito abonada

  const cashFlow = await dailyPaymentsByMethod(prisma, scope('2026-08-10', '2026-08-10'));
  assert.deepEqual(cashFlow.map((row) => [row.method, row.amount]), [['Efectivo', 50000]]);

  const day = scope('2026-08-10', '2026-08-10');
  const byMethod = await salePaymentsByMethod(prisma, day);
  assert.deepEqual(
    byMethod.map((group) => [group.paymentMethodId, Number(group._sum.amount), group._count._all]),
    [[cashId, 50000, 3]]
  );
  assert.deepEqual(await salePaymentsByMethod(prisma, day, creditId), [], 'filtrar por Crédito no inventa cobros');
});

test('#184: cada abono cuenta en el día de Bogotá del pago, no en el de la venta', async () => {
  const shift = await db.cashShift.findFirstOrThrow({ where: { cashRegisterId: registerId } });
  const sell = (n: number, status: 'PENDING' | 'CANCELLED', saleDate: Date, payments: Array<[Date, number]>) =>
    db.sale.create({
      data: {
        organizationId, storeId, userId, sellerId, shiftId: shift.id, saleNumber: `T28-${n}`,
        subtotal: 50000, total: 50000, status, saleDate,
        salePayments: {
          create: payments.map(([paymentDate, amount]) => ({ paymentMethodId: cashId, shiftId: shift.id, amount, paymentDate })),
        },
      },
    });
  const june = new Date('2026-06-10T15:00:00.000Z');
  const lateJuly20 = new Date('2026-07-21T04:30:00.000Z'); // 23:30 Bogotá del 20
  await sell(30, 'PENDING', june, [[june, 4000], [lateJuly20, 7000]]);
  await sell(31, 'CANCELLED', june, [[lateJuly20, 9000]]); // anulada: no cuenta en ningún periodo

  const collected = async (date: string) => {
    const flow = await dailyPaymentsByMethod(prisma, scope(date, date));
    const byMethod = await salePaymentsByMethod(prisma, scope(date, date));
    return {
      flow: flow.map((row) => [row.day, row.amount]),
      byMethod: byMethod.map((group) => [Number(group._sum.amount), group._count._all]),
    };
  };
  assert.deepEqual(await collected('2026-07-20'), { flow: [['2026-07-20', 7000]], byMethod: [[7000, 1]] });
  assert.deepEqual(await collected('2026-06-10'), { flow: [['2026-06-10', 4000]], byMethod: [[4000, 1]] });
  assert.deepEqual(await collected('2026-07-21'), { flow: [], byMethod: [] }, 'las 23:30 del 20 no son del 21');
});
