import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Decimal real de Prisma: los totales de venta se calculan con él (CC-POS-10).
const { Decimal } = createRequire(import.meta.url)('@prisma/client/runtime/client');
globalThis.__Decimal = Decimal;

// Contrato de ventas (sale, sale-item, sale-payment): identidad y tenant salen
// del actor de sesión; IDs de organización/usuario del cliente se ignoran.
const ID = {
  saleB: '00000000-0000-4000-8000-0000000000b1',
  itemB: '00000000-0000-4000-8000-0000000000b2',
  paymentB: '00000000-0000-4000-8000-0000000000b3',
  storeA: '00000000-0000-4000-8000-0000000000a1',
  storeB: '00000000-0000-4000-8000-0000000000b4',
  productA: '00000000-0000-4000-8000-0000000000a2',
  methodA: '00000000-0000-4000-8000-0000000000a3',
  sellerA: '00000000-0000-4000-8000-0000000000a4',
  sellerInactive: '00000000-0000-4000-8000-0000000000a5',
  sellerB: '00000000-0000-4000-8000-0000000000b5',
  shiftA: '00000000-0000-4000-8000-0000000000a6',
  storeA2: '00000000-0000-4000-8000-0000000000a9',
  saleA2: '00000000-0000-4000-8000-0000000000c1',
  unitA: '00000000-0000-4000-8000-0000000000d1',
  unitB: '00000000-0000-4000-8000-0000000000d2',
};
const dec = (n) => new Decimal(n);
const OWNER_A = { userId: 'admin-a', organizationId: 'org-a', role: 'OWNER', storeId: null };
const ADMIN_A = { userId: 'seller-a', organizationId: 'org-a', role: 'ADMIN', storeId: ID.storeA };
const OWNER_B = { userId: 'admin-b', organizationId: 'org-b', role: 'OWNER', storeId: null };

const state = { actor: null, calls: [], writes: [], stock: [] };
globalThis.__saleTest = state;

const saleB = () => ({
  id: ID.saleB, organizationId: 'org-b', storeId: ID.storeB, saleNumber: 'B-000001', status: 'PENDING',
  notes: null, paidDate: null, total: dec(10), subtotal: dec(10),
  saleItems: [{ id: ID.itemB, productId: 'product-b', quantity: 1 }],
  salePayments: [],
});
const itemB = () => ({ id: ID.itemB, saleId: ID.saleB, productId: 'product-b', quantity: 1, unitPrice: dec(10), sale: saleB() });
const paymentB = () => ({ id: ID.paymentB, saleId: ID.saleB, amount: dec(5), sale: saleB() });

// Venta de la organización A en OTRA tienda (#37): el administrador de la tienda A no la ve.
const saleA2 = () => ({
  id: ID.saleA2, organizationId: 'org-a', storeId: ID.storeA2, saleNumber: 'A2-000001', status: 'PENDING',
  notes: null, paidDate: null, total: dec(10), subtotal: dec(10), saleItems: [], salePayments: [],
});
/** Aplica el filtro de tienda de la consulta a las ventas del doble. */
const matchSales = (where, all) =>
  all.filter((s) => scopedOrg(where) === s.organizationId && (where.storeId === undefined || where.storeId === s.storeId));

/** org visible a una consulta: la de `where.organizationId` o `where.sale.organizationId`. */
const scopedOrg = (where = {}) => where.organizationId ?? where.sale?.organizationId;
const visibleToB = (where) => scopedOrg(where) === undefined || scopedOrg(where) === 'org-b';

const read = (model, method, handler) => async (args = {}) => {
  state.calls.push({ model, method, where: args.where, include: args.include });
  return handler(args);
};
const write = (model, method, result = () => ({})) => async (args = {}) => {
  state.writes.push({ model, method, data: args.data, where: args.where, include: args.include });
  return result(args);
};

