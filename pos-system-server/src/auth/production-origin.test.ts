import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

// Same trick as origin.test.ts, but looking like the production server: there
// the Expo plugin must not add the `exp://` origin of Expo Go.
vi.hoisted(() => {
  process.env.NODE_ENV = 'production';
  process.env.TEST = '';
  process.env.BETTER_AUTH_SECRET = 'synthetic-test-secret-with-at-least-32-characters';
  process.env.BETTER_AUTH_URL = 'https://api.pos.test';
  process.env.WEB_URL = 'https://pos.pos.test';
  delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;
});

const { createApiAuth } = await import('./auth.js');
const { createApp } = await import('../app.js');

describe('orígenes de confianza en producción', () => {
  it('son solo el de la API y el esquema de la app', async () => {
    const { trustedOrigins } = await createApiAuth({
      baseURL: 'https://api.pos.test',
      resource: 'https://api.pos.test/mcp',
    }).$context;

    expect([...new Set(trustedOrigins)].sort()).toEqual(['https://api.pos.test', 'possystemapp://']);
  });

  it('Expo Go no puede cerrar una sesión', async () => {
    const res = await request(createApp({ checkDatabase: async () => undefined }))
      .post('/api/auth/sign-out')
      .set({
        cookie: '__Secure-pos-api.session_token=nada',
        'x-forwarded-for': '203.0.113.40',
        'expo-origin': 'exp://192.168.0.10:8081',
      })
      .send({});

    expect(res.status).toBe(403);
  });
});
