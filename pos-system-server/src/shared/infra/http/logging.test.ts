import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../app.js';

describe('logs de la API', () => {
  it('no guardan las credenciales de la petición ni de la respuesta', async () => {
    let logs = '';
    const app = createApp({
      checkDatabase: async () => undefined,
      log: { level: 'info', stream: { write: (line: string) => void (logs += line) } },
    });

    await request(app)
      .get('/api/v1/health')
      .set({ cookie: 'pos-api.session_token=secreto-cookie', authorization: 'Bearer secreto-bearer' });
    await request(app)
      .post('/api/auth/sign-out')
      .set({ 'x-forwarded-for': '10.242.9.8' })
      .send({});

    expect(logs).toContain('/api/v1/health');
    expect(logs).toContain('"cookie":"[Redacted]"');
    expect(logs).toContain('"authorization":"[Redacted]"');
    expect(logs).not.toContain('secreto-cookie');
    expect(logs).not.toContain('secreto-bearer');
    expect(logs).toContain('"set-cookie":"[Redacted]"');
  });

  it('no guardan el enlace de confirmar el correo', async () => {
    let logs = '';
    const app = createApp({
      checkDatabase: async () => undefined,
      log: { level: 'info', stream: { write: (line: string) => void (logs += line) } },
    });

    await request(app)
      .get('/api/auth/verify-email')
      .query({ token: 'secreto.del.enlace', otro: 'si' })
      .set({ referer: 'https://pos.ejemplo.test/confirmar-correo?token=secreto.del.referer' });

    expect(logs).toContain('/api/auth/verify-email?token=[oculto]&otro=si');
    expect(logs).not.toContain('secreto.del.enlace');
    expect(logs).toContain('"referer":"[Redacted]"');
    expect(logs).not.toContain('secreto.del.referer');
  });
});