const prisma = {
  sale: {
    findFirst: read('sale', 'findFirst', ({ where }) => {
      if (where.id === ID.saleB && visibleToB(where)) return saleB();
      const rows = matchSales(where, [saleA2()]).filter((s) => (where.id ?? s.id) === s.id && (where.saleNumber ?? s.saleNumber) === s.saleNumber);
      return rows[0] ?? null;
    }),
    findMany: read('sale', 'findMany', ({ where }) => (visibleToB(where) ? [saleB()] : matchSales(where, [saleA2()]))),
    findUnique: read('sale', 'findUnique', ({ where }) => ({ ...saleB(), id: where.id })),
    count: read('sale', 'count', () => 0),
    aggregate: read('sale', 'aggregate', () => ({ _count: { id: 0 }, _sum: { total: null }, _avg: { total: null } })),
    groupBy: read('sale', 'groupBy', () => []),
    create: write('sale', 'create', ({ data }) => ({ id: 'new-sale', saleNumber: 'A-000001', ...data })),
    update: write('sale', 'update'),
  },
  saleItem: {
    findFirst: read('saleItem', 'findFirst', ({ where }) => (where.id === ID.itemB && visibleToB(where) ? itemB() : null)),
    findMany: read('saleItem', 'findMany', ({ where }) => {
      if (visibleToB(where)) return [itemB()];
      const other = { id: 'item-a2', saleId: ID.saleA2 };
      return where.saleId === ID.saleA2 && where.sale?.organizationId === 'org-a' && (where.sale.storeId === undefined || where.sale.storeId === ID.storeA2) ? [other] : [];
    }),
    count: read('saleItem', 'count', () => 2),
    groupBy: read('saleItem', 'groupBy', () => []),
    create: write('saleItem', 'create'),
    createMany: write('saleItem', 'createMany'),
    update: write('saleItem', 'update'),
  },
  salePayment: {
    findFirst: read('salePayment', 'findFirst', ({ where }) => (where.id === ID.paymentB && visibleToB(where) ? paymentB() : null)),
    findMany: read('salePayment', 'findMany', ({ where }) => (visibleToB(where) ? [paymentB()] : [])),
    create: write('salePayment', 'create'),
    createMany: write('salePayment', 'createMany'),
    update: write('salePayment', 'update'),
  },
  store: {
    findFirst: read('store', 'findFirst', ({ where }) => (where.id === ID.storeA && where.organizationId === 'org-a' ? { id: ID.storeA } : null)),
    findUnique: read('store', 'findUnique', () => ({ id: ID.storeA, lastSaleNumber: 0, saleNumberPrefix: 'A' })),
    findMany: read('store', 'findMany', () => []),
    update: write('store', 'update', () => ({ saleNumberPrefix: 'A', lastSaleNumber: 1 })),
  },
  // #75: solo el vendedor activo de la organización A es válido.
  seller: {
    findFirst: read('seller', 'findFirst', ({ where }) =>
      where.id === ID.sellerA && where.organizationId === 'org-a' && where.isActive === true && where.isDeleted === false
        ? { id: ID.sellerA }
        : null
    ),
  },
  // #77: an OPEN shift of the actor in the sale's store.
  cashShift: {
    findFirst: read('cashShift', 'findFirst', ({ where }) =>
      where.organizationId === 'org-a' && where.openedById === 'seller-a' ? { id: ID.shiftA } : null
    ),
  },
  customer: { findFirst: read('customer', 'findFirst', () => null) },
  // #38: solo la unidad de la organización A existe para el administrador de A.
  unitMeasure: {
    findMany: read('unitMeasure', 'findMany', ({ where }) =>
      where.organizationId === 'org-a' ? where.id.in.filter((id) => id === ID.unitA).map((id) => ({ id })) : []
    ),
    findFirst: read('unitMeasure', 'findFirst', ({ where }) =>
      where.organizationId === 'org-a' && where.id === ID.unitA ? { id: ID.unitA } : null
    ),
  },
  product: {
    findMany: read('product', 'findMany', ({ where }) => (where.organizationId === 'org-a' ? [{ id: ID.productA, name: 'Producto A', currentStock: 10, salePrice: new Decimal(5) }] : [])),
    findFirst: read('product', 'findFirst', () => null),
    findUnique: read('product', 'findUnique', () => null),
    findFirstOrThrow: read('product', 'findFirstOrThrow', ({ where }) => ({ id: where.id, currentStock: 10, salePrice: new Decimal(5) })),
    update: write('product', 'update'),
    updateMany: async ({ where, data }) => {
      state.stock.push({ where, data });
      return { count: 1 };
    },
  },
  // #66: los ítems de venta bloquean la fila de la venta antes de tocar el stock.
  $queryRaw: async (strings, ...values) => {
    const [saleId, organizationId] = values;
    return strings.join('?').includes('FROM sales') && saleId === ID.saleB && organizationId === 'org-b'
      ? [{ id: saleId }]
      : [];
  },
  auditLog: { create: write('auditLog', 'create') },
  paymentMethod: {
    findMany: read('paymentMethod', 'findMany', ({ where }) => (where.organizationId === 'org-a' ? [{ id: ID.methodA }] : [])),
    findFirst: read('paymentMethod', 'findFirst', () => null),
  },
  stockMovement: { create: write('stockMovement', 'create') },
  $transaction: async (fn) => fn(prisma),
};
globalThis.__salePrisma = prisma;

