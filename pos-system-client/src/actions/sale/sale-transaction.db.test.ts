import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { runAsTenant } from '@pos/core/tenant';
import { prisma } from '../utils';
import { businessDayKey } from '@/lib/time';
import { dailyPaymentsByMethod } from '@pos/core/report-queries';
import { addSalePaymentForActor } from '../sale-payment/sale-payment-transaction';
import type { CreateSaleInput } from './sale.schemas';
import { cancelSaleForActor, createSaleForActor } from './sale-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const app = appDb(() => actor.organizationId);
const TAG = `CI-17-${Date.now()}`;
let actor: Actor;
let storeId: string;
let cashId: string;
let cashRegisterId: string;
let cashRegisterId2: string;
let adminUserId: string;
let sellerId: string;
let ownSellerId: string;
let inactiveSellerId: string;
let foreignSellerId: string;
let foreignOrgId: string;
const productIds: string[] = [];
const sellerIds: string[] = [];
const customerIds: string[] = [];
const extraUserIds: string[] = [];

before(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const admin = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-owner@test.co`, name: `${TAG} Owner`, emailVerified: true },
  });
  const adminUser = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-admin@test.co`, name: `${TAG} Admin`, emailVerified: true },
  });
  extraUserIds.push(admin.id, adminUser.id);
  adminUserId = adminUser.id;
  actor = { userId: admin.id, organizationId: org.id, role: 'OWNER', storeId: null };
  const store = await db.store.create({
    data: { organizationId: org.id, name: TAG, address: 'Prueba CI', saleNumberPrefix: 'T17' },
  });
  storeId = store.id;
  const register = await db.cashRegister.create({
    data: { organizationId: org.id, storeId, name: `${TAG}-caja` },
  });
  cashRegisterId = register.id;
  const register2 = await db.cashRegister.create({
    data: { organizationId: org.id, storeId, name: `${TAG}-caja-2` },
  });
  cashRegisterId2 = register2.id;
  await db.cashShift.create({
    data: { organizationId: org.id, cashRegisterId, openedById: admin.id, base: 0 },
  });
  await db.cashShift.create({
    data: { organizationId: org.id, cashRegisterId: cashRegisterId2, openedById: adminUserId, base: 0 },
  });
  const cash = await db.paymentMethod.findFirstOrThrow({ where: { organizationId: org.id, name: 'Efectivo' } });
  cashId = cash.id;

  const seller = await db.seller.create({ data: { organizationId: org.id, name: `${TAG}-vendedor` } });
  sellerId = seller.id;
  const inactive = await db.seller.create({
    data: { organizationId: org.id, name: `${TAG}-inactivo`, isActive: false },
  });
  inactiveSellerId = inactive.id;
  const foreignOrg = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org', isDeleted: false } });
  foreignOrgId = foreignOrg.id;
  const foreign = await db.seller.create({ data: { organizationId: foreignOrgId, name: `${TAG}-ajeno` } });
  foreignSellerId = foreign.id;
  sellerIds.push(seller.id, inactive.id, foreign.id);

  const own = await db.seller.create({
    data: { organizationId: org.id, userId: actor.userId, name: `${TAG}-propio` },
  });
  ownSellerId = own.id;
  sellerIds.push(own.id);
});


