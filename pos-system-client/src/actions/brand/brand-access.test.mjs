import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, assertContract, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato de marcas (#12): tenant e identidad salen del actor de sesión.
const brand = await load('src/actions/brand/brand.actions.ts');
const emptyList = (data) => assert.deepEqual(data, []);

const actions = {
  getBrands: { run: () => brand.getBrands(), expectA: 200, empty: emptyList },
  getBrandById: { run: () => brand.getBrandById(ID.brand), expectA: 404 },
  updateBrand: { run: () => brand.updateBrand(ID.brand, { name: 'x', ...foreign }), expectA: 404, adminOnly: true },
  softDeleteBrand: { run: () => brand.softDeleteBrand(ID.brand), expectA: 404, adminOnly: true },
  deleteBrand: { run: () => brand.deleteBrand(ID.brand), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `brand.${name}`, spec);

test('brand.createBrand: sin sesión 401, ADMIN 403, sin escrituras', async () => {
  for (const [actor, status] of [[null, 401], ['NO_MEMBERSHIP', 403], [{ ...OWNER_A, role: 'ADMIN' }, 403]]) {
    reset(actor);
    const result = await brand.createBrand({ name: 'Nueva' });
    assert.equal(result.status, status);
    assert.equal(state.calls.length, 0);
    assert.deepEqual(state.writes, []);
  }
});

test('brand.createBrand: ignora organizationId/userId y campos no permitidos', async () => {
  reset(OWNER_A);
  const result = await brand.createBrand({ name: 'Nueva', description: 'd', ...foreign, logo: 'http://x' });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'brand' && w.method === 'create').data;
  assert.deepEqual(created, { name: 'Nueva', description: 'd', isActive: true, organizationId: 'org-a' });
});

test('brand: control positivo, el admin de B borra su marca con filtro de organización', async () => {
  reset(OWNER_B);
  const result = await brand.deleteBrand(ID.brand);
  assert.equal(result.status, 200);
  const del = state.writes.find((w) => w.method === 'delete');
  assert.deepEqual(del.where, { id: ID.brand, organizationId: 'org-b' });
});

// Listas livianas (#49): sin organización ni la lista completa de productos, para cualquier rol.
for (const [role, actor] of [['OWNER', OWNER_B], ['administrador', { ...OWNER_B, userId: 'seller-b', role: 'ADMIN' }]]) {
  test(`getBrands: ${role} recibe la lista sin organization ni products`, async () => {
    reset(actor);
    const result = await brand.getBrands();
    assert.equal(result.status, 200);
    assert.ok(result.data.length > 0);
    const call = state.calls.find((c) => c.model === 'brand' && c.method === 'findMany');
    assert.ok(!('organization' in call.include), 'organization fuera del include');
    assert.ok(!('products' in call.include), 'products fuera del include');
    for (const row of result.data) {
      assert.ok(!('organization' in row));
      assert.ok(!('products' in row));
    }
  });
}
