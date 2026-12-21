import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MovementDeletion } from './movement-deletion';

Object.assign(globalThis, { React });

const NOT_LAST =
  'Solo se puede eliminar el último movimiento de stock del producto. Para corregir uno anterior, registra un Ajuste';

const render = (props: Partial<React.ComponentProps<typeof MovementDeletion>> = {}) =>
  renderToStaticMarkup(
    React.createElement(MovementDeletion, {
      movement: {
        type: 'OUT',
        previousStock: 8,
        newStock: 5,
        product: { name: 'Café molido' },
        deletion: { allowed: true, reason: null },
      },
      moment: '20 de diciembre',
      confirming: false,
      pending: false,
      error: null,
      onAsk: () => {},
      onCancel: () => {},
      onConfirm: () => {},
      ...props,
    })
  ).replaceAll('<!-- -->', '');

const blocked = {
  type: 'IN' as const,
  previousStock: 1,
  newStock: 3,
  product: { name: 'Café molido' },
  deletion: { allowed: false, reason: NOT_LAST },
};

test('si se puede borrar, ofrece el botón y dice a qué stock vuelve', () => {
  const html = render();

  assert.match(html, />Borrar movimiento</);
  assert.match(html, /Es el último movimiento del producto y se registró a mano: al borrarlo, el stock vuelve a 8\./);
});

test('si no se puede borrar, no hay botón y se dice el motivo', () => {
  const html = render({ movement: blocked });

  assert.doesNotMatch(html, /Borrar movimiento|<button/);
  assert.ok(html.includes(NOT_LAST));
});

test('la confirmación dice qué se borra y a qué stock vuelve', () => {
  const html = render({ confirming: true });

  assert.match(html, />¿Borrar este movimiento\?</);
  assert.match(html, />Café molido</);
  assert.match(html, />-3</);
  assert.match(html, />Salida · 20 de diciembre</);
  assert.match(html, /El stock vuelve a 8 unidades\. El borrado queda en la Bitácora con tu nombre\./);
  assert.match(html, />Sí, borrar</);
  assert.match(html, />Cancelar</);
});

test('una sola unidad va en singular', () => {
  const html = render({ confirming: true, movement: { ...blocked, deletion: { allowed: true, reason: null } } });

  assert.match(html, /El stock vuelve a 1 unidad\./);
  assert.match(html, />\+2</);
});

test('si dejó de ser el último, sale el mensaje de la regla y ya no hay botón', () => {
  const html = render({ movement: blocked, confirming: true, error: NOT_LAST });

  assert.match(html, /role="alert"[^>]*>No se pudo borrar el movimiento\. Solo se puede eliminar/);
  assert.doesNotMatch(html, /<button/);
  assert.equal(html.split(NOT_LAST).length, 2);
});
