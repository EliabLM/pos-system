import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PieLegend } from './pie-legend';

// tsx compiles these .tsx files with the classic JSX runtime (tsconfig "preserve").
Object.assign(globalThis, { React });

test('lists every slice with its full name, detail and color', () => {
  const html = renderToStaticMarkup(
    React.createElement(PieLegend, {
      items: [
        { name: 'Panadería y repostería', detail: '12.5%', color: '#111111' },
        { name: 'Mascotas', color: '#222222' },
      ],
    }),
  );
  assert.equal(html.match(/<li/g)?.length, 2);
  assert.match(html, /Panadería y repostería: 12\.5%/);
  assert.match(html, />Mascotas</);
  assert.match(html, /#111111/);
  assert.match(html, /#222222/);
});