const mocks = {
  '@pos/core/prisma/client': `
    export const Prisma = { PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {}, Decimal: globalThis.__Decimal };
    export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };
    export const SaleStatus = { PAID: 'PAID', PENDING: 'PENDING', OVERDUE: 'OVERDUE', CANCELLED: 'CANCELLED' };
    export const PaymentType = { CASH: 'CASH', CREDIT: 'CREDIT' };
    export const CashShiftStatus = { OPEN: 'OPEN', CLOSING: 'CLOSING', CLOSED: 'CLOSED' };
    export const CashMovementType = { WITHDRAWAL: 'WITHDRAWAL', DEPOSIT: 'DEPOSIT', REFUND: 'REFUND' };`,
  // The shift rules of the core (#307): the double answers the actor's open shift.
  '@pos/core/shifts': `
    export const SHIFT_IN_CLOSING_MESSAGE = 'Este turno está en cierre';
    export const NOT_CLOSED = { not: 'CLOSED' };
    export const isShiftInClosingError = () => false;`,
  '@pos/core/shift-close': `
    export const lockOwnShift = async (tx, actor) => {
      const shift = await tx.cashShift.findFirst({ where: { organizationId: actor.organizationId, openedById: actor.userId } });
      return shift && { ...shift, status: 'OPEN' };
    };`,
  '@/lib/auth/actor': `
    export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
    export const getActor = async () => {
      const actor = globalThis.__saleTest.actor;
      if (!actor) throw new ActorError('UNAUTHENTICATED');
      if (actor === 'NO_MEMBERSHIP') throw new ActorError('FORBIDDEN');
      return actor;
    };
    export const requireActor = async (options = {}) => {
      const actor = await getActor();
      if (options.roles && !options.roles.includes(actor.role)) throw new ActorError('FORBIDDEN');
      return actor;
    };
    export const actorErrorResponse = (error) => error?.name === 'ActorError' || error instanceof ActorError ? { status: error.status, message: error.message, data: null } : null;`,
  '../utils': 'export const prisma = globalThis.__salePrisma; export const serializeDecimals = (value) => value;',
  '../stock-movement/record-stock-movement': `
    export class StockMovementError extends Error {}
    export class InsufficientStockError extends StockMovementError {}
    export const recordStockMovement = async (tx, orgId, userId, data) => { globalThis.__saleTest.stock.push({ orgId, userId, data }); return {}; };
    export const recordStockMovements = async (tx, orgId, userId, movements) => { for (const data of movements) globalThis.__saleTest.stock.push({ orgId, userId, data }); };`,
};

