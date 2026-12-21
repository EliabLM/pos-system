import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReceivedBelowCostList, afterPriceChange } from './below-cost-received';

Object.assign(globalThis, { React });

const tuna = {
  id: 'tuna',
  name: 'Atún en lata 170 g',
  previousCost: 5500,
  costPrice: 6200,
  salePrice: 5700,
  lossPerUnit: 500,
  alreadyBelowCost: false,
};
const oil = {
  id: 'oil',
  name: 'Aceite vegetal 1 L',
  previousCost: 8980,
  costPrice: 9120,
  salePrice: 8750,
  lossPerUnit: 370,
  alreadyBelowCost: true,
};

const text = (products: (typeof tuna)[]) =>
  renderToStaticMarkup(
    React.createElement(ReceivedBelowCostList, { products, onEdit: () => undefined }),
  )
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');

test('la lista dice cuántos productos quedaron bajo el costo, con sus cifras y el atajo', () => {
  const list = text([tuna, oil]);

  assert.match(list, /2 productos de esta compra quedaron con el precio bajo el costo/);
  assert.match(list, /Atún en lata 170 g.*\$\s5\.500.*\$\s6\.200.*\$\s5\.700.*-\$\s500/);
  assert.equal(list.match(/Editar precio/g)?.length, 2);
  assert.equal(list.match(/Ya estaba bajo el costo/g)?.length, 1);
});

test('con un solo producto habla en singular', () => {
  assert.match(text([tuna]), /1 producto de esta compra quedó con el precio bajo el costo/);
});

test('cuando ya no queda ninguno lo dice y no ofrece editar', () => {
  const list = text([]);

  assert.match(list, /Ya ningún producto de esta compra tiene el precio bajo el costo/);
  assert.doesNotMatch(list, /Editar precio/);
});

test('subir el precio hasta el costo quita el producto de la lista', () => {
  const rows = afterPriceChange([tuna, oil], 'tuna', { isActive: true, costPrice: 6200, salePrice: 6200 });

  assert.deepEqual(rows, [oil]);
});

test('un precio nuevo que sigue bajo el costo actualiza la pérdida', () => {
  const rows = afterPriceChange([tuna, oil], 'tuna', { isActive: true, costPrice: 6200, salePrice: 6000 });

  assert.deepEqual(rows, [{ ...tuna, salePrice: 6000, lossPerUnit: 200 }, oil]);
});

test('desactivar el producto también lo quita', () => {
  const rows = afterPriceChange([tuna], 'tuna', { isActive: false, costPrice: 6200, salePrice: 5700 });

  assert.deepEqual(rows, []);
});