after(async () => {
  await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS cc17_fail ON sale_payments');
  await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS cc17_fail ON stock_movements');
  await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS cc17_fail()');
  await db.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
  await db.pendingSalePayment.deleteMany({ where: { pendingSale: { storeId } } });
  await db.pendingSaleItem.deleteMany({ where: { pendingSale: { storeId } } });
  await db.pendingSale.deleteMany({ where: { storeId } });
  await db.salePayment.deleteMany({ where: { sale: { storeId } } });
  await db.saleItem.deleteMany({ where: { sale: { storeId } } });
  await db.sale.deleteMany({ where: { storeId } });
  await db.seller.deleteMany({ where: { id: { in: sellerIds } } });
  await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  await db.cashShift.deleteMany({ where: { cashRegisterId: { in: [cashRegisterId, cashRegisterId2] } } });
  await db.cashRegister.deleteMany({ where: { id: { in: [cashRegisterId, cashRegisterId2] } } });
  await db.user.deleteMany({ where: { id: { in: extraUserIds } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await db.store.deleteMany({ where: { id: storeId } });
  await app.$disconnect();
  await db.$disconnect();
});

const nextWeek = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

const newProduct = async (stock: number, salePrice = 1000) => {
  const product = await db.product.create({
    data: {
      organizationId: actor.organizationId,
      name: `${TAG}-${productIds.length}`,
      costPrice: 500,
      salePrice,
      currentStock: stock,
    },
  });
  productIds.push(product.id);
  return product.id;
};

const stockOf = async (productId: string) =>
  (await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock;

const failOn = async (table: 'sale_payments' | 'stock_movements', when: string) => {
  await db.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION cc17_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'CC-POS-09 fallo inyectado'; END $$`
  );
  await db.$executeRawUnsafe(
    `CREATE TRIGGER cc17_fail BEFORE INSERT ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION cc17_fail()`
  );
};
const stopFailing = (table: 'sale_payments' | 'stock_movements') =>
  db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS cc17_fail ON ${table}`);

const sellOne = (productId: string) =>
  createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

test('con stock 3 y 8 ventas simultáneas de 1 unidad se confirman 3, el stock queda en 0 y los consecutivos no se repiten', async () => {
  const productId = await newProduct(3);

  const results = await Promise.all(Array.from({ length: 8 }, () => sellOne(productId)));

  const created = results.filter((r) => r.status === 201);
  assert.equal(created.length, 3, results.map((r) => `${r.status} ${r.message}`).join(' | '));
  assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 400));
  assert.equal(await stockOf(productId), 0);
  const sales = await db.sale.findMany({ where: { storeId, saleItems: { some: { productId } } } });
  assert.deepEqual(sales.map((s) => s.saleNumber).sort(), ['T17-000001', 'T17-000002', 'T17-000003']);
  const movements = await db.stockMovement.findMany({ where: { productId, type: 'OUT' } });
  assert.equal(movements.length, 3);
  assert.deepEqual(movements.map((m) => m.newStock).sort(), [0, 1, 2]);
  assert.equal((await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber, 3);
});

test('#230: de varias ventas a la vez de la última unidad se guarda una y las demás dicen qué producto, cuánto pidieron y cuánto queda', async () => {
  const productId = await newProduct(1);
  const { name } = await db.product.findUniqueOrThrow({ where: { id: productId } });

  const results = await Promise.all(Array.from({ length: 4 }, () => sellOne(productId)));

  const outcome = results.map((r) => `${r.status} ${r.message}`).join(' | ');
  assert.equal(results.filter((r) => r.status === 201).length, 1, outcome);
  const rejected = results.filter((r) => r.status !== 201);
  assert.equal(rejected.length, 3, outcome);
  for (const result of rejected) {
    assert.equal(result.status, 400, outcome);
    assert.deepEqual(result.stockShortages, [{ productId, productName: name, requested: 1, available: 0 }]);
  }
  assert.equal(await stockOf(productId), 0);
  assert.equal(await db.saleItem.count({ where: { productId } }), 1);
});

test('#230: el rechazo informa todos los productos sin stock, con lo pedido en total por producto', async () => {
  const enough = await newProduct(5);
  const short = await newProduct(2);
  const empty = await newProduct(0);
  const nameOf = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).name;

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [
      { productId: enough, quantity: 1, unitPrice: 1000 },
      { productId: short, quantity: 2, unitPrice: 1000 },
      { productId: empty, quantity: 1, unitPrice: 1000 },
      { productId: short, quantity: 1, unitPrice: 1000 },
    ],
    salePayments: [{ paymentMethodId: cashId, amount: 5000 }],
  });

  assert.equal(result.status, 400, result.message);
  const byProduct = [...(result.stockShortages ?? [])].sort((a, b) => a.requested - b.requested);
  assert.deepEqual(byProduct, [
    { productId: empty, productName: await nameOf(empty), requested: 1, available: 0 },
    { productId: short, productName: await nameOf(short), requested: 3, available: 2 },
  ]);
  assert.deepEqual([await stockOf(enough), await stockOf(short), await stockOf(empty)], [5, 2, 0]);
});

