import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, assertContract, foreign, load, prisma, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato de categorías (#12): tenant e identidad salen del actor de sesión.
const category = await load('src/actions/category/index.ts');
const emptyList = (data) => assert.deepEqual(data, []);

const actions = {
  getCategories: { run: () => category.getCategories(true), expectA: 200, empty: emptyList },
  updateCategory: { run: () => category.updateCategory(ID.category, { name: 'x', ...foreign }), expectA: 404, adminOnly: true },
  softDeleteCategory: { run: () => category.softDeleteCategory(ID.category), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `category.${name}`, spec);

test('category.createCategory: sin sesión 401, ADMIN 403, sin escrituras', async () => {
  for (const [actor, status] of [[null, 401], ['NO_MEMBERSHIP', 403], [{ ...OWNER_A, role: 'ADMIN' }, 403]]) {
    reset(actor);
    const result = await category.createCategory({ name: 'Nueva' });
    assert.equal(result.status, status);
    assert.equal(state.calls.length, 0);
    assert.deepEqual(state.writes, []);
  }
});

test('category.createCategory: ignora organizationId/userId del cliente', async () => {
  reset(OWNER_A);
  const result = await category.createCategory({ name: 'Nueva', ...foreign });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'category' && w.method === 'create').data;
  assert.deepEqual(created, { name: 'Nueva', description: null, isActive: true, organizationId: 'org-a' });
});

test('category: control positivo, el admin de B actualiza su categoría con filtro de organización', async () => {
  reset(OWNER_B);
  const result = await category.updateCategory(ID.category, { name: 'Renombrada', organizationId: 'org-a' });
  assert.equal(result.status, 200);
  const update = state.writes.find((w) => w.method === 'update');
  assert.deepEqual(update.where, { id: ID.category, organizationId: 'org-b', isDeleted: false });
  assert.ok(!('organizationId' in update.data));
});

test('category.createCategory: un nombre repetido responde 409 con el mensaje, no un error interno (#348)', async () => {
  reset(OWNER_A);
  const create = prisma.category.create;
  prisma.category.create = async () => {
    throw Object.assign(new Error('Unique constraint failed'), { name: 'PrismaClientKnownRequestError', code: 'P2002' });
  };
  try {
    const result = await category.createCategory({ name: 'Cat B' });
    assert.equal(result.status, 409);
    assert.equal(result.message, 'Ya existe una categoría con ese nombre');
  } finally {
    prisma.category.create = create;
  }
});

// Listas livianas (#49): sin organización ni la lista completa de productos, para cualquier rol.
for (const [role, actor] of [['OWNER', OWNER_B], ['administrador', { ...OWNER_B, userId: 'seller-b', role: 'ADMIN' }]]) {
  test(`getCategories: ${role} recibe la lista sin organization ni products`, async () => {
    reset(actor);
    const result = await category.getCategories(true);
    assert.equal(result.status, 200);
    assert.ok(result.data.length > 0);
    const call = state.calls.find((c) => c.model === 'category' && c.method === 'findMany');
    assert.ok(!('organization' in call.include), 'organization fuera del include');
    assert.ok(!('products' in call.include), 'products fuera del include');
    for (const row of result.data) {
      assert.ok(!('organization' in row));
      assert.ok(!('products' in row));
    }
  });
}