const sale = await loadWithMocks('src/actions/sale/sale.actions.ts', mocks);
const saleItem = await loadWithMocks('src/actions/sale-item/sale-item.actions.ts', mocks);
const salePayment = await loadWithMocks('src/actions/sale-payment/sale-payment.actions.ts', mocks);

function reset(actor) {
  state.actor = actor;
  state.calls = [];
  state.writes = [];
  state.stock = [];
}

// Payload hostil: IDs ajenos mezclados en todos los argumentos posibles.
const foreign = { organizationId: 'org-b', userId: 'admin-b', orgId: 'org-b' };

/** Acciones sobre un recurso de la organización B, con su resultado esperado para un admin de A. */
const resourceActions = {
  'sale.getSaleById': { run: () => sale.getSaleById(ID.saleB), expectA: 404 },
  'sale.getSaleBySaleNumber': { run: () => sale.getSaleBySaleNumber(ID.storeB, 'B-000001'), expectA: 404 },
  'sale.updateSale': { run: () => sale.updateSale(ID.saleB, { notes: 'x', ...foreign }), expectA: 404, adminOnly: true },
  'sale.cancelSale': { run: () => sale.cancelSale(ID.saleB, 'x'), expectA: 404 },
  'sale.softDeleteSale': { run: () => sale.softDeleteSale(ID.saleB), expectA: 404, adminOnly: true },
  'saleItem.addSaleItem': { run: () => saleItem.addSaleItem(ID.saleB, { productId: ID.productA, quantity: 1, unitPrice: 1, ...foreign }), expectA: 404, adminOnly: true },
  'saleItem.updateSaleItem': { run: () => saleItem.updateSaleItem(ID.itemB, { quantity: 2 }), expectA: 404, adminOnly: true },
  'saleItem.deleteSaleItem': { run: () => saleItem.deleteSaleItem(ID.itemB), expectA: 404, adminOnly: true },
  'saleItem.getSaleItemsBySaleId': { run: () => saleItem.getSaleItemsBySaleId(ID.saleB), expectA: 200, emptyList: true },
  'salePayment.addSalePayment': { run: () => salePayment.addSalePayment(ID.saleB, { paymentMethodId: ID.methodA, amount: 1, ...foreign }), expectA: 404 },
  'salePayment.updateSalePayment': { run: () => salePayment.updateSalePayment(ID.paymentB, { amount: 1 }), expectA: 404 },
  'salePayment.deleteSalePayment': { run: () => salePayment.deleteSalePayment(ID.paymentB), expectA: 404 },
  'salePayment.getSalePaymentsBySaleId': { run: () => salePayment.getSalePaymentsBySaleId(ID.saleB), expectA: 200, emptyList: true },
};

const scopedModels = new Set(['sale', 'saleItem', 'salePayment']);

for (const [name, { run, expectA, adminOnly, emptyList }] of Object.entries(resourceActions)) {
  test(`${name}: sin sesión 401, sin membresía 403, otra organización ${expectA === 404 ? '404' : 'vacío'}, sin escrituras`, async () => {
    reset(null);
    let result = await run();
    assert.equal(result.status, 401);
    assert.equal(result.data, null);
    assert.equal(state.calls.length, 0, 'no consulta la BD sin sesión');

    reset('NO_MEMBERSHIP');
    result = await run();
    assert.equal(result.status, 403);
    assert.equal(state.calls.length, 0);

    if (adminOnly) {
      reset(ADMIN_A);
      result = await run();
      assert.equal(result.status, 403);
      assert.equal(state.calls.length, 0);
    }

    reset(OWNER_A);
    result = await run();
    assert.equal(result.status, expectA);
    if (emptyList) assert.deepEqual(result.data, []);
    else assert.equal(result.data, null);
    assert.deepEqual(state.writes, [], 'sin escrituras sobre la organización B');
    assert.deepEqual(state.stock, []);
    for (const call of state.calls.filter((c) => scopedModels.has(c.model))) {
      assert.equal(scopedOrg(call.where), 'org-a', `${call.model}.${call.method} filtra por la organización del actor`);
    }
  });
}

