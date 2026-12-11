import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, OWNER_B, mocks, prisma, reset, state } from '../../../test/catalog-harness.mjs';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';
import runtime from '@prisma/client/runtime/client';

// #217: a Prisma Decimal cannot cross from a server action to the browser.
// The harness stubs `serializeDecimals`; here the real one runs.
const { Decimal } = runtime;
globalThis.__Decimal = Decimal;

const realUtils = {
  ...mocks,
  '@pos/core/db': 'export const prisma = globalThis.__catalogPrisma;',
  '@pos/core/prisma/client': mocks['@pos/core/prisma/client'].replace('Decimal: class Decimal {}', 'Decimal: globalThis.__Decimal'),
};
delete realUtils['../utils'];
// The core records the movement (#352); the reads that follow are the core's own.
const stock = await loadWithMocks('src/actions/stock-movement/stock-movement.actions.ts', {
  ...realUtils,
  '@pos/core/stock-movements': `
    export * from '../../../../packages/core/dist/adapters/prisma/stock-movements.js';
    export const recordStockMovements = async () => [{ id: '${ID.stockMovement}' }];`,
});
const products = await loadWithMocks('src/actions/product/products.actions.ts', realUtils);

const prices = () => ({ costPrice: new Decimal('1.50'), salePrice: new Decimal('2.25') });
const movement = () => ({ id: ID.stockMovement, product: { id: ID.product, ...prices() } });


const assertNoDecimal = (value, path = 'data') => {
  assert.ok(!Decimal.isDecimal(value), `${path} es un Decimal`);
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) assertNoDecimal(entry, `${path}.${key}`);
  }
};

const productOf = {
  createStockMovement: [() => stock.createStockMovement({ productId: ID.product, type: 'IN', quantity: 1 }), (d) => d.product],
  getStockMovements: [() => stock.getStockMovements(), (d) => d.movements[0].product],
  getStockMovementById: [() => stock.getStockMovementById(ID.stockMovement), (d) => d.product],
  // Product list of the Movimientos filter and form.
  getProducts: [() => products.getProducts(), (d) => d[0]],
};

for (const [name, [run, pick]] of Object.entries(productOf)) {
  test(`${name}: los precios llegan al navegador como números`, async () => {
    reset(OWNER_B);
    state.overrides = { stockMovement: movement(), product: prices() };

    const result = await run();

    assert.ok(result.status < 300, result.message);
    assertNoDecimal(result.data);
    assert.equal(pick(result.data).salePrice, 2.25);
  });
}
