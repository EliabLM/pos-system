import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_A, OWNER_B, ID, ADMIN_A, assertContract, assertScopedTo, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

// Contrato de productos (#12): tenant e identidad salen del actor de sesión.
const product = await load('src/actions/product/products.actions.ts');

const productInput = () => ({ name: 'Nuevo', costPrice: 1, salePrice: 2, minStock: 0, currentStock: 3, isActive: true });
const emptyList = (data) => assert.deepEqual(data, []);

const actions = {
  createProduct: { run: () => product.createProduct({ ...productInput(), categoryId: ID.category }), expectA: 400, adminOnly: true },
  getProducts: { run: () => product.getProducts(), expectA: 200, empty: emptyList },
  getProductById: { run: () => product.getProductById(ID.product), expectA: 404, adminOnly: true },
  getProductByBarcode: { run: () => product.getProductByBarcode('B-1'), expectA: 404 },
  getProductBySku: { run: () => product.getProductBySku('SKU-B'), expectA: 404 },
  updateProduct: { run: () => product.updateProduct(ID.product, { name: 'x', ...foreign }), expectA: 404, adminOnly: true },
  updateStock: { run: () => product.updateStock(ID.product, 1, 'INCREMENT'), expectA: 404, adminOnly: true },
  getLowStockProducts: { run: () => product.getLowStockProducts(), expectA: 200, adminOnly: true, empty: emptyList },
  softDeleteProduct: { run: () => product.softDeleteProduct(ID.product), expectA: 404, adminOnly: true },
  restoreProduct: { run: () => product.restoreProduct(ID.product), expectA: 404, adminOnly: true },
  deleteProduct: { run: () => product.deleteProduct(ID.product), expectA: 404, adminOnly: true },
  deleteProductImage: { run: () => product.deleteProductImage(ID.product), expectA: 404, adminOnly: true },
  discardUploadedProductImage: { run: () => product.discardUploadedProductImage('/api/images/org-b/x.webp'), expectA: 400, adminOnly: true },
};

for (const [name, spec] of Object.entries(actions)) assertContract(test, `product.${name}`, spec);

test('control positivo: el admin de B sí ve su producto (el doble de BD no es trivial)', async () => {
  reset(OWNER_B);
  const result = await product.getProductById(ID.product);
  assert.equal(result.status, 200);
  assert.equal(result.data.id, ID.product);
});

test('createProduct: ignora organizationId/userId del cliente y guarda solo campos permitidos', async () => {
  reset(OWNER_A);
  const result = await product.createProduct({ ...productInput(), ...foreign, deletedAt: new Date(), slug: 'x' });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'product' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-a');
  for (const key of ['userId', 'orgId', 'id', 'isDeleted', 'deletedAt', 'slug']) assert.ok(!(key in created), `${key} no llega a Prisma`);
  assertScopedTo('org-a');
});

test('createProduct: imagen de otra organización 400 sin escrituras', async () => {
  reset(OWNER_A);
  const result = await product.createProduct({ ...productInput(), image: '/api/images/org-b/x.webp' });
  assert.equal(result.status, 400);
  assert.deepEqual(state.writes, []);
});

test('updateProduct: no cambia el stock por esta vía', async () => {
  reset(OWNER_B);
  const result = await product.updateProduct(ID.product, { name: 'Otro', currentStock: 999 });
  assert.equal(result.status, 200);
  const update = state.writes.find((w) => w.model === 'product' && w.method === 'update');
  assert.ok(!('currentStock' in update.data));
  assert.equal(update.where.organizationId, 'org-b', 'el update filtra por la organización, no solo por id');
});

test('getProducts: el administrador solo ve productos activos y no borrados, aunque pida los borrados', async () => {
  reset(ADMIN_A);
  const result = await product.getProducts({ isActive: false }, true);
  assert.equal(result.status, 200);
  const call = state.calls.find((c) => c.model === 'product' && c.method === 'findMany');
  assert.equal(call.where.organizationId, 'org-a');
  assert.equal(call.where.isDeleted, false);
  assert.equal(call.where.isActive, true);
});

test('getProducts: filtros con forma inválida 400 sin consultar', async () => {
  reset(OWNER_A);
  const result = await product.getProducts({ categoryId: 'no-es-uuid' });
  assert.equal(result.status, 400);
  assert.equal(state.calls.length, 0);
});

test('createProduct: código de barras y SKU vacíos o con solo espacios se guardan como null', async () => {
  reset(OWNER_A);
  const result = await product.createProduct({ ...productInput(), barcode: '', sku: '   ' });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'product' && w.method === 'create').data;
  assert.equal(created.barcode, null);
  assert.equal(created.sku, null);
  assert.ok(!state.calls.some((c) => c.model === 'product' && c.method === 'findFirst' && ('barcode' in c.where || 'sku' in c.where)), 'no busca duplicados de un código vacío');
});

test('updateProduct: código de barras vacío se guarda como null', async () => {
  reset(OWNER_B);
  const result = await product.updateProduct(ID.product, { barcode: ' ', sku: '' });
  assert.equal(result.status, 200);
  const update = state.writes.find((w) => w.model === 'product' && w.method === 'update');
  assert.equal(update.data.barcode, null);
  assert.equal(update.data.sku, null);
});

// Respuesta reducida (#49): el administrador (no OWNER) no recibe costo, compras, movimientos ni organización.
const ADMIN_HIDDEN = ['costPrice', 'purchaseItems', 'stockMovements', 'organization', 'saleItems', '_count'];
const adminLookups = {
  getProducts: () => product.getProducts(),
  getProductByBarcode: () => product.getProductByBarcode('B-1'),
  getProductBySku: () => product.getProductBySku('SKU-B'),
};
const rows = (data) => (Array.isArray(data) ? data : [data]);

for (const [name, run] of Object.entries(adminLookups)) {
  test(`product.${name}: el administrador no recibe costo ni detalle interno`, async () => {
    reset({ ...ADMIN_A, userId: 'admin-b', organizationId: 'org-b' });
    const result = await run();
    assert.equal(result.status, 200);
    assert.ok(rows(result.data).length > 0, 'el doble devuelve el producto de B');
    for (const row of rows(result.data)) {
      assert.equal(row.salePrice !== undefined, true, 'conserva lo necesario para vender');
      for (const key of ADMIN_HIDDEN) assert.ok(!(key in row), `${key} no llega al administrador`);
    }
    const call = state.calls.find((c) => c.model === 'product');
    assert.equal(call.include, undefined, 'usa select explícito, no include');
    for (const key of ADMIN_HIDDEN) assert.ok(!(key in call.select), `${key} fuera del select`);
  });

  test(`product.${name}: el OWNER conserva costo y detalle`, async () => {
    reset(OWNER_B);
    const result = await run();
    assert.equal(result.status, 200);
    const call = state.calls.find((c) => c.model === 'product');
    assert.equal(call.select, undefined);
    for (const key of ['organization', 'purchaseItems', 'stockMovements']) assert.ok(key in call.include, `${key} sigue en el detalle`);
    for (const row of rows(result.data)) assert.ok('costPrice' in row);
  });
}