test('control positivo: el admin de B sí lee su venta (el doble de BD no es trivial)', async () => {
  reset(OWNER_B);
  const result = await sale.getSaleById(ID.saleB);
  assert.equal(result.status, 200);
  assert.equal(result.data.id, ID.saleB);
});

test('createSale: sin sesión 401 y sin escrituras', async () => {
  reset(null);
  const result = await sale.createSale({ saleData: { storeId: ID.storeA, sellerId: ID.sellerA }, saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }] });
  assert.equal(result.status, 401);
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.writes, []);
});

test('createSale: ignora organizationId/userId/totales y el vendedor enviados por el cliente', async () => {
  reset(ADMIN_A);
  const result = await sale.createSale({
    ...foreign,
    saleData: { storeId: ID.storeA, sellerId: ID.sellerA, status: 'PAID', ...foreign, subtotal: 1, total: 1, saleNumber: 'X' },
    saleItems: [{ productId: ID.productA, quantity: 2, unitPrice: 5, subtotal: 1, saleId: 'other', ...foreign }],
    salePayments: [{ paymentMethodId: ID.methodA, amount: 10, saleId: 'other', ...foreign }],
  });
  assert.equal(result.status, 201, result.message);
  const created = state.writes.find((w) => w.model === 'sale' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-a');
  assert.equal(created.userId, 'seller-a');
  assert.equal(created.sellerId, ID.sellerA);
  assert.equal(created.shiftId, ID.shiftA);
  assert.equal(String(created.total), '10');
  assert.equal(String(created.subtotal), '10');
  assert.equal(created.saleNumber, 'A-000001', 'consecutivo del contador de la tienda, no del cliente');
  // #28: lines and payments are inserted in one query each
  const [item] = state.writes.find((w) => w.model === 'saleItem' && w.method === 'createMany').data;
  assert.equal(item.saleId, 'new-sale');
  assert.equal(String(item.subtotal), '10');
  assert.equal(item.organizationId, undefined);
  const [payment] = state.writes.find((w) => w.model === 'salePayment' && w.method === 'createMany').data;
  assert.equal(payment.saleId, 'new-sale');
  assert.equal(payment.userId, undefined);
  assert.deepEqual(state.stock.map((s) => [s.orgId, s.userId]), [['org-a', 'seller-a']]);
  for (const call of state.calls.filter((c) => ['store', 'product', 'paymentMethod'].includes(c.model) && c.method !== 'findUnique')) {
    assert.equal(call.where.organizationId, 'org-a');
  }
  const sellerCall = state.calls.find((c) => c.model === 'seller');
  assert.equal(sellerCall.where.id, ID.sellerA);
  assert.equal(sellerCall.where.organizationId, 'org-a');
  assert.equal(sellerCall.where.isActive, true);
});

test('createSale: sin vendedor, con uno inactivo o de otra organización falla sin escrituras', async () => {
  for (const sellerId of [undefined, ID.sellerInactive, ID.sellerB]) {
    reset(ADMIN_A);
    const result = await sale.createSale({
      saleData: { storeId: ID.storeA, sellerId },
      saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }],
    });
    assert.equal(result.status, 400, `vendedor ${sellerId ?? 'ausente'}: ${result.message}`);
    assert.deepEqual(state.writes, [], `sin venta ni ítems con el vendedor ${sellerId ?? 'ausente'}`);
    assert.deepEqual(state.stock, []);
  }
});

test('createSale: el administrador no vende en otra tienda de su organización', async () => {
  reset(ADMIN_A);
  const otherStoreA = '00000000-0000-4000-8000-0000000000a9';
  const result = await sale.createSale({
    saleData: { storeId: otherStoreA, sellerId: ID.sellerA },
    saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }],
  });
  assert.equal(result.status, 403);
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.stock, []);
});

