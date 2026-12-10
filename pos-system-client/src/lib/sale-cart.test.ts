import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustCartToStock, automaticEntryLabel, missingLabel, shortLines } from './sale-cart';

const soda = { productId: 'soda', quantity: 5 };
const bread = { productId: 'bread', quantity: 1 };
const cart = { customerId: 'customer-1', sellerId: 'seller-1', lines: [soda, bread] };

const sodaShortage = (available: number) => ({
  productId: 'soda',
  productName: 'Gaseosa 400 ml',
  requested: 5,
  available,
});

test('baja la cantidad a lo que queda y conserva las demás líneas, el cliente y el vendedor', () => {
  const { cart: adjusted, message } = adjustCartToStock(cart, [sodaShortage(2)]);

  assert.deepEqual(adjusted, {
    customerId: 'customer-1',
    sellerId: 'seller-1',
    lines: [{ productId: 'soda', quantity: 2 }, bread],
  });
  assert.equal(message, 'Solo quedan 2 de Gaseosa 400 ml; ajustamos la cantidad');
});

test('quita la línea del producto que se agotó y lo dice', () => {
  const { cart: adjusted, message } = adjustCartToStock(cart, [sodaShortage(0)]);

  assert.deepEqual(adjusted.lines, [bread]);
  assert.equal(adjusted.sellerId, 'seller-1');
  assert.equal(message, 'Ya no queda Gaseosa 400 ml; lo quitamos de la venta');
});

test('con varios productos sin stock ajusta cada uno y los nombra en el mismo mensaje', () => {
  const { cart: adjusted, message } = adjustCartToStock(
    { lines: [soda, { productId: 'bread', quantity: 3 }] },
    [sodaShortage(0), { productId: 'bread', productName: 'Pan', requested: 3, available: 1 }]
  );

  assert.deepEqual(adjusted.lines, [{ productId: 'bread', quantity: 1 }]);
  assert.equal(
    message,
    'Ya no queda Gaseosa 400 ml; lo quitamos de la venta. Solo queda 1 de Pan; ajustamos la cantidad'
  );
});

test('marca la línea que pide más de lo que queda, sin tocar el carrito', () => {
  const lines = [soda, bread];

  const marked = shortLines(lines, new Map([['soda', 2], ['bread', 1]]));

  assert.deepEqual([...marked], [['soda', 2]]);
  assert.deepEqual(lines, [{ productId: 'soda', quantity: 5 }, bread]);
});

test('la marca desaparece al bajar la cantidad o cuando el stock vuelve a alcanzar', () => {
  const left = new Map([['soda', 2]]);

  assert.equal(shortLines([{ productId: 'soda', quantity: 2 }], left).size, 0);
  assert.equal(shortLines([soda], new Map([['soda', 5]])).size, 0);
});

test('marca un producto agotado y no marca el que no trae stock conocido', () => {
  const marked = shortLines([soda, bread], new Map([['soda', 0]]));

  assert.deepEqual([...marked], [['soda', 0]]);
});

// #326: an administrator sees what is missing before sending the sale for approval.
test('dice cuántas unidades faltan de una línea y cuántas quedan', () => {
  assert.equal(missingLabel(3, 1), 'Faltan 2 (quedan 1)');
  assert.equal(missingLabel(1, 0), 'Falta 1 (quedan 0)');
});

// #328: the popup the owner approves a sale short of stock with.
test('dice la entrada automática que se creará para vender lo que falta', () => {
  assert.equal(automaticEntryLabel(2), 'Se creará una entrada automática de 2 unidades para poder venderlo');
  assert.equal(automaticEntryLabel(1), 'Se creará una entrada automática de 1 unidad para poder venderlo');
});
