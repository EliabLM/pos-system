import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { errorHandler } from './errorHandler.js';
import { validate } from './validate.js';

const schema = z.object({ name: z.string().min(1), items: z.array(z.object({ quantity: z.number() })) });

/** No endpoint of /api/v1 takes input yet: a route made for the test. */
const app = express();
app.post('/example', express.json(), (req, res) => {
  res.json(validate(schema, req.body));
});
app.get('/broken', () => {
  throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
});
app.use(errorHandler);

describe('errores de la API (RFC 9457)', () => {
  it('los de validación dicen qué campo falló', async () => {
    const res = await request(app).post('/example').send({ name: '', items: [{ quantity: 'dos' }] });

    expect(res.status).toBe(422);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'urn:pos-agil:problem:validation',
      title: 'Datos inválidos',
      status: 422,
      detail: 'Revisa los campos indicados',
    });
    const { errors } = res.body as { errors: { field: string; message: string }[] };
    expect(errors.map((error) => error.field)).toEqual(['name', 'items.0.quantity']);
    // In Spanish, like the rest of the copy.
    expect(errors[1]?.message).toMatch(/se esperaba número/);
  });

  it('uno inesperado responde 500 sin detalles internos', async () => {
    const res = await request(app).get('/broken');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      type: 'urn:pos-agil:problem:internal',
      title: 'Error interno',
      status: 500,
      detail: 'Ocurrió un error inesperado',
    });
  });
});