test('createSale: el administrador sin tienda asignada no puede vender (403, sin escrituras)', async () => {
  reset({ ...ADMIN_A, storeId: null });
  const result = await sale.createSale({
    saleData: { storeId: ID.storeA, sellerId: ID.sellerA },
    saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }],
  });
  assert.equal(result.status, 403);
  assert.match(result.message, /tienda asignada/);
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.stock, []);
});

test('getSales: el administrador sin tienda asignada recibe 403 y no lee ventas', async () => {
  reset({ ...ADMIN_A, storeId: null });
  const result = await sale.getSales({ storeId: ID.storeA });
  assert.equal(result.status, 403);
  assert.equal(state.calls.filter((c) => c.model === 'sale').length, 0);
});

test('respuestas de ventas: incluyen el vendedor atribuido y solo datos públicos del usuario que registró', async () => {
  reset(OWNER_B);
  await sale.getSaleById(ID.saleB);
  await sale.getSales();
  await sale.getPendingSales();
  const includes = state.calls.filter((c) => c.model === 'sale' && c.include).map((c) => c.include);
  assert.ok(includes.length >= 3);
  for (const include of includes) {
    assert.deepEqual(include.user, { select: { id: true, name: true, email: true } });
    assert.deepEqual(include.seller, { select: { id: true, name: true } });
  }
});

test('createSale: tienda de otra organización se rechaza sin escrituras', async () => {
  reset(OWNER_A);
  const result = await sale.createSale({
    saleData: { storeId: ID.storeB, sellerId: ID.sellerA },
    saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }],
  });
  assert.equal(result.status, 400);
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.stock, []);
});

test('createSale: entrada inválida (cantidad, monto negativo) es 400 sin escrituras', async () => {
  reset(OWNER_A);
  for (const input of [
    { saleData: { storeId: ID.storeA, sellerId: ID.sellerA }, saleItems: [] },
    { saleData: { storeId: ID.storeA, sellerId: ID.sellerA }, saleItems: [{ productId: ID.productA, quantity: 0, unitPrice: 5 }] },
    { saleData: { storeId: ID.storeA, sellerId: ID.sellerA }, saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: -1 }] },
    { saleData: { storeId: ID.storeA, sellerId: ID.sellerA }, saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }], salePayments: [{ paymentMethodId: ID.methodA, amount: -5 }] },
    { saleData: { storeId: 'not-an-id', sellerId: ID.sellerA }, saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }] },
    { saleData: { storeId: ID.storeA, sellerId: 'no-es-un-id' }, saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }] },
  ]) {
    const result = await sale.createSale(input);
    assert.equal(result.status, 400);
  }
  assert.deepEqual(state.writes, []);
});

test('getSales: organización del actor aunque el cliente mande otra; administrador limitado a su tienda', async () => {
  reset(ADMIN_A);
  const result = await sale.getSales({ storeId: ID.storeB, organizationId: 'org-b', orgId: 'org-b' }, true);
  assert.equal(result.status, 200);
  const where = state.calls.find((c) => c.model === 'sale' && c.method === 'findMany').where;
  assert.equal(where.organizationId, 'org-a');
  assert.equal(where.storeId, ID.storeA);
  assert.equal(where.isDeleted, false, 'el administrador no ve ventas eliminadas');

  reset(null);
  assert.equal((await sale.getSales()).status, 401);
});

test('analíticas, pendientes y vencidas: solo la organización del actor', async () => {
  for (const run of [() => sale.getSalesAnalytics(), () => sale.getPendingSales(), () => sale.getOverdueSales()]) {
    reset(null);
    assert.equal((await run()).status, 401);
    reset(OWNER_A);
    assert.equal((await run()).status, 200);
    for (const call of state.calls.filter((c) => c.model === 'sale')) {
      assert.equal(call.where.organizationId, 'org-a');
    }
  }
});