test('#28: una venta de muchas líneas descuenta todo en lote; un producto repetido encadena el stock anterior y nuevo', async () => {
  const repeated = await newProduct(10);
  const others = await Promise.all(Array.from({ length: 8 }, () => newProduct(5)));
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [
      { productId: repeated, quantity: 3, unitPrice: 1000 },
      ...others.map((productId) => ({ productId, quantity: 2, unitPrice: 1000 })),
      { productId: repeated, quantity: 4, unitPrice: 1000 },
    ],
    salePayments: [{ paymentMethodId: cashId, amount: 23000 }],
  });
  assert.equal(result.status, 201, result.message);
  const saleId = result.data!.id;

  assert.equal(await stockOf(repeated), 3);
  for (const productId of others) assert.equal(await stockOf(productId), 3);
  assert.equal(await db.saleItem.count({ where: { saleId } }), 10);
  assert.equal(await db.salePayment.count({ where: { saleId } }), 1);
  const chained = await db.stockMovement.findMany({
    where: { productId: repeated, reference: saleId },
    orderBy: { newStock: 'desc' },
  });
  assert.deepEqual(
    chained.map((m) => [m.type, m.previousStock, m.newStock]).sort(),
    [['OUT', 10, 7], ['OUT', 7, 3]].sort(),
    'cada línea deja su movimiento y el stock se encadena'
  );
  assert.equal(await db.stockMovement.count({ where: { reference: saleId } }), 10);
});

test('#28: si una línea del lote no tiene stock, la venta se rechaza con 400 y nada cambia', async () => {
  const enough = await newProduct(5);
  const short = await newProduct(2);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [
      { productId: enough, quantity: 1, unitPrice: 1000 },
      { productId: short, quantity: 2, unitPrice: 1000 },
      { productId: short, quantity: 1, unitPrice: 1000 },
    ],
    salePayments: [{ paymentMethodId: cashId, amount: 4000 }],
  });
  assert.equal(result.status, 400);
  assert.match(result.message, /Stock insuficiente para .*Disponible: 0, Requerido: 1/);
  assert.equal(await stockOf(enough), 5);
  assert.equal(await stockOf(short), 2);
  assert.equal(await db.sale.count({ where: { storeId } }), salesBefore);
  assert.equal(await db.stockMovement.count({ where: { productId: { in: [enough, short] } } }), 0);
});

test('si falla un paso de la venta no queda venta, movimiento de stock ni consecutivo consumido', async () => {
  const productId = await newProduct(5);
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;
  const salesBefore = await db.sale.count({ where: { storeId } });
  await failOn('sale_payments', `NEW.notes = '${TAG}-falla'`);
  try {
    const result = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PAID' },
      saleItems: [{ productId, quantity: 2, unitPrice: 1000 }],
      salePayments: [{ paymentMethodId: cashId, amount: 2000, notes: `${TAG}-falla` }],
    });
    assert.notEqual(result.status, 201);
  } finally {
    await stopFailing('sale_payments');
  }

  assert.equal(await stockOf(productId), 5);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 0);
  assert.equal(await db.saleItem.count({ where: { productId } }), 0);
  assert.equal(await db.sale.count({ where: { storeId } }), salesBefore, 'sin fila en sales');
  assert.equal((await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber, counterBefore);
});

const intactAfter = async (productId: string, salesBefore: number, counterBefore: number) => {
  assert.equal(await db.sale.count({ where: { storeId } }), salesBefore);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 0);
  assert.equal(await stockOf(productId), 5);
  assert.equal((await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber, counterBefore);
};

