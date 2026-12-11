import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';
import { PRISMA_SQL_MOCK } from './prisma-sql-mock.mjs';

/**
 * Doble de BD y de sesión para las pruebas de contrato de catálogo e
 * inventario (#12), de clientes, proveedores, compras y medios de pago (#13) y
 * de tiendas y configuración (#14) y de dashboard y reportes (#15). La BD solo tiene registros de la organización B: un actor
 * de A que los pida por id debe recibir 404 (o lista vacía) sin escrituras.
 */
export const ID = {
  product: '00000000-0000-4000-8000-0000000000b1',
  category: '00000000-0000-4000-8000-0000000000b2',
  brand: '00000000-0000-4000-8000-0000000000b3',
  unitMeasure: '00000000-0000-4000-8000-0000000000b4',
  stockMovement: '00000000-0000-4000-8000-0000000000b5',
  storeB: '00000000-0000-4000-8000-0000000000b6',
  customer: '00000000-0000-4000-8000-0000000000b7',
  supplier: '00000000-0000-4000-8000-0000000000b8',
  paymentMethod: '00000000-0000-4000-8000-0000000000b9',
  purchase: '00000000-0000-4000-8000-0000000000ba',
  purchaseItem: '00000000-0000-4000-8000-0000000000bb',
  systemConfig: '00000000-0000-4000-8000-0000000000bc',
  seller: '00000000-0000-4000-8000-0000000000bd',
  categoryA: '00000000-0000-4000-8000-0000000000a1',
  storeA: '00000000-0000-4000-8000-0000000000a2',
  cashRegister: '00000000-0000-4000-8000-0000000000be',
};

export const OWNER_A = { userId: 'admin-a', organizationId: 'org-a', role: 'OWNER', storeId: null };
export const ADMIN_A = { userId: 'seller-a', organizationId: 'org-a', role: 'ADMIN', storeId: null };
export const OWNER_B = { userId: 'admin-b', organizationId: 'org-b', role: 'OWNER', storeId: null };

/** Payload hostil: tenancy e identidad ajenas mezcladas en la entrada. */
export const foreign = { organizationId: 'org-b', userId: 'admin-b', orgId: 'org-b', id: 'x', isDeleted: false };

// Como Prisma.Decimal: toNumber() y Number(decimal).
const dec = (n) => ({ toNumber: () => n, valueOf: () => n });

const records = {
  product: () => ({
    id: ID.product, organizationId: 'org-b', name: 'Producto B', image: null, barcode: 'B-1', sku: 'SKU-B',
    categoryId: null, brandId: null, unitMeasureId: null, currentStock: 5, minStock: 1,
    costPrice: dec(1), salePrice: dec(2), isActive: true, isDeleted: false,
  }),
  category: () => ({ id: ID.category, organizationId: 'org-b', name: 'Cat B', isDeleted: false }),
  brand: () => ({ id: ID.brand, organizationId: 'org-b', name: 'Marca B', isDeleted: false }),
  unitMeasure: () => ({ id: ID.unitMeasure, organizationId: 'org-b', name: 'Unidad', abbreviation: 'un', isDeleted: false }),
  stockMovement: () => ({
    id: ID.stockMovement, organizationId: 'org-b', productId: ID.product, type: 'IN', quantity: 1, previousStock: 4, newStock: 5,
  }),
  store: () => ({
    id: ID.storeB, organizationId: 'org-b', name: 'Tienda B', address: 'Calle B', saleNumberPrefix: 'tienda-b',
    lastSaleNumber: 7, isActive: true, isDeleted: false,
  }),
  cashRegister: () => ({
    id: ID.cashRegister, organizationId: 'org-b', storeId: ID.storeB, name: 'Caja principal',
    isActive: true, isDeleted: false,
  }),
  systemConfig: () => ({ id: ID.systemConfig, organizationId: 'org-b', key: 'business_type', value: 'shoe_store', isDeleted: false }),
  customer: () => ({
    id: ID.customer, organizationId: 'org-b', firstName: 'Cliente', lastName: 'B', email: 'b@example.com',
    document: '123', isActive: true, isDeleted: false, _count: { sales: 0 },
  }),
  supplier: () => ({
    id: ID.supplier, organizationId: 'org-b', name: 'Proveedor B', email: 'p@example.com', taxId: '900',
    isActive: true, isDeleted: false, _count: { purchases: 0 },
  }),
  paymentMethod: () => ({ id: ID.paymentMethod, organizationId: 'org-b', name: 'Efectivo', type: 'CASH', isActive: true, isDeleted: false }),
  seller: () => ({ id: ID.seller, organizationId: 'org-b', userId: null, name: 'Vendedor B', isActive: true, isDeleted: false }),
  purchase: () => ({
    id: ID.purchase, organizationId: 'org-b', supplierId: ID.supplier, purchaseNumber: 'COMP-20261118-0001',
    status: 'PENDING', notes: null, total: dec(8), isDeleted: false,
    purchaseItems: [{ id: ID.purchaseItem, productId: ID.product, quantity: 2 }],
  }),
  // Sin organizationId propio: pertenece a la organización de su compra.
  purchaseItem: () => ({
    id: ID.purchaseItem, purchaseId: ID.purchase, productId: ID.product, quantity: 2,
    unitPrice: dec(4), subtotal: dec(8), isDeleted: false, purchase: { status: 'PENDING' },
  }),
  sale: () => ({
    id: 'sale-b', organizationId: 'org-b', customerId: ID.customer, total: dec(10), saleDate: new Date('2026-11-10T15:00:00Z'),
    userId: 'seller-b', user: { id: 'seller-b', name: 'Registró B', email: 'registro@b.example' },
    sellerId: ID.seller, seller: { id: ID.seller, name: 'Vendedor B' },
    saleItems: [], salePayments: [],
  }),
  // Sin organizationId propio: pertenecen a la organización de su venta.
  saleItem: () => ({ id: 'sale-item-b', saleId: 'sale-b', productId: ID.product, quantity: 1, subtotal: dec(10), isDeleted: false }),
  salePayment: () => ({ id: 'sale-payment-b', saleId: 'sale-b', paymentMethodId: ID.paymentMethod, amount: dec(10), isDeleted: false }),
};