// #37: el administrador solo lee las ventas de su tienda asignada.
test('lecturas por id: el administrador no obtiene la venta de otra tienda de su organización (404)', async () => {
  reset(ADMIN_A);
  assert.equal((await sale.getSaleById(ID.saleA2)).status, 404);
  assert.equal((await sale.getSaleBySaleNumber(ID.storeA2, 'A2-000001')).status, 404);
  reset(OWNER_A);
  assert.equal((await sale.getSaleById(ID.saleA2)).status, 200, 'el propietario sí la ve');
  assert.equal((await sale.getSaleBySaleNumber(ID.storeA2, 'A2-000001')).status, 200);
});

test('getSaleBySaleNumber: mismo número en dos tiendas, el administrador pidiendo la otra recibe 404 sin consultar', async () => {
  reset(ADMIN_A);
  // 'A-000001' existe en la tienda A del administrador; pide la tienda A2.
  const result = await sale.getSaleBySaleNumber(ID.storeA2, 'A-000001');
  assert.equal(result.status, 404);
  assert.equal(state.calls.filter((c) => c.model === 'sale').length, 0);
});

test('lecturas de ventas: el administrador sin tienda asignada recibe 403 sin consultar ventas', async () => {
  const noStore = { ...ADMIN_A, storeId: null };
  for (const run of [
    () => sale.getSaleById(ID.saleA2),
    () => sale.getSaleBySaleNumber(ID.storeA2, 'A2-000001'),
    () => sale.getSalesAnalytics(),
    () => sale.getPendingSales(),
    () => sale.getOverdueSales(),
    () => saleItem.getSaleItemsBySaleId(ID.saleA2),
  ]) {
    reset(noStore);
    assert.equal((await run()).status, 403);
    assert.equal(state.calls.length, 0);
  }
});

test('pendientes, vencidas y analíticas: el administrador queda en su tienda aunque pida otra', async () => {
  for (const run of [
    () => sale.getPendingSales(ID.storeA2),
    () => sale.getOverdueSales(ID.storeA2),
    () => sale.getSalesAnalytics(undefined, undefined, ID.storeA2),
  ]) {
    reset(ADMIN_A);
    assert.equal((await run()).status, 200);
    const calls = state.calls.filter((c) => c.model === 'sale');
    assert.ok(calls.length > 0);
    for (const call of calls) assert.equal(call.where.storeId, ID.storeA);
  }
});

test('getSaleItemsBySaleId: el administrador no lee ítems de la venta de otra tienda', async () => {
  reset(ADMIN_A);
  const result = await saleItem.getSaleItemsBySaleId(ID.saleA2);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, []);
  reset(OWNER_A);
  assert.equal((await saleItem.getSaleItemsBySaleId(ID.saleA2)).data.length, 1);
});

test('getSalePaymentsBySaleId: el administrador recibe 403 con una venta de otra tienda', async () => {
  reset(ADMIN_A);
  const result = await salePayment.getSalePaymentsBySaleId(ID.saleA2);
  assert.equal(result.status, 403);
});

test('updateSaleItem: el propietario cambia el precio y el subtotal y el total se guardan con 2 decimales', async () => {
  reset(OWNER_B);
  const result = await saleItem.updateSaleItem(ID.itemB, { unitPrice: 33.333 });
  assert.equal(result.status, 200, result.message);
  const item = state.writes.find((w) => w.model === 'saleItem' && w.method === 'update').data;
  assert.equal(String(item.unitPrice), '33.33');
  assert.equal(String(item.subtotal), '33.33');
  const totals = state.writes.find((w) => w.model === 'sale' && w.method === 'update').data;
  assert.equal(String(totals.total), '10', 'el total sale de los ítems guardados');
});

