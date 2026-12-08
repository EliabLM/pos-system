import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

// #239: Prisma 7 reports what a P2002/P2003 violated inside the driver adapter error.
const { violatedConstraint } = await loadWithMocks('../packages/core/src/adapters/prisma/violated-constraint.ts', {});

const adapterMeta = (constraint) => ({ driverAdapterError: { cause: { constraint } } });

test('driverAdapterError: devuelve el nombre del índice', () => {
  const meta = adapterMeta({ index: 'products_organization_id_sku_key' });
  assert.equal(violatedConstraint(meta), 'products_organization_id_sku_key');
});

test('driverAdapterError: sin índice, devuelve las columnas', () => {
  assert.equal(violatedConstraint(adapterMeta({ fields: ['organization_id', 'sku'] })), 'organization_id,sku');
});

test('meta.target de Prisma 6 ya no se lee', () => {
  assert.equal(violatedConstraint({ target: ['nit'] }), '');
  assert.equal(violatedConstraint({ target: 'organizations_nit_key' }), '');
});

test('sin meta o sin restricción devuelve texto vacío', () => {
  assert.equal(violatedConstraint(undefined), '');
  assert.equal(violatedConstraint(adapterMeta(undefined)), '');
});
