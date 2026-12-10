import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato de unidades de medida (#12): tenant e identidad salen del actor de sesión.
const unit = await load('src/actions/unit-measure/index.ts');
const emptyList = (data) => assert.deepEqual(data, []);

const actions = {
  getUnitMeasures: { run: () => unit.getUnitMeasures(), expectA: 200, empty: emptyList },
  updateUnitMeasure: { run: () => unit.updateUnitMeasure(ID.unitMeasure, { name: 'x', ...foreign }), expectA: 404, adminOnly: true },
  softDeleteUnitMeasure: { run: () => unit.softDeleteUnitMeasure(ID.unitMeasure), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `unitMeasure.${name}`, spec);

test('unitMeasure.createUnitMeasure: sin sesión 401, ADMIN 403, sin escrituras', async () => {
  for (const [actor, status] of [[null, 401], ['NO_MEMBERSHIP', 403], [{ ...OWNER_A, role: 'ADMIN' }, 403]]) {
    reset(actor);
    const result = await unit.createUnitMeasure({ name: 'Par', abbreviation: 'par' });
    assert.equal(result.status, status);
    assert.equal(state.calls.length, 0);
    assert.deepEqual(state.writes, []);
  }
});

test('unitMeasure.createUnitMeasure: ignora organizationId/userId y revisa duplicados en la organización del actor', async () => {
  reset(OWNER_A);
  // "Unidad"/"un" existe en B, no en A: no es duplicado.
  const result = await unit.createUnitMeasure({ name: 'Unidad', abbreviation: 'un', ...foreign });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'unitMeasure' && w.method === 'create').data;
  assert.deepEqual(created, { name: 'Unidad', abbreviation: 'un', isActive: true, organizationId: 'org-a' });
  assertScopedTo('org-a');
});

test('unitMeasure: control positivo, el admin de B ve el duplicado en su organización', async () => {
  reset(OWNER_B);
  const result = await unit.createUnitMeasure({ name: 'Unidad', abbreviation: 'un' });
  assert.equal(result.status, 409);
  assert.equal(result.message, 'Ya existe una unidad de medida con este nombre');
  assert.deepEqual(state.writes, []);
});

// Listas livianas (#49): sin organización ni la lista completa de productos, para cualquier rol.
for (const [role, actor] of [['OWNER', OWNER_B], ['administrador', { ...OWNER_B, userId: 'seller-b', role: 'ADMIN' }]]) {
  test(`getUnitMeasures: ${role} recibe la lista sin organization ni products`, async () => {
    reset(actor);
    const result = await unit.getUnitMeasures();
    assert.equal(result.status, 200);
    assert.ok(result.data.length > 0);
    const call = state.calls.find((c) => c.model === 'unitMeasure' && c.method === 'findMany');
    assert.ok(!('organization' in call.include), 'organization fuera del include');
    assert.ok(!('products' in call.include), 'products fuera del include');
    for (const row of result.data) {
      assert.ok(!('organization' in row));
      assert.ok(!('products' in row));
    }
  });
}
