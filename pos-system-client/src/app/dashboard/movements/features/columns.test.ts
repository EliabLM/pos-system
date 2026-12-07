import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StockMovementWithRelations } from '@/actions/stock-movement/stock-movement.include';
import { getColumns } from './columns';

// tsx compiles these .tsx files with the classic JSX runtime (tsconfig "preserve").
Object.assign(globalThis, { React });

/** #179: the "Usuario" column against the user shape the movement query returns. */
const renderUserCell = (user: StockMovementWithRelations['user']) => {
  const column = getColumns().find((c) => c.header === 'Usuario');
  assert.ok(column && typeof column.cell === 'function');
  const cell = column.cell as unknown as (context: {
    row: { original: { user: StockMovementWithRelations['user'] } };
  }) => React.ReactElement;
  return renderToStaticMarkup(cell({ row: { original: { user } } }));
};

test('muestra el nombre y el correo de quien hizo el movimiento', () => {
  const html = renderUserCell({ id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com' });
  assert.match(html, />Ana Ruiz</);
  assert.match(html, />ana@example\.com</);
});

test('un movimiento sin usuario lo hizo el sistema', () => {
  assert.match(renderUserCell(null), />Sistema</);
});
