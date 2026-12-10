import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_A, assertContract, load, reset } from '../../../test/catalog-harness.mjs';

// Contrato de configuración (#14): cualquier miembro lee el tipo de negocio de su organización.
const config = await load('src/actions/system-config/system-config.action.ts');

const actions = {
  getBusinessType: { run: () => config.getBusinessType(), expectA: 200, empty: (data) => assert.equal(data, null) },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `systemConfig.${name}`, spec);

test('systemConfig.getBusinessType: el administrador lee el tipo de negocio de su organización', async () => {
  reset({ ...ADMIN_A, organizationId: 'org-b' });
  const result = await config.getBusinessType();
  assert.equal(result.status, 200);
  assert.equal(result.data, 'shoe_store');
});
