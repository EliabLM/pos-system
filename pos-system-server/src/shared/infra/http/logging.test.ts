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
      .set({ 'x-real-ip': '10.242.9.8' })
      .send({});

    expect(logs).toContain('/api/v1/health');
    expect(logs).not.toContain('secreto-cookie');
    expect(logs).not.toContain('secreto-bearer');
    // Sign-out answers with Set-Cookie headers that clear the session.
    expect(logs).toContain('"set-cookie":"[Redacted]"');
  });
});