/** Modelos sin organizationId propio → relación que lleva la organización. */
const PARENT = { purchaseItem: 'purchase', saleItem: 'sale', salePayment: 'sale' };

/** Organización por la que filtra una consulta: la propia o, para los ítems, la de su compra. */
const scopeOf = (model, where = {}) => (PARENT[model] ? where[PARENT[model]]?.organizationId : where.organizationId);

/** Modelos de una organización: toda consulta sobre ellos debe filtrar por la organización del actor. */
export const SCOPED_MODELS = new Set(Object.keys(records));

/** `state.overrides.<model>` changes the record a fake returns (per test). */
export const state = { actor: null, calls: [], writes: [], overrides: {} };
globalThis.__catalogTest = state;

const visibleToB = (model, where = {}) => {
  const org = scopeOf(model, where);
  return org === undefined || org === 'org-b';
};
const matches = (model, rec, where = {}) => {
  // Scalar filters the fake knows how to compare: id and, when the record has
  // them, name/storeId/userId/isDeleted. Records without the field keep the old
  // permissive match.
  const scalar = (key) =>
    where[key] === undefined || typeof where[key] === 'object' || rec[key] === undefined || where[key] === rec[key];
  return visibleToB(model, where) && ['id', 'name', 'storeId', 'userId', 'isDeleted'].every(scalar);
};

// Como Prisma con `select`: el resultado solo trae las claves pedidas.
const pick = (rec, select) =>
  rec && typeof rec === 'object' ? Object.fromEntries(Object.entries(select).filter(([k, on]) => on && k in rec).map(([k]) => [k, rec[k]])) : rec;
const project = (result, select) => (!select ? result : Array.isArray(result) ? result.map((r) => pick(r, select)) : pick(result, select));

const read = (model, method, handler) => async (args = {}) => {
  state.calls.push({ model, method, where: args.where, include: args.include, select: args.select });
  return project(handler(args), args.select);
};
const write = (model, method) => async (args = {}) => {
  state.writes.push({ model, method, data: args.data, where: args.where });
  if (method === 'createMany') return { count: args.data.length };
  return { id: `new-${model}`, ...(args.data ?? {}) };
};

function modelFake(model) {
  const rec = () => ({ ...records[model](), ...(state.overrides?.[model] ?? {}) });
  return {
    findFirst: read(model, 'findFirst', ({ where }) => (matches(model, rec(), where) ? rec() : null)),
    findUnique: read(model, 'findUnique', ({ where }) => (matches(model, rec(), where) ? rec() : null)),
    findMany: read(model, 'findMany', ({ where }) => (matches(model, rec(), where) ? [rec()] : [])),
    count: read(model, 'count', ({ where }) => (matches(model, rec(), where) ? 1 : 0)),
    aggregate: read(model, 'aggregate', () => ({ _count: { id: 0 }, _sum: { quantity: null, total: null }, _avg: { total: null } })),
    groupBy: read(model, 'groupBy', () => []),
    create: write(model, 'create'),
    createMany: write(model, 'createMany'),
    createManyAndReturn: async (args = {}) => {
      state.writes.push({ model, method: 'createManyAndReturn', data: args.data, where: args.where });
      return args.data.map((row, index) => ({ id: `new-${model}-${index}`, ...row }));
    },
    update: write(model, 'update'),
    // Escritura condicional (p. ej. stock relativo): solo escribe si el registro cumple el
    // filtro; si no, es una consulta sin filas afectadas (y su filtro de organización se audita).
    updateMany: async (args = {}) => {
      state.calls.push({ model, method: 'updateMany', where: args.where });
      const { currentStock, ...where } = args.where ?? {};
      const fits = matches(model, rec(), where) && (currentStock?.gte === undefined || rec().currentStock >= currentStock.gte);
      if (fits) state.writes.push({ model, method: 'updateMany', data: args.data, where: args.where });
      return { count: fits ? 1 : 0 };
    },
    findFirstOrThrow: read(model, 'findFirstOrThrow', ({ where }) => {
      if (!matches(model, rec(), where)) throw new Error(`${model} not found`);
      return rec();
    }),
    delete: write(model, 'delete'),
  };
}

