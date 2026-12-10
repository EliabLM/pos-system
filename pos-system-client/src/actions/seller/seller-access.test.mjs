import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_A, ID, OWNER_A, OWNER_B, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Seller contract (#75): organization entity managed only by the owner.
// Account-linked sellers are read-only here; every member can read the active
// sellers and its own seller for the sale forms.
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

test('createSeller: no session 401 without writes; the admin gets 403', async () => {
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

test('createSeller: the owner creates with its organization, ignoring the client one', async () => {
  reset(OWNER_A);
  const result = await sellers.createSeller({ name: '  Vendedor Nuevo  ', ...foreign });
  assert.equal(result.status, 201, result.message);
  const created = state.writes.find((w) => w.model === 'seller' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-a');
  assert.equal(created.name, 'Vendedor Nuevo');
  assert.equal(created.userId, undefined, 'manual sellers have no account');
  assert.equal(created.isDeleted, undefined);
  assertScopedTo('org-a');
});

test('createSeller: a blank name answers 400 without touching the DB', async () => {
  reset(OWNER_A);
  const result = await sellers.createSeller({ name: '   ' });
  assert.equal(result.status, 400);
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.writes, []);
});

test('updateSeller: the owner renames and deactivates a manual seller of its organization', async () => {
  reset(OWNER_B);
  const result = await sellers.updateSeller(ID.seller, { name: 'Vendedor Renombrado', isActive: false, ...foreign });
  assert.equal(result.status, 200, result.message);
  const write = state.writes.find((w) => w.model === 'seller' && w.method === 'update');
  assert.equal(write.data.name, 'Vendedor Renombrado');
  assert.equal(write.data.isActive, false);
  assert.equal(write.data.organizationId, undefined, 'the organization never comes from the client');
  assert.equal(state.calls.find((c) => c.model === 'seller' && c.method === 'findFirst').where.organizationId, 'org-b');
});

test('updateSeller: an account-linked seller is read-only from Sellers', async () => {
  for (const input of [{ name: 'Otro nombre' }, { isActive: false }]) {
    reset(OWNER_B);
    state.overrides.seller = { userId: 'admin-b' };
    const result = await sellers.updateSeller(ID.seller, input);
    assert.equal(result.status, 403, `${JSON.stringify(input)}: ${result.message}`);
    assert.match(result.message, /Usuarios/);
    assert.deepEqual(state.writes, [], 'no rename and no deactivate');
  }
});

test('deleteSeller: no session 401 and the admin 403 before touching the DB', async () => {
  reset(null);
  assert.equal((await sellers.deleteSeller(ID.seller)).status, 401);
  assert.equal(state.calls.length, 0);

  reset(ADMIN_A);
  assert.equal((await sellers.deleteSeller(ID.seller)).status, 403);
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.writes, []);
});

test('deleteSeller: the owner soft-deletes a manual seller of its organization', async () => {
  reset(OWNER_B);
  const result = await sellers.deleteSeller(ID.seller);
  assert.equal(result.status, 200, result.message);
  assert.equal(state.writes.some((w) => w.method === 'delete' || w.method === 'deleteMany'), false, 'rows are never removed');
  const write = state.writes.find((w) => w.model === 'seller' && w.method === 'update');
  assert.equal(write.data.isDeleted, true);
  assert.ok(write.data.deletedAt instanceof Date);
  assert.equal(state.calls.find((c) => c.model === 'seller' && c.method === 'findFirst').where.organizationId, 'org-b');
});

test('deleteSeller: unknown seller 404 and account-linked seller 403, both without writes', async () => {
  reset(OWNER_A);
  assert.equal((await sellers.deleteSeller(ID.seller)).status, 404);
  assert.deepEqual(state.writes, []);

  reset(OWNER_B);
  state.overrides.seller = { userId: 'admin-b' };
  assert.equal((await sellers.deleteSeller(ID.seller)).status, 403);
  assert.deepEqual(state.writes, []);
});

test('getSellers: el vendedor de una cuenta dada de baja no aparece en la lista (#90)', async () => {
  reset(OWNER_B);
  const result = await sellers.getSellers();
  assert.equal(result.status, 200);
  const call = state.calls.find((c) => c.model === 'seller' && c.method === 'findMany');
  assert.deepEqual(
    call.where.OR,
    [{ userId: null }, { user: { isDeleted: false } }],
    'solo se listan vendedores sin cuenta o de cuentas vivas',
  );
});

test('getActiveSellers: the admin can read the active sellers of its organization', async () => {
  reset(null);
  assert.equal((await sellers.getActiveSellers()).status, 401);

  reset(ADMIN_A);
  const result = await sellers.getActiveSellers();
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, [], 'the test DB only has sellers of organization B');
  const call = state.calls.find((c) => c.model === 'seller' && c.method === 'findMany');
  assert.equal(call.where.organizationId, 'org-a');
  assert.equal(call.where.isActive, true);
  assert.equal(call.where.isDeleted, false);
  assert.deepEqual(
    call.where.OR,
    [{ userId: null }, { user: { isDeleted: false } }],
    'the seller of a removed account cannot be picked in a sale (#384)',
  );

  reset(OWNER_A);
  assert.equal((await sellers.getActiveSellers()).status, 200);
  assertScopedTo('org-a');
});

test('getMySeller: returns the seller linked to the actor account, or a clear 404', async () => {
  reset(null);
  assert.equal((await sellers.getMySeller()).status, 401);

  reset(OWNER_B);
  const missing = await sellers.getMySeller();
  assert.equal(missing.status, 404);
  assert.match(missing.message, /vendedor propio/);
  assert.equal(missing.data, null);

  reset(OWNER_B);
  state.overrides.seller = { userId: 'admin-b' };
  const own = await sellers.getMySeller();
  assert.equal(own.status, 200, own.message);
  assert.equal(own.data.id, ID.seller);
  const call = state.calls.find((c) => c.model === 'seller' && c.method === 'findFirst');
  assert.equal(call.where.organizationId, 'org-b');
  assert.equal(call.where.userId, 'admin-b');
  assert.equal(call.where.isActive, true);
  assert.equal(call.where.isDeleted, false);

  reset(ADMIN_A);
  assert.equal((await sellers.getMySeller()).status, 404, 'no seller of organization A is invented');
  assert.deepEqual(state.writes, []);
});