test('vender sin vendedor falla sin dejar nada guardado', async () => {
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  } as unknown as CreateSaleInput);

  assert.equal(result.status, 400, result.message);
  await intactAfter(productId, salesBefore, counterBefore);
});

test('vender con un vendedor inactivo falla sin dejar nada guardado', async () => {
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId: inactiveSellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 400, result.message);
  assert.match(result.message, /vendedor/i);
  await intactAfter(productId, salesBefore, counterBefore);
});

test('vender a un cliente desactivado falla sin dejar nada guardado', async () => {
  const customer = await db.customer.create({
    data: { organizationId: actor.organizationId, firstName: TAG, lastName: 'Desactivado', isActive: false },
  });
  customerIds.push(customer.id);
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, customerId: customer.id, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 400, result.message);
  assert.equal(result.message, 'El cliente está desactivado: no se le puede vender');
  await intactAfter(productId, salesBefore, counterBefore);
});

test('vender con un vendedor eliminado falla sin dejar nada guardado y las ventas pasadas lo conservan', async () => {
  const org = actor.organizationId;
  const doomed = await db.seller.create({ data: { organizationId: org, name: `${TAG}-eliminado` } });
  sellerIds.push(doomed.id);
  const pastProductId = await newProduct(5);
  const productId = await newProduct(5);

  const before = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId: doomed.id, status: 'PAID' },
    saleItems: [{ productId: pastProductId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });
  assert.equal(before.status, 201, before.message);
  const pastSaleId = before.data!.id;

  await db.seller.update({ where: { id: doomed.id }, data: { isDeleted: true, deletedAt: new Date() } });

  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId: doomed.id, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 400, result.message);
  assert.match(result.message, /vendedor/i);
  await intactAfter(productId, salesBefore, counterBefore);

  const past = await db.sale.findUniqueOrThrow({ where: { id: pastSaleId }, include: { seller: true } });
  assert.equal(past.seller.name, `${TAG}-eliminado`);
});

test('vender con un vendedor de otra organización falla sin dejar nada guardado', async () => {
  assert.notEqual(foreignOrgId, actor.organizationId);
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId: foreignSellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 400, result.message);
  await intactAfter(productId, salesBefore, counterBefore);
});

test('vender con una unidad de medida de otra organización falla sin dejar nada guardado', async () => {
  const foreignUnit = await db.unitMeasure.create({
    data: { organizationId: foreignOrgId, name: `${TAG}-unidad`, abbreviation: `${TAG}-u` },
  });
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;

  try {
    const result = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PAID' },
      saleItems: [{ productId, unitMeasureId: foreignUnit.id, quantity: 1, unitPrice: 1000 }],
      salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
    });

    assert.equal(result.status, 400, result.message);
    assert.match(result.message, /unidades de medida/);
    await intactAfter(productId, salesBefore, counterBefore);
  } finally {
    await db.unitMeasure.delete({ where: { id: foreignUnit.id } });
  }
});

test('vender en una tienda de otra organización falla sin dejar nada guardado', async () => {
  const foreignStore = await db.store.findFirstOrThrow({ where: { organizationId: foreignOrgId, isDeleted: false } });
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;
  const foreignBefore = await db.store.findUniqueOrThrow({ where: { id: foreignStore.id } });
  const foreignSales = await db.sale.count({ where: { storeId: foreignStore.id } });

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId: foreignStore.id, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 400, result.message);
  assert.equal(await db.sale.count({ where: { storeId: foreignStore.id } }), foreignSales);
  assert.equal(
    (await db.store.findUniqueOrThrow({ where: { id: foreignStore.id } })).lastSaleNumber,
    foreignBefore.lastSaleNumber
  );
  await intactAfter(productId, salesBefore, counterBefore);
});