export const prisma = {
  ...Object.fromEntries(Object.keys(records).map((m) => [m, modelFake(m)])),
  $transaction: async (fn) => fn(prisma),
  // Audit trail of sensitive events (#27).
  auditLog: { create: write('auditLog', 'create') },
  // Aggregations in SQL (#28): the call keeps the text and bound values so the
  // tests can check the organization and store it is filtered by. No rows
  // unless a test sets `state.overrides.$queryRaw(query)`.
  // Also as a tagged template ($queryRaw`...`), as the core calls it.
  $queryRaw: async (query, ...values) => {
    const sql = Array.isArray(query) ? { text: query.join('?'), values } : query;
    state.calls.push({ model: RAW, method: 'queryRaw', sql: sql.text, values: sql.values, where: {} });
    return state.overrides?.$queryRaw?.(sql) ?? [];
  },
  // Raw writes (the stock batch of the core): recorded, with the organization they are bound to.
  $executeRaw: async (query, ...values) => {
    const sql = Array.isArray(query) ? { text: query.join('?'), values } : query;
    state.calls.push({ model: RAW, method: 'executeRaw', sql: sql.text, values: sql.values, where: {} });
    state.writes.push({ model: RAW, method: 'executeRaw', sql: sql.text, values: sql.values });
    return 1;
  },
};
prisma.product.fields = { minStock: 'minStock' };
// Uso de un producto en compras (catálogo): sin ítems. Los conteos de una compra sí ven el ítem de B.
const purchaseItemCount = prisma.purchaseItem.count;
prisma.purchaseItem.count = (args = {}) => (args.where?.productId ? read('purchaseItem', 'count', () => 0)(args) : purchaseItemCount(args));
// Uso de un producto en ventas (catálogo, el producto ya se validó en la organización): sin ítems.
prisma.saleItem.count = read('saleItemUsage', 'count', () => 0);
globalThis.__catalogPrisma = prisma;

export const mocks = {
  '@pos/core/prisma/client': `${PRISMA_SQL_MOCK}
    export const Prisma = { PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {}, Decimal: class Decimal {}, sql, raw, empty, join };
    export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };
    export const StockMovementType = { IN: 'IN', OUT: 'OUT', ADJUSTMENT: 'ADJUSTMENT' };`,
  '@/lib/auth/actor': `
    export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
    export const getActor = async () => {
      const actor = globalThis.__catalogTest.actor;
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
  '../utils': 'export const prisma = globalThis.__catalogPrisma; export const serializeDecimals = (value) => value;',
  '@/lib/images/product-image-refs': 'export const webProductImages = { delete: async () => {} };',
};

export const load = (entry) => loadWithMocks(entry, mocks);

export function reset(actor) {
  state.actor = actor;
  state.calls = [];
  state.writes = [];
  state.overrides = {};
}

/**
 * Contrato común por action:
 * - sin sesión → 401 sin tocar la BD; sin membresía → 403;
 * - ADMIN → 403 sin tocar la BD si es de administración (`adminOnly`);
 * - actor de A sobre datos de B → `expectA` (404, o 200 con lista vacía), sin
 *   escrituras y con todas las consultas filtradas por org-a.
 */
export function assertContract(test, name, { run, expectA, adminOnly = false, empty }) {
  const label = `otra organización ${expectA}`;
  test(`${name}: sin sesión 401, sin membresía 403${adminOnly ? ', ADMIN 403' : ''}, ${label}, sin escrituras`, async () => {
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
      assert.equal(result.status, 403, 'ADMIN rechazado en administración');
      assert.equal(state.calls.length, 0);
      assert.deepEqual(state.writes, []);
    }

    reset(OWNER_A);
    result = await run();
    assert.equal(result.status, expectA);
    if (expectA === 404) assert.equal(result.data, null);
    if (empty) empty(result.data);
    assert.deepEqual(state.writes, [], 'sin escrituras sobre la organización B');
    assertScopedTo('org-a');
  });
}

/** Model name of the recorded `$queryRaw` calls. */
export const RAW = '$queryRaw';

/** Organizations a SQL query is bound to (the fakes use `org-*` ids). */
export const rawOrganizations = (call) => [...new Set(call.values.filter((v) => typeof v === 'string' && v.startsWith('org-')))];

/** Toda consulta sobre un modelo con organizationId filtra por `org`; el SQL crudo también. */
export function assertScopedTo(org) {
  for (const call of state.calls.filter((c) => SCOPED_MODELS.has(c.model))) {
    assert.equal(scopeOf(call.model, call.where), org, `${call.model}.${call.method} filtra por la organización del actor`);
  }
  for (const call of state.calls.filter((c) => c.model === RAW)) {
    assert.match(call.sql, /organization_id = \?::uuid/, 'el SQL filtra por organización');
    assert.deepEqual(rawOrganizations(call), [org], 'el SQL va atado a la organización del actor');
  }
}
