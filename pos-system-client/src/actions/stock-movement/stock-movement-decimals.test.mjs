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
const stock = await loadWithMocks('src/actions/stock-movement/stock-movement.actions.ts', realUtils);
const products = await loadWithMocks('src/actions/product/products.actions.ts', realUtils);

const prices = () => ({ costPrice: new Decimal('1.50'), salePrice: new Decimal('2.25') });
const movement = () => ({ id: ID.stockMovement, product: { id: ID.product, ...prices() } });

// The harness fakes echo the input on writes; return the row Prisma would, with its product.
prisma.stockMovement.create = async () => movement();
prisma.stockMovement.update = async () => movement();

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
  getStockMovementsByProductId: [() => stock.getStockMovementsByProductId(ID.product), (d) => d.movements[0].product],
  updateStockMovement: [() => stock.updateStockMovement(ID.stockMovement, { reason: 'x' }), (d) => d.product],
  getStockSummaryByProduct: [() => stock.getStockSummaryByProduct(ID.product), (d) => d.recentMovements[0].product],
  getStockMovementsByDateRange: [
    () => stock.getStockMovementsByDateRange(new Date('2026-01-01'), new Date('2026-12-31')),
    (d) => d[0].product,
  ],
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
