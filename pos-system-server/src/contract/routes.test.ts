import { describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../app.js';
import { readContract } from '../test/contract.js';

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
}

const operations = (layers: Layer[], prefix: string) =>
  layers.flatMap(({ route }) =>
    route ? Object.keys(route.methods).map((method) => `${method} ${prefix}${route.path}`) : [],
  );

/** What Express really serves, read from its router, not from the route definitions. */
function registered(app: Express) {
  const { stack } = app.router as unknown as { stack: Layer[] };
  const routers = stack.flatMap(({ handle }) => (handle.stack ? [handle.stack] : []));
  // `app.all` registers every method: for these only the path matters.
  const direct = [...new Set(stack.flatMap(({ route }) => (route ? [route.path] : [])))];
  return { direct, routers, v1: operations(routers[0] ?? [], '/api/v1') };
}

describe('el contrato y las rutas registradas', () => {
  const app = createApp({ checkDatabase: async () => undefined });

  it('cada ruta de /api/v1 está en el contrato y cada una del contrato existe', async () => {
    const contract = await readContract(app);
    const documented = Object.entries(contract.paths)
      .filter(([path]) => path.startsWith('/api/v1/'))
      .flatMap(([path, item]) =>
        // OpenAPI writes `{id}` where Express writes `:id`.
        Object.keys(item).map((method) => `${method} ${path.replace(/\{(\w+)\}/g, ':$1')}`),
      );

    expect(registered(app).v1.sort()).toEqual(documented.sort());
  });

  it('no hay rutas por fuera del contrato', () => {
    const { direct, routers } = registered(app);

    // A new endpoint goes in contract/routes.ts, never straight into Express.
    expect(direct).toEqual(['/api/auth/*splat', '/api/v1/openapi.json', '/api/v1/docs']);
    expect(routers).toHaveLength(1);
    expect(routers[0]?.every((layer) => layer.route)).toBe(true);
  });
});
