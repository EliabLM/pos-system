import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, ADMIN_A, RAW, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato del dashboard (#15): todo miembro lo lee, siempre acotado a su organización;
// el administrador con tienda asignada solo ve su tienda.
const dashboard = await load('src/actions/dashboard/index.ts');

const emptyList = (data) => assert.deepEqual(data, []);
const actions = {
  getDashboardKPIs: { run: () => dashboard.getDashboardKPIs(), expectA: 200 },
  getSalesByPeriod: { run: () => dashboard.getSalesByPeriod('week'), expectA: 200 },
  getTopProducts: { run: () => dashboard.getTopProducts('month'), expectA: 200, empty: emptyList },
  getCashStatus: { run: () => dashboard.getCashStatus(), expectA: 200, empty: emptyList },
  getStockAlerts: { run: () => dashboard.getStockAlerts(), expectA: 200, empty: emptyList },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `dashboard.${name}`, spec);

test('dashboard: no acepta el ID de organización del cliente (lo que llegue se ignora)', async () => {
  reset(OWNER_A);
  const result = await dashboard.getDashboardKPIs({ ...foreign });
  assert.equal(result.status, 400, 'una tienda que no es un ID es entrada inválida');
  assert.equal(state.calls.length, 0);

  reset(OWNER_A);
  await dashboard.getStockAlerts(null);
  assertScopedTo('org-a');
});

test('dashboard: el administrador con tienda asignada solo ve su tienda, aunque pida otra', async () => {
  reset({ ...ADMIN_A, storeId: ID.storeA });
  for (const run of [
    () => dashboard.getDashboardKPIs(ID.storeB),
    () => dashboard.getSalesByPeriod('week', ID.storeB),
    () => dashboard.getTopProducts('week', ID.storeB),
    () => dashboard.getCashStatus(ID.storeB),
  ]) {
    state.calls = [];
    const result = await run();
    assert.equal(result.status, 200);
    for (const call of state.calls) {
      if (call.model === RAW) {
        // SQL aggregation (#28): bound to the admin's store, never the one it asked for
        assert.match(call.sql, /s\.store_id = \?::uuid/);
        assert.ok(call.values.includes(ID.storeA) && !call.values.includes(ID.storeB), `${call.sql} filtra por la tienda del administrador`);
        continue;
      }
      const storeId = call.where.storeId ?? call.where.sale?.storeId;
      assert.equal(storeId, ID.storeA, `${call.model}.${call.method} filtra por la tienda del administrador`);
    }
  }
});

test('dashboard: el administrador sin tienda asignada recibe 403 y no lee la BD', async () => {
  for (const run of [
    () => dashboard.getDashboardKPIs(ID.storeA),
    () => dashboard.getSalesByPeriod('week', ID.storeA),
    () => dashboard.getTopProducts('week', ID.storeA),
    () => dashboard.getCashStatus(ID.storeA),
    () => dashboard.getStockAlerts(ID.storeA),
  ]) {
    reset({ ...ADMIN_A, storeId: null });
    const result = await run();
    assert.equal(result.status, 403);
    assert.equal(state.calls.length, 0);
  }
});

test('dashboard: el propietario filtra por la tienda que pide, dentro de su organización', async () => {
  reset(OWNER_A);
  await dashboard.getDashboardKPIs(ID.storeA);
  const call = state.calls.find((c) => c.model === 'sale' && c.method === 'aggregate');
  assert.equal(call.where.storeId, ID.storeA);
  assert.equal(call.where.organizationId, 'org-a');
});

test('dashboard: entradas inválidas responden 400 sin tocar la BD', async () => {
  for (const run of [
    () => dashboard.getSalesByPeriod('decade'),
    () => dashboard.getSalesByPeriod('week', null, 'no-es-fecha'),
    () => dashboard.getTopProducts('week', null, 0),
    () => dashboard.getTopProducts('week', null, 1000),
    () => dashboard.getCashStatus(null, 'no-es-fecha'),
    () => dashboard.getStockAlerts('no-es-un-id'),
  ]) {
    reset(OWNER_A);
    const result = await run();
    assert.equal(result.status, 400);
    assert.equal(state.calls.length, 0);
  }
});

// #126: el tablero no filtra el costo del producto al administrador (se deduciría del
// precio de venta). Ningún rol recibe margen, costo ni utilidad en el top de productos.
for (const [label, actor] of [
  // The fake only serves records of org-b, so the rows need actors of that organization.
  ['administrador', { ...ADMIN_A, organizationId: 'org-b', storeId: ID.storeA }],
  ['propietario', OWNER_B],
]) {
  test(`dashboard.getTopProducts: la respuesta del ${label} no trae margen ni costo`, async () => {
    reset(actor);
    state.overrides.$queryRaw = () => [
      { productId: ID.product, quantity: 3, revenue: 30, sales: 2, totalRevenue: 30 },
    ];
    const result = await dashboard.getTopProducts('month');
    assert.equal(result.status, 200);
    assert.equal(result.data.length, 1, 'la prueba necesita al menos un producto');
    const sensitive = /margin|cost|profit|utilidad|ganancia/i;
    for (const row of result.data) {
      const leaked = Object.keys(row).filter((key) => sensitive.test(key));
      assert.deepEqual(leaked, [], 'sin campos derivados del costo');
    }
    for (const call of state.calls.filter((c) => c.model === 'product')) {
      assert.ok(!sensitive.test(JSON.stringify(call.select ?? {})), 'no lee el costo del producto');
    }
  });
}