// #113: el producto dentro de una venta o un ítem nunca trae el costo.
const SALE_PRODUCT_HIDDEN = ['costPrice', 'purchaseItems', 'stockMovements', 'organization', 'saleItems', '_count'];
const assertProductWithoutCost = (product, label) => {
  assert.ok(product, `${label}: incluye el producto`);
  assert.equal(product.include, undefined, `${label}: select explícito, no include`);
  assert.ok(product.select, `${label}: select explícito`);
  for (const key of SALE_PRODUCT_HIDDEN) assert.ok(!(key in product.select), `${label}: ${key} fuera del select`);
  for (const key of ['name', 'salePrice', 'brand', 'category', 'unitMeasure']) assert.ok(product.select[key], `${label}: ${key} en el select`);
};

test('lecturas de ventas: el producto de los ítems sale sin costo para el administrador', async () => {
  for (const [label, run] of [
    ['getSales', () => sale.getSales()],
    ['getSaleById', () => sale.getSaleById(ID.saleA2)],
    ['getSaleBySaleNumber', () => sale.getSaleBySaleNumber(ID.storeA, 'A-000001')],
    ['getPendingSales', () => sale.getPendingSales()],
    ['getOverdueSales', () => sale.getOverdueSales()],
  ]) {
    reset(ADMIN_A);
    assert.equal((await run()).status === 403, false, label);
    const includes = state.calls.filter((c) => c.model === 'sale' && c.include).map((c) => c.include);
    assert.ok(includes.length > 0, `${label}: consulta ventas con relaciones`);
    for (const include of includes) assertProductWithoutCost(include.saleItems.include.product, label);
  }
});

test('createSale: la venta creada devuelve el producto sin costo', async () => {
  reset(ADMIN_A);
  const result = await sale.createSale({
    saleData: { storeId: ID.storeA, sellerId: ID.sellerA },
    saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5 }],
  });
  assert.equal(result.status, 201, result.message);
  const reread = state.calls.find((c) => c.model === 'sale' && c.method === 'findUnique');
  assertProductWithoutCost(reread.include.saleItems.include.product, 'createSale');
});

test('ítems de venta: agregar, editar y listar devuelven el producto sin costo', async () => {
  reset(OWNER_B);
  assert.equal((await saleItem.addSaleItem(ID.saleB, { productId: ID.productA, quantity: 1, unitPrice: 1 })).status === 500, false);
  assert.equal((await saleItem.updateSaleItem(ID.itemB, { quantity: 1 })).status, 200);
  const itemWrites = state.writes.filter((w) => w.model === 'saleItem' && w.include);
  assert.ok(itemWrites.length > 0, 'las escrituras de ítems devuelven relaciones');
  for (const w of itemWrites) assertProductWithoutCost(w.include.product, `saleItem.${w.method}`);

  reset(OWNER_B);
  await saleItem.getSaleItemsBySaleId(ID.saleB);
  const list = state.calls.find((c) => c.model === 'saleItem' && c.method === 'findMany');
  assertProductWithoutCost(list.include.product, 'getSaleItemsBySaleId');
});

test('#38 createSale: unidad de medida de otra organización se rechaza sin escrituras', async () => {
  reset(ADMIN_A);
  const body = (unitMeasureId) => ({
    saleData: { storeId: ID.storeA, sellerId: ID.sellerA, status: 'PAID' },
    saleItems: [{ productId: ID.productA, quantity: 1, unitPrice: 5, unitMeasureId }],
  });
  const res = await sale.createSale(body(ID.unitB));
  assert.equal(res.status, 400);
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.stock, []);
  const ok = await sale.createSale(body(ID.unitA));
  assert.equal(ok.status, 201);
});

test('#38 addSaleItem: unidad de medida de otra organización se rechaza sin escrituras', async () => {
  reset(OWNER_B);
  const res = await saleItem.addSaleItem(ID.saleB, { productId: ID.productA, quantity: 1, unitPrice: 1, unitMeasureId: ID.unitA });
  assert.equal(res.status, 400);
  assert.deepEqual(state.writes, []);
});