test('#597: la venta de la web guarda el costo del producto de ese momento, también sin stock, y editarlo después no la cambia', async () => {
  const withStock = await newProduct(10);
  const withoutStock = await newProduct(0);
  await db.product.update({ where: { id: withStock }, data: { costPrice: 321.45 } });
  await db.product.update({ where: { id: withoutStock }, data: { costPrice: 99.99 } });

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [
      { productId: withStock, quantity: 2, unitPrice: 1000 },
      { productId: withoutStock, quantity: 3, unitPrice: 1000 },
    ],
    salePayments: [{ paymentMethodId: cashId, amount: 5000 }],
    approveWithoutStock: true,
  });
  assert.equal(result.status, 201, result.message);
  const shown = (result.data as unknown as { saleItems: Record<string, unknown>[] }).saleItems;
  assert.equal(shown.length, 2);
  assert.ok(shown.every((line) => !('unitCost' in line)), 'el costo no sale de la venta hacia la pantalla');
  await db.product.updateMany({ where: { id: { in: [withStock, withoutStock] } }, data: { costPrice: 777 } });

  const lines = await db.saleItem.findMany({
    where: { saleId: result.data!.id },
    select: { productId: true, unitCost: true },
  });
  assert.deepEqual(
    Object.fromEntries(lines.map((line) => [line.productId, Number(line.unitCost)])),
    { [withStock]: 321.45, [withoutStock]: 99.99 },
  );
});

test('la venta rápida se atribuye al vendedor propio del que registra y guarda aparte el usuario', async () => {
  const productId = await newProduct(5);

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId: ownSellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 201, result.message);
  const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id } });
  assert.equal(saved.sellerId, ownSellerId);
  assert.equal(saved.userId, actor.userId);
});

test('cambiar de vendedor atribuye la venta al elegido', async () => {
  const productId = await newProduct(5);

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 201, result.message);
  const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id } });
  assert.equal(saved.sellerId, sellerId);
  assert.equal(saved.userId, actor.userId);
});

