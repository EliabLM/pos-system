import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, ADMIN_A, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

const store = await load('src/actions/store/store.actions.ts');

const actions = {
  getStores: { run: () => store.getStores(), expectA: 200, empty: (data) => assert.deepEqual(data, []) },
  getStoreById: { run: () => store.getStoreById(ID.storeB), expectA: 404 },
  updateStore: { run: () => store.updateStore(ID.storeB, { name: 'x', ...foreign }), expectA: 404, adminOnly: true },
  softDeleteStore: { run: () => store.softDeleteStore(ID.storeB), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `store.${name}`, spec);

const adminOfB = (storeId) => ({ userId: 'seller-b', organizationId: 'org-b', role: 'ADMIN', storeId });
const ids = (rows) => rows.map((row) => row.id);

test('store.getStores: el administrador solo recibe su tienda activa, aunque pida las borradas', async () => {
  reset({ ...ADMIN_A, storeId: ID.storeA });
  const result = await store.getStores(false, true);
  assert.equal(result.status, 200);
  const call = state.calls.find((c) => c.model === 'store' && c.method === 'findMany');
  assert.deepEqual(call.where, { id: ID.storeA, organizationId: 'org-a', isDeleted: false, isActive: true });

  reset(adminOfB(ID.storeB));
  assert.deepEqual(ids((await store.getStores()).data), [ID.storeB]);
});

test('store: al administrador una tienda que no es la suya no le existe', async () => {
  for (const storeId of [ID.storeA, null]) {
    reset(adminOfB(storeId));
    const list = await store.getStores();
    assert.equal(list.status, 200);
    assert.deepEqual(list.data, []);

    const one = await store.getStoreById(ID.storeB);
    assert.equal(one.status, 404);
    assert.equal(one.message, 'Tienda no encontrada');
    assert.equal(one.data, null);
  }
});

test('store.getStoreById: el administrador solo ve su tienda si está activa', async () => {
  reset(adminOfB(ID.storeB));
  const result = await store.getStoreById(ID.storeB);
  assert.equal(result.status, 200);
  assert.equal(result.data.id, ID.storeB);
  const call = state.calls.find((c) => c.model === 'store' && c.method === 'findFirst');
  assert.deepEqual(call.where, { id: ID.storeB, organizationId: 'org-b', isDeleted: false, isActive: true });
});

test('store: el propietario ve las tiendas que no son la suya', async () => {
  reset({ ...OWNER_B, storeId: ID.storeA });
  assert.deepEqual(ids((await store.getStores()).data), [ID.storeB]);
  assert.equal((await store.getStoreById(ID.storeB)).status, 200);
});

test('store: un ID mal formado responde 400 sin tocar la BD', async () => {
  reset(OWNER_B);
  const result = await store.getStoreById('no-es-un-id');
  assert.equal(result.status, 400);
  assert.equal(state.calls.length, 0);
});

test('store.createStore: sin sesión 401, sin membresía 403, ADMIN 403, sin tocar la BD', async () => {
  for (const [actor, status] of [[null, 401], ['NO_MEMBERSHIP', 403], [ADMIN_A, 403]]) {
    reset(actor);
    const result = await store.createStore({ name: 'Centro', address: 'Calle 1' });
    assert.equal(result.status, status);
    assert.equal(state.calls.length, 0);
    assert.deepEqual(state.writes, []);
  }
});

test('store.createStore: crea en la organización del actor e ignora tenancy, consecutivo y campos no permitidos', async () => {
  reset(OWNER_A);
  const result = await store.createStore({
    name: 'Centro', address: 'Calle 1', description: '', phone: null, saleNumberPrefix: 'centro',
    city: 'Cartagena', department: 'Bolívar', isActive: true, ...foreign, lastSaleNumber: 999, deletedAt: new Date(),
  });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'store' && w.method === 'create').data;
  assert.deepEqual(created, {
    name: 'Centro', address: 'Calle 1', description: null, phone: null, saleNumberPrefix: 'centro',
    city: 'Cartagena', department: 'Bolívar', isActive: true, organizationId: 'org-a', lastSaleNumber: 0,
  });
  const register = state.writes.find((w) => w.model === 'cashRegister' && w.method === 'create');
  assert.deepEqual(register.data, { organizationId: 'org-a', storeId: 'new-store', name: 'Caja principal' },
    'la tienda nueva nace con su Caja principal en la misma transacción');
  assertScopedTo('org-a');

  reset(OWNER_A);
  const invalid = await store.createStore({ name: 'Sin dirección', address: '' });
  assert.equal(invalid.status, 400);
  assert.deepEqual(state.writes, []);
});

test('store: control positivo, el admin de B edita su tienda con filtro de organización y sin tocar el prefijo', async () => {
  reset(OWNER_B);
  const result = await store.updateStore(ID.storeB, { description: 'Sede norte', saleNumberPrefix: 'otro', lastSaleNumber: 0, ...foreign });
  assert.equal(result.status, 200);
  const update = state.writes.find((w) => w.model === 'store' && w.method === 'update');
  assert.deepEqual(update.where, { id: ID.storeB, organizationId: 'org-b', isDeleted: false });
  assert.equal(update.data.description, 'Sede norte');
  for (const key of ['saleNumberPrefix', 'lastSaleNumber', 'organizationId', 'isDeleted']) assert.equal(update.data[key], undefined, key);
});

test('store: no expone acciones para mover el consecutivo ni para leer tiendas de otro usuario', () => {
  assert.equal(store.incrementSaleNumber, undefined);
  assert.equal(store.getStoresByUserId, undefined);
});
