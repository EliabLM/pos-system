import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

describe('documentación navegable', () => {
  const app = createApp({ checkDatabase: async () => undefined });

  it('/api/v1/docs muestra el contrato con Scalar', async () => {
    const res = await request(app).get('/api/v1/docs');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.text).toContain('"url":"/api/v1/openapi.json"');
  });

  it('el script externo va con versión fija e integridad, y la página no habla con terceros', async () => {
    const res = await request(app).get('/api/v1/docs');

    expect(res.text).toMatch(/@scalar\/api-reference@\d+\.\d+\.\d+\/[^"]+" integrity="sha384-[^"]+"/);
    expect(res.headers['content-security-policy']).toContain("connect-src 'self'");
    expect(res.headers['content-security-policy']).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  it('no envía formularios ni ejecuta atributos de evento', async () => {
    const res = await request(app).get('/api/v1/docs');

    expect(res.headers['content-security-policy']).toContain("form-action 'none'");
    expect(res.headers['content-security-policy']).toContain("script-src-attr 'none'");
  });

  it('el resto de la API conserva su política de contenido', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.headers['content-security-policy']).not.toContain('jsdelivr');
  });
});