test('dos vendedores con el mismo nombre conviven si solo uno tiene cuenta', async () => {
  const manual = await db.seller.create({
    data: { organizationId: actor.organizationId, name: `${TAG}-mismo-nombre` },
  });
  sellerIds.push(manual.id);

  const user = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-solo@test.co`, name: `${TAG} Solo`, emailVerified: true },
  });
  extraUserIds.push(user.id);
  const linked = await db.seller.create({
    data: { organizationId: actor.organizationId, userId: user.id, name: `${TAG}-mismo-nombre` },
  });
  sellerIds.push(linked.id);

  const sameName = await db.seller.findMany({
    where: { organizationId: actor.organizationId, name: `${TAG}-mismo-nombre`, isDeleted: false },
  });
  assert.deepEqual(new Set(sameName.map((seller) => seller.userId)), new Set([user.id, null]));

  await assert.rejects(
    db.seller.create({
      data: { organizationId: actor.organizationId, userId: user.id, name: `${TAG}-otro` },
    })
  );
});

test('anular una venta devuelve el stock en la misma transacción', async () => {
  const productId = await newProduct(4);
  const sale = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 3, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: 3000 }],
  });
  assert.equal(sale.status, 201, sale.message);
  const saleId = sale.data!.id;
  assert.equal(await stockOf(productId), 1);

  await failOn('stock_movements', `NEW.product_id = '${productId}'::uuid AND NEW.type = 'IN'`);
  try {
    const failed = await cancelSaleForActor(app, actor, saleId, 'prueba');
    assert.notEqual(failed.status, 200);
  } finally {
    await stopFailing('stock_movements');
  }
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PAID');
  assert.equal(await stockOf(productId), 1);

  const cancelled = await cancelSaleForActor(app, actor, saleId, 'prueba');
  assert.equal(cancelled.status, 200, cancelled.message);
  assert.equal(cancelled.data!.status, 'CANCELLED');
  assert.equal(cancelled.data!.notes, '\nCANCELADO: prueba');
  assert.equal(await stockOf(productId), 4);
  const back = await db.stockMovement.findMany({ where: { productId, type: 'IN', reference: saleId } });
  assert.deepEqual(back.map((m) => [m.quantity, m.previousStock, m.newStock]), [[3, 1, 4]]);
});

const sellerActor = async (): Promise<Actor> => ({
  userId: adminUserId,
  organizationId: actor.organizationId,
  role: 'ADMIN',
  storeId,
});

test('un administrador que envía un precio distinto al del producto recibe error y no se guarda la venta', async () => {
  const productId = await newProduct(5);
  const salesBefore = await db.sale.count({ where: { storeId } });

  const result = await createSaleForActor(app, await sellerActor(), {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: 1 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1 }],
  });

  assert.equal(result.status, 403, result.message);
  assert.match(result.message, /^El precio de CI-17-\d+-\d+ cambió\. Recarga la venta$/);
  assert.equal(await db.sale.count({ where: { storeId } }), salesBefore);
  assert.equal(await stockOf(productId), 5);
});

test('un administrador no vende en otra tienda de su organización (403) y no se guarda nada', async () => {
  const otherStore = await db.store.create({
    data: { organizationId: actor.organizationId, name: `${TAG}-otra`, address: 'Prueba CI', saleNumberPrefix: 'T17B' },
  });
  const productId = await newProduct(5);
  try {
    const result = await createSaleForActor(app, await sellerActor(), {
      saleData: { storeId: otherStore.id, sellerId, status: 'PAID' },
      saleItems: [{ productId, quantity: 1, unitPrice: 1000 }],
      salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
    });

    assert.equal(result.status, 403, result.message);
    assert.equal(result.message, 'Solo puedes registrar ventas en tu tienda asignada');
    assert.equal(await db.sale.count({ where: { storeId: otherStore.id } }), 0);
    assert.equal((await db.store.findUniqueOrThrow({ where: { id: otherStore.id } })).lastSaleNumber, 0);
    assert.equal(await stockOf(productId), 5);
  } finally {
    await db.store.delete({ where: { id: otherStore.id } });
  }
});

test('la venta de un administrador guarda el precio del producto aunque no lo envíe', async () => {
  const productId = await newProduct(5);

  const result = await createSaleForActor(app, await sellerActor(), {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 2 }],
    salePayments: [{ paymentMethodId: cashId, amount: 2000 }],
  });

  assert.equal(result.status, 201, result.message);
  const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id }, include: { saleItems: true } });
  assert.equal(saved.saleItems[0].unitPrice.toString(), '1000');
  assert.equal(saved.saleItems[0].subtotal.toString(), '2000');
  assert.equal(saved.total.toString(), '2000');
});

test('3 × 33,33 da un total de 99,99 igual a la suma de la base y exige pagar exacto', async () => {
  const productId = await newProduct(10, 33.33);
  const sell = (amount: number) =>
    createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PAID' },
      saleItems: [{ productId, quantity: 3 }],
      salePayments: [{ paymentMethodId: cashId, amount }],
    });

  const short = await sell(99.98);
  assert.equal(short.status, 400, 'un centavo de menos no cuadra');

  const result = await sell(99.99);
  assert.equal(result.status, 201, result.message);
  const [row] = await db.$queryRaw<{ total: string; items: string }[]>`
    SELECT s.total::text AS total, SUM(i.subtotal)::text AS items
    FROM sales s JOIN sale_items i ON i.sale_id = s.id
    WHERE s.id = ${result.data!.id}::uuid GROUP BY s.total`;
  assert.deepEqual(row, { total: '99.99', items: '99.99' });
});

test('#120: una venta pendiente acepta un pago parcial y el saldo es el total menos los pagos', async () => {
  const productId = await newProduct(10, 1000);
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PENDING', dueDate: nextWeek() },
    saleItems: [{ productId, quantity: 3 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000 }],
  });

  assert.equal(result.status, 201, result.message);
  const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id }, include: { salePayments: true } });
  assert.equal(saved.status, 'PENDING');
  assert.equal(saved.total.toString(), '3000');
  assert.equal(saved.salePayments.length, 1);
  assert.equal(saved.salePayments[0].amount.toString(), '1000');
});

test('#120: una venta pendiente sin ningún pago se guarda con el total por cobrar', async () => {
  const productId = await newProduct(10, 1000);
  for (const salePayments of [undefined, []]) {
    const result = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PENDING', dueDate: nextWeek() },
      saleItems: [{ productId, quantity: 2 }],
      salePayments,
    });
    assert.equal(result.status, 201, result.message);
    const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id }, include: { salePayments: true } });
    assert.equal(saved.salePayments.length, 0);
    assert.equal(saved.total.toString(), '2000');
  }
});

test('#120: una venta pendiente no admite pagos que superen el total', async () => {
  const productId = await newProduct(10, 1000);
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PENDING', dueDate: nextWeek() },
    saleItems: [{ productId, quantity: 1 }],
    salePayments: [{ paymentMethodId: cashId, amount: 1000.01 }],
  });
  assert.equal(result.status, 400);
  assert.equal(result.message, 'El total de pagos excede el total de la venta');
  assert.equal(await stockOf(productId), 10);
});

test('#120: los errores de validación de monto, cantidad y texto salen en español', async () => {
  const productId = await newProduct(10, 1000);
  const sell = (quantity: number, unitPrice: number, notes = '') =>
    createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PENDING', notes },
      saleItems: [{ productId, quantity, unitPrice }],
    });

  assert.equal((await sell(1, -5)).message, 'El monto no puede ser negativo');
  assert.equal((await sell(1.5, 10)).message, 'La cantidad debe ser un número entero');
  assert.equal((await sell(0, 10)).message, 'La cantidad debe ser mayor a 0');
  assert.equal((await sell(1, 10, 'x'.repeat(2001))).message, 'El texto no puede superar 2000 caracteres');
});

test('#120: una venta pagada sigue exigiendo que los pagos sumen el total, aunque pague de menos', async () => {
  const productId = await newProduct(10, 1000);
  for (const salePayments of [[{ paymentMethodId: cashId, amount: 500 }]]) {
    const result = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PAID' },
      saleItems: [{ productId, quantity: 1 }],
      salePayments,
    });
    assert.equal(result.status, 400);
    assert.equal(result.message, 'El total de pagos no coincide con el total de la venta');
  }
  assert.equal(await stockOf(productId), 10);
});

test('#325: una venta pagada sin pagos se rechaza', async () => {
  const productId = await newProduct(10, 1000);
  for (const salePayments of [undefined, []]) {
    const result = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PAID' },
      saleItems: [{ productId, quantity: 1 }],
      salePayments,
    });
    assert.equal(result.status, 400);
    assert.equal(result.message, 'Una venta pagada necesita sus pagos: registra con qué pagó el cliente');
  }
  assert.equal(await stockOf(productId), 10);
});

test('#325: una venta a crédito sin fecha de vencimiento se rechaza', async () => {
  const productId = await newProduct(10, 1000);
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PENDING' },
    saleItems: [{ productId, quantity: 1 }],
  });
  assert.equal(result.status, 400);
  assert.equal(result.message, 'La venta a crédito necesita la fecha de vencimiento');
  assert.equal(await stockOf(productId), 10);
});

test('#325: el medio de pago Crédito se rechaza: el crédito es el estado de la venta', async () => {
  const productId = await newProduct(10, 1000);
  const credit = await db.paymentMethod.create({
    data: { organizationId: actor.organizationId, name: `${TAG}-credito`, type: 'CREDIT' },
  });
  try {
    const result = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PENDING', dueDate: nextWeek() },
      saleItems: [{ productId, quantity: 3 }],
      salePayments: [{ paymentMethodId: credit.id, amount: 3000 }],
    });
    assert.equal(result.status, 400, result.message);
    assert.match(result.message, /Crédito ya no se usa/);

    const paidWithCredit = await createSaleForActor(app, actor, {
      saleData: { storeId, sellerId, status: 'PAID' },
      saleItems: [{ productId, quantity: 1 }],
      salePayments: [{ paymentMethodId: credit.id, amount: 1000 }],
    });
    assert.equal(paidWithCredit.status, 400, 'pagada solo a crédito no cuadra');
    assert.match(paidWithCredit.message, /Crédito ya no se usa/);
    assert.equal(await stockOf(productId), 10);
  } finally {
    await db.paymentMethod.deleteMany({ where: { id: credit.id } });
  }
});

test('7 × 1,15 pagado con el monto que calcula el navegador (8.049999999999999) se guarda', async () => {
  const productId = await newProduct(10, 1.15);

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 7 }],
    salePayments: [{ paymentMethodId: cashId, amount: 7 * 1.15 }],
  });

  assert.equal(7 * 1.15, 8.049999999999999);
  assert.equal(result.status, 201, result.message);
  const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id }, include: { salePayments: true } });
  assert.equal(saved.total.toString(), '8.05');
  assert.equal(saved.salePayments[0].amount.toString(), '8.05');
});

test('un precio del propietario con más de 2 decimales se guarda redondeado y el total cuadra', async () => {
  const productId = await newProduct(10);

  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 3, unitPrice: 33.333 }],
    salePayments: [{ paymentMethodId: cashId, amount: 99.99 }],
  });

  assert.equal(result.status, 201, result.message);
  const saved = await db.sale.findUniqueOrThrow({ where: { id: result.data!.id }, include: { saleItems: true } });
  assert.equal(saved.saleItems[0].unitPrice.toString(), '33.33');
  assert.equal(saved.saleItems[0].subtotal.toString(), '99.99');
  assert.equal(saved.total.toString(), '99.99');
});

const sellDated = async (saleDate: Date, status: 'PAID' | 'PENDING' = 'PAID', amount = 1000) => {
  const registeredAt = new Date();
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status, saleDate, ...(status === 'PENDING' ? { dueDate: nextWeek() } : {}) },
    saleItems: [{ productId: await newProduct(1), quantity: 1, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount, paymentDate: registeredAt }],
  });
  assert.equal(result.status, 201, result.message);
  const payment = await db.salePayment.findFirstOrThrow({ where: { saleId: result.data!.id } });
  return { saleId: result.data!.id, paymentDate: payment.paymentDate, registeredAt };
};

const cashFlowOf = async (day: Date) => {
  const key = businessDayKey(day);
  const rows = await runAsTenant(actor.organizationId, () =>
    dailyPaymentsByMethod(prisma, { organizationId: actor.organizationId, storeId, startDate: key, endDate: key })
  );
  return rows.reduce((sum, row) => sum + row.amount, 0);
};

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

test('#198: una venta de contado con fecha de ayer aparece en el flujo de caja de ayer', async () => {
  const yesterday = daysAgo(1);
  const todayBefore = await cashFlowOf(new Date());

  const { paymentDate } = await sellDated(yesterday);

  assert.equal(paymentDate.toISOString(), yesterday.toISOString());
  assert.equal(await cashFlowOf(yesterday), 1000);
  assert.equal(await cashFlowOf(new Date()), todayBefore, 'no suma al día en que se registró');
});

test('#198: el pago de una venta de hoy conserva la hora en que se registró', async () => {
  const { paymentDate, registeredAt } = await sellDated(new Date(Date.now() - 1));

  assert.equal(paymentDate.toISOString(), registeredAt.toISOString());
});

test('#198: un abono posterior a una venta con fecha pasada conserva su propia fecha', async () => {
  const saleDate = daysAgo(3);
  const { saleId, paymentDate } = await sellDated(saleDate, 'PENDING', 400);
  assert.equal(paymentDate.toISOString(), saleDate.toISOString(), 'el pago inicial va con la venta');
  const before = Date.now();

  const abono = await addSalePaymentForActor(app, actor, saleId, { paymentMethodId: cashId, amount: 600 });

  assert.equal(abono.status, 201, abono.message);
  assert.ok(abono.data!.paymentDate.getTime() >= before);
  assert.equal(await cashFlowOf(saleDate), 400);
});
