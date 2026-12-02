import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_A, ID, OWNER_A, OWNER_B, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato de vendedores (#75): entidad de la organización que solo el
// propietario gestiona; el administrador solo puede leer los activos para
// elegirlos al vender.
const sellers = await load('src/actions/seller/index.ts');

assertContract(test, 'seller.getSellers', {
  run: () => sellers.getSellers(),
  expectA: 200,
  adminOnly: true,
  empty: (data) => assert.deepEqual(data.sellers, []),
});

assertContract(test, 'seller.updateSeller', {
  run: () => sellers.updateSeller(ID.seller, { name: 'Renombrado' }),
  expectA: 404,
  adminOnly: true,
});

test('createSeller: sin sesión 401 y sin escrituras; el administrador recibe 403', async () => {
  reset(null);
  let result = await sellers.createSeller({ name: 'Vendedor A' });
  assert.equal(result.status, 401);
  assert.equal(state.calls.length, 0);

  reset(ADMIN_A);
  result = await sellers.createSeller({ name: 'Vendedor A' });
  assert.equal(result.status, 403);
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.writes, []);
});

test('createSeller: el propietario crea con su organización, ignorando la que envíe el cliente', async () => {
  reset(OWNER_A);
  const result = await sellers.createSeller({ name: '  Vendedor Nuevo  ', ...foreign });
  assert.equal(result.status, 201, result.message);
  const created = state.writes.find((w) => w.model === 'seller' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-a');
  assert.equal(created.name, 'Vendedor Nuevo');
  assert.equal(created.isDeleted, undefined);
  assertScopedTo('org-a');
});

test('createSeller: un nombre vacío responde 400 sin tocar la BD', async () => {
  reset(OWNER_A);
  const result = await sellers.createSeller({ name: '   ' });
  assert.equal(result.status, 400);
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.writes, []);
});

test('updateSeller: el propietario renombra y desactiva un vendedor de su organización', async () => {
  reset(OWNER_B);
  const result = await sellers.updateSeller(ID.seller, { name: 'Vendedor Renombrado', isActive: false, ...foreign });
  assert.equal(result.status, 200, result.message);
  const write = state.writes.find((w) => w.model === 'seller' && w.method === 'update');
  assert.equal(write.data.name, 'Vendedor Renombrado');
  assert.equal(write.data.isActive, false);
  assert.equal(write.data.organizationId, undefined, 'la organización no la manda el cliente');
  assert.equal(write.where.organizationId ?? state.calls.find((c) => c.model === 'seller' && c.method === 'findFirst').where.organizationId, 'org-b');
});

test('getActiveSellers: el administrador puede leer los activos de su organización para elegirlos al vender', async () => {
  reset(null);
  assert.equal((await sellers.getActiveSellers()).status, 401);

  reset(ADMIN_A);
  const result = await sellers.getActiveSellers();
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, [], 'la BD de prueba solo tiene vendedores de la organización B');
  const call = state.calls.find((c) => c.model === 'seller' && c.method === 'findMany');
  assert.equal(call.where.organizationId, 'org-a');
  assert.equal(call.where.isActive, true);
  assert.equal(call.where.isDeleted, false);

  reset(OWNER_A);
  assert.equal((await sellers.getActiveSellers()).status, 200);
  assertScopedTo('org-a');
});
