import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, ADMIN_A, assertContract, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

const purchase = await load('src/actions/purchase/purchase.actions.ts');
const item = () => ({ productId: ID.product, quantity: 2, unitPrice: 4 });

const actions = {
  createPurchase: {
    run: () => purchase.createPurchase({ supplierId: ID.supplier, ...foreign }, [item()]),
    expectA: 400,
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
  state.overrides.purchase = { id: 'new-purchase' };
  state.overrides.$queryRaw = (query) => (query.text.includes('MAX(') ? [{ ordinal: { toString: () => '0' } }] : []);
  const result = await purchase.createPurchase(
    { supplierId: ID.supplier, status: 'RECEIVED', total: 1, purchaseNumber: 'X', ...foreign, organizationId: 'org-a' },
    [{ ...item(), subtotal: 1, purchaseId: 'otra' }],
  );
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'purchase' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-b');
  assert.equal(created.status, 'PENDING');
  assert.equal(created.total, 8);
  assert.match(created.purchaseNumber, /^COMP-\d{8}-0001$/);
  for (const key of ['userId', 'orgId', 'id', 'isDeleted']) assert.ok(!(key in created), `${key} no llega a Prisma`);
  const [line] = state.writes.find((w) => w.model === 'purchaseItem' && w.method === 'createMany').data;
  assert.deepEqual(
    { ...line, createdAt: undefined },
    { productId: ID.product, quantity: 2, unitPrice: 4, subtotal: 8, purchaseId: 'new-purchase', createdAt: undefined },
  );
});

test('purchase.createPurchase: sin ítems o con cantidad inválida 400 sin consultar', async () => {
  for (const items of [[], [{ ...item(), quantity: 0 }], [{ ...item(), unitPrice: -1 }]]) {
    reset(OWNER_B);
    const result = await purchase.createPurchase({ supplierId: ID.supplier }, items);
    assert.equal(result.status, 400);
    assert.equal(state.calls.length, 0);
  }
});

test('purchase.receivePurchase: el propietario de B recibe con su identidad y su organización', async () => {
  reset(OWNER_B);
  state.overrides.$queryRaw = (query) => {
    if (query.text.includes('FROM purchases')) {
      return [{ id: ID.purchase, status: 'PENDING', purchase_number: 'COMP-20261118-0001', notes: null, total: 8 }];
    }
    if (query.text.includes('FROM products')) return [{ id: ID.product, name: 'Producto B', current_stock: 5, cost: '3.00' }];
    return [];
  };
  const result = await purchase.receivePurchase(ID.purchase);
  assert.equal(result.status, 200);
  const [movement] = state.writes.find((w) => w.model === 'stockMovement' && w.method === 'createManyAndReturn').data;
  assert.equal(movement.userId, 'admin-b');
  assert.equal(movement.organizationId, 'org-b');
  assert.deepEqual([movement.type, movement.quantity, movement.previousStock, movement.newStock], ['IN', 2, 5, 7]);
  const [stock, cost] = state.writes.filter((w) => w.method === 'executeRaw');
  assert.ok(stock.values.includes('org-b'));
  assert.match(cost.sql, /SET cost_price/);
  assert.ok(cost.values.includes('org-b'));
  assert.deepEqual(cost.values.slice(0, 2), [[ID.product], ['3.29']]);
  const received = state.writes.find((w) => w.model === 'purchase' && w.method === 'update');
  assert.equal(received.data.status, 'RECEIVED');
  const { data: audited } = state.writes.find((w) => w.model === 'auditLog');
  assert.deepEqual([audited.organizationId, audited.actorUserId], ['org-b', 'admin-b']);
  assert.equal(audited.newValues.purchaseNumber, 'COMP-20261118-0001');
});

test('purchase.cancelPurchase: una compra recibida no se cancela', async () => {
  reset(OWNER_B);
  state.overrides.$queryRaw = () => [{ id: ID.purchase, status: 'RECEIVED', purchase_number: 'COMP-20261118-0001', notes: null }];
  const result = await purchase.cancelPurchase(ID.purchase, 'Ya no');
  assert.equal(result.status, 409);
  assert.match(result.message, /registra una Salida o un Ajuste/);
  assert.deepEqual(state.writes, []);
});

test('purchase.getPurchases: el administrador no lista compras', async () => {
  reset(ADMIN_A);
  const result = await purchase.getPurchases();
  assert.equal(result.status, 403);
  assert.equal(state.calls.length, 0);
});
