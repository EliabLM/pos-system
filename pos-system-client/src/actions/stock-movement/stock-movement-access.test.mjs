import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, assertContract, assertScopedTo, foreign, mocks, reset, state } from '../../../test/catalog-harness.mjs';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Contrato de inventario (#12): movimientos, resúmenes y analíticas son de
// administración (también las lecturas); tenant y usuario salen del actor.
// The core records the movement (#352); its rules (lock, stock, store of the
// organization) run against PostgreSQL in the db tests. Here a double stands
// for `recordStockMovements` and the reads are the core's own.
const CORE_DOUBLE = `
  export * from '../../../../packages/core/dist/adapters/prisma/stock-movements.js';
  import { RuleError } from '@pos/core/errors';
  export const recordStockMovements = async (tx, actor, movement) => {
    // The product of the fakes is org-b's: for anyone else the core writes nothing.
    if (actor.organizationId !== 'org-b') throw new RuleError('INVALID', 'El producto especificado no existe o no pertenece a la organización');
    globalThis.__catalogTest.writes.push({ model: 'stockMovement', method: 'recordStockMovements', actor, movement });
    return [{ id: '${ID.stockMovement}' }];
  };`;
const stock = await loadWithMocks('src/actions/stock-movement/stock-movement.actions.ts', {
  ...mocks,
  '@pos/core/stock-movements': CORE_DOUBLE,
});

const actions = {
  createStockMovement: {
    run: () => stock.createStockMovement({ productId: ID.product, type: 'IN', quantity: 1, ...foreign }),
    expectA: 400,
    adminOnly: true,
  },
  getStockMovements: {
    run: () => stock.getStockMovements({ productId: ID.product }),
    expectA: 200,
    adminOnly: true,
    empty: (data) => assert.deepEqual(data, { movements: [], total: 0 }),
  },
  getStockMovementById: { run: () => stock.getStockMovementById(ID.stockMovement), expectA: 404, adminOnly: true },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `stockMovement.${name}`, spec);

test('createStockMovement: organización y usuario salen del actor, no del cliente', async () => {
  reset(OWNER_B);
  const result = await stock.createStockMovement({
    productId: ID.product, type: 'IN', quantity: 2, reason: 'Compra', storeId: ID.storeB,
    organizationId: 'org-a', userId: 'admin-a', previousStock: 0, newStock: 999,
  });
  assert.equal(result.status, 201);
  const { actor, movement } = state.writes.find((w) => w.method === 'recordStockMovements');
  assert.equal(actor.organizationId, 'org-b');
  assert.equal(actor.userId, 'admin-b');
  // Solo lo de la lista blanca llega al núcleo: nunca el stock ni la identidad del cliente.
  assert.deepEqual(movement, {
    type: 'IN', items: [{ productId: ID.product, quantity: 2 }], reason: 'Compra', reference: null, storeId: ID.storeB,
  });
  assertScopedTo('org-b');
});

test('control positivo: el admin de B sí ve su movimiento', async () => {
  reset(OWNER_B);
  const result = await stock.getStockMovementById(ID.stockMovement);
  assert.equal(result.status, 200);
  assert.equal(result.data.id, ID.stockMovement);
});

test('getStockMovements: filtros con forma inválida 400 sin consultar', async () => {
  reset(OWNER_A);
  const result = await stock.getStockMovements({ userId: "' OR 1=1" });
  assert.equal(result.status, 400);
  assert.equal(state.calls.length, 0);
});

