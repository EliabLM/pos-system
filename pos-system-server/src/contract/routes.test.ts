import { describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../app.js';
import { readContract } from '../test/contract.js';

interface Layer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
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
  const direct = [...new Set(stack.flatMap(({ route }) => (route ? [route.path].flat() : [])))];
  // The assistant's connect pages (#332) are mounted at the root with their full paths.
  const isConnectPages = (layers: Layer[]) => layers.some(({ route }) => String(route?.path).startsWith('/api/oauth/'));
  const connectPages = routers.find(isConnectPages) ?? [];
  const v1 = routers.find((layers) => !isConnectPages(layers)) ?? [];
  return { direct, routers, connectPages: operations(connectPages, ''), v1: operations(v1, '/api/v1') };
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

    // A wildcard (`/images/*key`) is a path parameter of the contract too.
    const served = registered(app).v1.map((operation) => operation.replace(/\*(\w+)/g, ':$1'));
    expect(served.sort()).toEqual(documented.sort());
  });

  it('no hay rutas por fuera del contrato', () => {
    const { direct, routers, connectPages } = registered(app);

    // A new endpoint goes in contract/routes.ts, never straight into Express.
    // Outside it only Better Auth and the assistant (#332): MCP and OAuth are
    // their own protocols, not the API's REST contract.
    expect(direct).toEqual([
      '/api/auth/*splat',
      // Above the API's limit: /mcp has its own (#333).
      '/mcp',
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/*splat',
      '/.well-known/oauth-authorization-server',
      '/.well-known/oauth-authorization-server/*splat',
      '/api/v1/openapi.json',
      '/api/v1/docs',
    ]);
    expect(connectPages.sort()).toEqual([
      'get /api/oauth/connect.js',
      'get /api/oauth/consent',
      'get /api/oauth/login',
      'get /api/oauth/organization',
      'post /api/oauth/organization',
    ]);
    expect(routers).toHaveLength(2);
    expect(routers.every((layers) => layers.every((layer) => layer.route))).toBe(true);
  });
});
