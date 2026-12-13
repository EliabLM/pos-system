import test from 'node:test';
import assert from 'node:assert/strict';
import { productNameExample } from './product-name-example';

test('cada giro tiene un ejemplo de un producto suyo', () => {
  assert.equal(productNameExample('liquor_store'), 'Ej: Cerveza Corona 355ml');
  assert.equal(productNameExample('shoe_store'), 'Ej: Nike Air Max 90 Rojo');
});

test('sin giro, o mientras carga, el texto es genérico', () => {
  assert.equal(productNameExample(null), 'Nombre del producto');
  assert.equal(productNameExample(undefined), 'Nombre del producto');
});
