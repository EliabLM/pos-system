import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReportsPage from '../page';

Object.assign(globalThis, { React });

const app = join(import.meta.dirname, '..', '..', '..');

test('cada tarjeta de la página de reportes lleva a una pantalla que existe', () => {
  const html = renderToStaticMarkup(React.createElement(ReportsPage));
  const cards = html.match(/data-slot="card"/g) ?? [];
  const hrefs = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, href]) => href);

  assert.ok(cards.length > 0);
  assert.equal(hrefs.length, cards.length);
  assert.deepEqual(
    hrefs.filter((href) => !existsSync(join(app, href, 'page.tsx'))),
    []
  );
});
