import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
  process.env.TEST = '';
  process.env.BETTER_AUTH_SECRET = 'synthetic-test-secret-with-at-least-32-characters';
  process.env.BETTER_AUTH_URL = 'http://127.0.0.1:3001';
});

const { createApp } = await import('../app.js');

describe('origen de las peticiones a /api/auth', () => {
  const app = createApp({ checkDatabase: async () => undefined, webUrl: 'https://pos.web.test' });
  const signOutFrom = (headers: Record<string, string>) =>
    request(app)
      .post('/api/auth/sign-out')
      .set({ cookie: 'pos-api.session_token=nada', 'x-forwarded-for': '10.242.9.9', ...headers })
      .send({});

  it('acepta el esquema de la app', async () => {
    expect((await signOutFrom({ 'expo-origin': 'possystemapp://' })).status).toBe(200);
  });

  it('acepta la web y rechaza el de otra app y el de otra página', async () => {
    expect((await signOutFrom({ origin: 'https://pos.web.test' })).status).toBe(200);
    expect((await signOutFrom({ 'expo-origin': 'otraapp://' })).status).toBe(403);
    expect((await signOutFrom({ origin: 'https://otra.example' })).status).toBe(403);
  });
});
