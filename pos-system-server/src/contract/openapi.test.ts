import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { readContract, resolveRef } from '../test/contract.js';

const app = createApp({ checkDatabase: async () => undefined });

describe('contrato OpenAPI', () => {
  it('se sirve en /api/v1/openapi.json como OpenAPI 3.1', async () => {
    const res = await request(app).get('/api/v1/openapi.json');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.body).toMatchObject({ openapi: '3.1.0', info: { version: '1.0.0' } });
  });

  it('documenta /me con su credencial y sus errores RFC 9457', async () => {
    const contract = await readContract(app);
    const me = contract.paths['/api/v1/me']?.get;

    expect(me?.security).toEqual([{ sessionCookie: [] }]);
    expect(Object.keys(me?.responses ?? {})).toEqual(['200', '401', '403', '429', '500']);
    expect(me?.responses['200']?.content?.['application/json']?.schema).toEqual({ $ref: '#/components/schemas/Me' });
    expect(me?.responses['401']?.content?.['application/problem+json']?.schema).toEqual({
      $ref: '#/components/schemas/Problem',
    });
    expect(resolveRef(contract, '#/components/schemas/Problem')).toMatchObject({
      required: ['type', 'title', 'status', 'detail'],
      properties: { errors: { type: 'array', items: { $ref: '#/components/schemas/InvalidField' } } },
    });
  });

  it('llama Costo promedio al costo de Valorización y del estado del stock (#598)', async () => {
    const contract = await readContract(app);
    const schema = (name: string) => JSON.stringify(resolveRef(contract, `#/components/schemas/${name}`));

    for (const name of ['InventoryValuationReport', 'StockStatusProduct']) {
      expect(schema(name)).toContain('Costo promedio, en pesos colombianos (COP)');
      expect(schema(name)).not.toContain('Costo actual');
    }
  });

  it('documenta cómo iniciar y cerrar sesión', async () => {
    const contract = await readContract(app);

    expect(contract.components.securitySchemes?.sessionCookie).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'pos-api.session_token',
    });
    expect(contract.paths['/api/auth/sign-in/email']?.post?.security).toEqual([]);
    expect(Object.keys(contract.paths['/api/auth/sign-in/email']?.post?.responses ?? {})).toEqual([
      '200',
      '400',
      '401',
      '403',
      '429',
    ]);
    expect(contract.paths['/api/auth/sign-out']?.post?.security).toEqual([{ sessionCookie: [] }]);
  });

  it('documenta una escritura con su cuerpo, su Idempotency-Key obligatoria y sus conflictos', async () => {
    const contract = await readContract(app);
    const open = contract.paths['/api/v1/shifts']?.post;

    expect(open?.requestBody).toEqual({
      required: true,
      content: { 'application/json': { schema: { $ref: '#/components/schemas/OpenShiftRequest' } } },
    });
    expect(open?.parameters).toEqual([{ $ref: '#/components/parameters/IdempotencyKey' }]);
    expect(contract.components.parameters.IdempotencyKey).toMatchObject({
      name: 'Idempotency-Key',
      in: 'header',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    });
    expect(Object.keys(open?.responses ?? {})).toEqual(['201', '401', '403', '404', '409', '422', '429', '500']);
  });
});
