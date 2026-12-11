import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, ADMIN_A, assertContract, foreign, mocks, prisma, reset, state } from '../../../test/catalog-harness.mjs';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Contrato de compras (#13): solo administración; tenant e identidad salen del actor.
// The Entradas of a recepción are the core's (`recordStockEntries`, #352): its
// rules run against PostgreSQL in the db tests; here a double records the call.
const purchase = await loadWithMocks('src/actions/purchase/purchase.actions.ts', {
  ...mocks,
  '@pos/core/stock-movements': `
    export const recordStockEntries = async (tx, writer, entries) => {
      globalThis.__catalogTest.writes.push({ model: 'stockEntries', method: 'recordStockEntries', writer, entries });
      return [];
    };`,
});
const item = () => ({ productId: ID.product, quantity: 2, unitPrice: 4 });

const actions = {
  createPurchase: {
    run: () => purchase.createPurchase({ supplierId: ID.supplier, ...foreign }, [item()]),
    expectA: 400, // el proveedor de B no existe para A
    adminOnly: true,
  },
  getPurchases: { run: () => purchase.getPurchases(), expectA: 200, adminOnly: true, empty: (data) => assert.deepEqual(data.purchases, []) },
  getPurchaseById: { run: () => purchase.getPurchaseById(ID.purchase), expectA: 404, adminOnly: true },
  receivePurchase: { run: () => purchase.receivePurchase(ID.purchase), expectA: 404, adminOnly: true },
  cancelPurchase: { run: () => purchase.cancelPurchase(ID.purchase, 'x'), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `purchase.${name}`, spec);

test('purchase.createPurchase: el proveedor de otra organización se rechaza con su mensaje', async () => {
  reset(OWNER_A);
  const result = await purchase.createPurchase({ supplierId: ID.supplier }, [item()]);
  assert.equal(result.message, 'El proveedor especificado no existe');
});

test('purchase.createPurchase: estado, total, número y organización salen del servidor', async () => {
  reset(OWNER_B);
  prisma.$queryRaw = async () => [{ ordinal: { toString: () => '0' } }];
  try {
    const result = await purchase.createPurchase(
      { supplierId: ID.supplier, status: 'RECEIVED', total: 1, purchaseNumber: 'X', ...foreign, organizationId: 'org-a' },
      [{ ...item(), subtotal: 1, purchaseId: 'otra' }],
    );
    assert.equal(result.status, 201);
  } finally {
    delete prisma.$queryRaw;
  }
  const created = state.writes.find((w) => w.model === 'purchase' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-b');
  assert.equal(created.status, 'PENDING');
  assert.equal(created.total, 8);
  assert.match(created.purchaseNumber, /^COMP-\d{8}-0001$/);
  for (const key of ['userId', 'orgId', 'id', 'isDeleted']) assert.ok(!(key in created), `${key} no llega a Prisma`);
  const line = state.writes.find((w) => w.model === 'purchaseItem' && w.method === 'create').data;
  assert.deepEqual(line, { productId: ID.product, quantity: 2, unitPrice: 4, subtotal: 8, purchaseId: 'new-purchase' });
});

test('purchase.createPurchase: sin ítems o con cantidad inválida 400 sin consultar', async () => {
  for (const items of [[], [{ ...item(), quantity: 0 }], [{ ...item(), unitPrice: -1 }]]) {
    reset(OWNER_B);
    const result = await purchase.createPurchase({ supplierId: ID.supplier }, items);
    assert.equal(result.status, 400);
    assert.equal(state.calls.length, 0);
  }
});

test('purchase.receivePurchase: el admin de B recibe con su identidad y su organización', async () => {
  reset(OWNER_B);
  const result = await purchase.receivePurchase(ID.purchase);
  assert.equal(result.status, 200);
  // Una Entrada por ítem, con la identidad y la organización del actor.
  const { writer, entries } = state.writes.find((w) => w.model === 'stockEntries');
  assert.equal(writer.userId, 'admin-b');
  assert.equal(writer.organizationId, 'org-b');
  assert.deepEqual(
    entries.map(({ productId, quantity, storeId, reference }) => ({ productId, quantity, storeId, reference })),
    [{ productId: ID.product, quantity: 2, storeId: null, reference: ID.purchase }]
  );
});

test('purchase.getPurchases: el administrador no lista compras', async () => {
  reset(ADMIN_A);
  const result = await purchase.getPurchases();
  assert.equal(result.status, 403);
  assert.equal(state.calls.length, 0);
});
