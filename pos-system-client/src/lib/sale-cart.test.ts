import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustCartToStock } from './sale-cart';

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
