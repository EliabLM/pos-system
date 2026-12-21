import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BelowCostCard } from './dashboard-below-cost';

Object.assign(globalThis, { React });

const product = (name: string, costPrice: number, salePrice: number) => ({
  id: name,
  name,
  costPrice,
  salePrice,
  lossPerUnit: costPrice - salePrice,
});

const render = (total: number, products: ReturnType<typeof product>[]) =>
  renderToStaticMarkup(
    React.createElement(BelowCostCard, { total, products })
  ).replace(/<!-- -->/g, '');

const text = (html: string) => html
    .replace(/<\/?span[^>]*>/g, '')
    .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('la tarjeta muestra cada producto con costo, precio y pérdida, en el orden recibido', () => {
  const card = text(
    render(2, [product('Atún', 6200, 5700), product('Leche', 4300, 3900)])
  );

  assert.match(
    card,
    /Atún Costo \$6\.200 · Precio \$5\.700 -\$500 por unidad Leche Costo \$4\.300 · Precio \$3\.900 -\$400 por unidad/
  );
  assert.match(
    card,
    /2 productos dan pérdida en cada venta\. Los que más pierden primero\./
  );
});

test('«Ver todos» cuenta todos los productos y abre la lista filtrada', () => {
  const html = render(7, [product('Atún', 6200, 5700)]);

  assert.match(html, /href="\/dashboard\/products\?belowCost=true"/);
  assert.match(text(html), /Ver todos \(7\)/);
});

test('con un solo producto habla en singular', () => {
  assert.match(
    text(render(1, [product('Atún', 6200, 5700)])),
    /1 producto da pérdida en cada venta\./
  );
});

test('sin productos bajo el costo la tarjeta no aparece', () => {
  assert.equal(render(0, []), '');
});
