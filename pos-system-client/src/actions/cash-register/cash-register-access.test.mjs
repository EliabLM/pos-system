import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_A, OWNER_B, ID, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Cash register contract (CC-POS-38): the owner manages them; an ADMIN only sees the ones of its store.
const cash = await load('src/actions/cash-register/cash-register.actions.ts');

const actions = {
  getCashRegisters: { run: () => cash.getCashRegisters(), expectA: 200, empty: (data) => assert.deepEqual(data, []) },
  getCashRegisterById: { run: () => cash.getCashRegisterById(ID.cashRegister), expectA: 404 },
  createCashRegister: { run: () => cash.createCashRegister({ storeId: ID.storeB, name: 'Caja 2', ...foreign }), expectA: 404, adminOnly: true },
  updateCashRegister: { run: () => cash.updateCashRegister(ID.cashRegister, { name: 'x', ...foreign }), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `cashRegister.${name}`, spec);

test('cashRegister.getCashRegisters: el propietario lee las cajas de una tienda de su organización', async () => {
  reset(OWNER_B);
  const result = await cash.getCashRegisters(ID.storeB);
  assert.equal(result.status, 200);
  const call = state.calls.find((c) => c.model === 'cashRegister' && c.method === 'findMany');
  assert.deepEqual(call.where, {
    organizationId: 'org-b',
    isDeleted: false,
    store: { isDeleted: false },
    storeId: ID.storeB,
  });
  assert.deepEqual(call.include.store.select, { id: true, name: true });
});

test('cashRegister.getCashRegisters: el administrador solo ve las cajas de su tienda asignada aunque pida otra', async () => {
  reset({ ...ADMIN_A, storeId: ID.storeA });
  const result = await cash.getCashRegisters(ID.storeB);
  assert.equal(result.status, 200);
  const call = state.calls.find((c) => c.model === 'cashRegister' && c.method === 'findMany');
  assert.equal(call.where.storeId, ID.storeA);
  assert.equal(call.where.organizationId, 'org-a');
  assert.deepEqual(call.where.store, { isDeleted: false });
});

test('cashRegister.getCashRegisters: el administrador sin tienda asignada recibe 403 sin tocar la BD', async () => {
  reset({ ...ADMIN_A, storeId: null });
  const result = await cash.getCashRegisters();
  assert.equal(result.status, 403);
  assert.equal(state.calls.length, 0);
});

test('cashRegister.createCashRegister: el propietario crea la caja en la tienda e ignora la tenencia ajena', async () => {
  reset(OWNER_B);
  const result = await cash.createCashRegister({
    storeId: ID.storeB, name: 'Caja 2', organizationId: 'org-a', id: 'x', isDeleted: true, ...foreign,
  });
  assert.equal(result.status, 201);
  const write = state.writes.find((w) => w.model === 'cashRegister' && w.method === 'create');
  assert.deepEqual(write.data, { organizationId: 'org-b', storeId: ID.storeB, name: 'Caja 2' });
  assertScopedTo('org-b');
});

test('cashRegister.createCashRegister: no repite el nombre dentro de la misma tienda', async () => {
  reset(OWNER_B);
  const result = await cash.createCashRegister({ storeId: ID.storeB, name: 'Caja principal' });
  assert.equal(result.status, 409);
  assert.deepEqual(state.writes, []);
});

test('cashRegister.updateCashRegister: renombra con filtro de organización y sin campos de tenencia', async () => {
  reset(OWNER_B);
  const result = await cash.updateCashRegister(ID.cashRegister, {
    name: 'Caja mostrador', organizationId: 'org-a', storeId: ID.storeA, isDeleted: true, ...foreign,
  });
  assert.equal(result.status, 200);
  const update = state.writes.find((w) => w.model === 'cashRegister' && w.method === 'update');
  assert.deepEqual(update.where, { id: ID.cashRegister, organizationId: 'org-b', isDeleted: false });
  assert.deepEqual(update.data, { name: 'Caja mostrador' });
  assertScopedTo('org-b');
});

test('cashRegister.updateCashRegister: desactiva la caja sin borrarla', async () => {
  reset(OWNER_B);
  const result = await cash.updateCashRegister(ID.cashRegister, { isActive: false });
  assert.equal(result.status, 200);
  const update = state.writes.find((w) => w.model === 'cashRegister' && w.method === 'update');
  assert.deepEqual(update.data, { isActive: false });
});

test('cashRegister: un ID mal formado responde 400 sin tocar la BD', async () => {
  reset(OWNER_B);
  const byId = await cash.getCashRegisterById('no-es-un-id');
  assert.equal(byId.status, 400);
  const update = await cash.updateCashRegister('no-es-un-id', { name: 'x' });
  assert.equal(update.status, 400);
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.writes, []);
});
