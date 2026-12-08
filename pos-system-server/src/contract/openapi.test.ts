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
});
