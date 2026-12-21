import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BelowCostAlert,
  BelowCostBadge,
  BelowCostLossBadge,
} from './below-cost';

Object.assign(globalThis, { React });

const product = { isActive: true, costPrice: 6200, salePrice: 5700 };

const text = (element: React.ReactElement) =>
  renderToStaticMarkup(element).replace(/<[^>]*>/g, '');

const healthy = [
  { isActive: true, costPrice: 4400, salePrice: 4400 },
  { isActive: true, costPrice: 0, salePrice: 0 },
  { isActive: true, costPrice: 3000, salePrice: 6800 },
  { isActive: false, costPrice: 5000, salePrice: 1000 },
];

test('la lista marca el producto con lo que pierde por unidad', () => {
  assert.match(
    text(React.createElement(BelowCostLossBadge, { product })),
    /Bajo el costo · Pierde \$500 por unidad/,
  );
});

test('el detalle lleva la marca', () => {
  assert.match(
    text(React.createElement(BelowCostBadge, { product })),
    /^Bajo el costo$/,
  );
});

test('el detalle explica la pérdida con el costo promedio y el precio', () => {
  const alert = text(React.createElement(BelowCostAlert, { product }));

  assert.match(alert, /cada venta da pérdida de \$500\./);
  assert.match(
    alert,
    /El precio de venta \(\$5\.700\) es menor que el costo promedio \(\$6\.200\)/,
  );
});

test('sin Precio bajo el costo no hay marca ni aviso', () => {
  for (const other of healthy) {
    for (const Piece of [BelowCostBadge, BelowCostLossBadge, BelowCostAlert]) {
      assert.equal(text(React.createElement(Piece, { product: other })), '');
    }
  }
});
