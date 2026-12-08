import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { errorHandler } from '../shared/infra/http/errorHandler.js';
import { validate } from '../shared/infra/http/validate.js';
import { assertMatchesContract } from '../test/contract.js';
import { buildOpenApi } from './openapi.js';
import { createContractRouter, defineRoute } from './route.js';
import { component, pageOf, pageQuerySchema } from './schemas.js';

/** No endpoint of /api/v1 is a list yet: one made for the test. */
const items = defineRoute({
  method: 'get',
  path: '/items',
  operationId: 'listItems',
  tag: 'Prueba',
  summary: 'Lista de prueba',
  access: 'public',
  paginated: true,
  responses: {
    200: { description: 'Una página', schema: pageOf('ItemPage', component('Item', z.object({ id: z.string() }))) },
  },
}).handle(async (req) => {
  const { cursor, limit } = validate(pageQuerySchema, req.query);
  return { status: 200, body: { data: [{ id: `${cursor ?? 'inicio'}:${limit}` }], pageInfo: { nextCursor: null } } };
});

const app = express();
app.use('/api/v1', createContractRouter([items]));
app.use(errorHandler);
const contract = buildOpenApi([items]);

describe('paginación por cursor', () => {
  it('es un componente del contrato que cada lista referencia', () => {
    expect(contract.components.parameters).toMatchObject({
      Cursor: { name: 'cursor', in: 'query', required: false, schema: { type: 'string', minLength: 1 } },
      Limit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
    });
    expect(contract.paths['/api/v1/items']?.get?.parameters).toEqual([
      { $ref: '#/components/parameters/Cursor' },
      { $ref: '#/components/parameters/Limit' },
    ]);
    expect(contract.components.schemas.ItemPage).toMatchObject({
      properties: {
        data: { type: 'array', items: { $ref: '#/components/schemas/Item' } },
        pageInfo: { $ref: '#/components/schemas/PageInfo' },
      },
    });
  });

  it('una página responde según el contrato', async () => {
    const res = await request(app).get('/api/v1/items?cursor=abc&limit=5');

    expect(res.body).toEqual({ data: [{ id: 'abc:5' }], pageInfo: { nextCursor: null } });
    assertMatchesContract(contract, res, 'get', '/api/v1/items');
  });

  it('un límite fuera de rango es un 422 que nombra el campo', async () => {
    const res = await request(app).get('/api/v1/items?limit=500');

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ errors: [{ field: 'limit' }] });
    assertMatchesContract(contract, res, 'get', '/api/v1/items');
  });

  it('una respuesta con campos que no declara no pasa', async () => {
    const res = await request(app).get('/api/v1/items');
    res.body.data[0].secreto = 'x';

    expect(() => assertMatchesContract(contract, res, 'get', '/api/v1/items')).toThrow(/no cumple su esquema/);
  });
});
