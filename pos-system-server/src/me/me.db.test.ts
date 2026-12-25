import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import {
  APP_HEADERS,
  PASSWORD,
  cookieOf,
  createTenantFixtures,
  nextIp,
  signIn,
  type Tenant,
} from '../test/fixtures.js';

describe('inicio de sesión por la API y GET /api/v1/me', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
  });
  afterAll(() => fixtures.cleanUp());

  it('propietario y administrador de dos organizaciones reciben solo lo suyo', async () => {
    for (const tenant of [alpha, beta]) {
      for (const [member, role, store] of [
        [tenant.owner, 'OWNER', null],
        [tenant.admin, 'ADMIN', tenant.store],
      ] as const) {
        const cookie = await signIn(app, member.email);
        const res = await request(app).get('/api/v1/me').set('cookie', cookie);

        expect(res.status).toBe(200);
        assertMatchesContract(contract, res, 'get', '/api/v1/me');
        expect(res.body).toEqual({
          user: { id: member.id, name: member.name, email: member.email },
          organization: tenant.organization,
          role,
          store,
          features: { paymentReceipts: false },
        });
      }
    }
  });

  const problem = (res: request.Response, status: number) => {
    expect(res.status).toBe(status);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    assertMatchesContract(contract, res, 'get', '/api/v1/me');
    return res.body as unknown;
  };
  const me = (cookie: string) => request(app).get('/api/v1/me').set('cookie', cookie);

  it('sin credencial responde 401 en formato RFC 9457', async () => {
    const body = problem(await request(app).get('/api/v1/me'), 401);

    expect(body).toEqual({
      type: 'urn:pos-agil:problem:unauthenticated',
      title: 'No autenticado',
      status: 401,
      detail: 'No autenticado',
    });
  });

  it('con sesión pero sin organización responde 403', async () => {
    const user = await fixtures.createUser('sin-organizacion');

    const body = problem(await me(await signIn(app, user.email)), 403);

    expect(body).toEqual({
      type: 'urn:pos-agil:problem:forbidden',
      title: 'Acción no autorizada',
      status: 403,
      detail: 'Acción no autorizada',
    });
  });

  it('una sesión revocada desde la web ya no entra', async () => {
    const cookie = await signIn(app, alpha.admin.email);
    expect((await me(cookie)).status).toBe(200);

    await fixtures.db.session.deleteMany({ where: { userId: alpha.admin.id } });

    problem(await me(cookie), 401);
  });

  it('cerrar sesión desde la app la revoca', async () => {
    const cookie = await signIn(app, beta.owner.email);

    const out = await request(app)
      .post('/api/auth/sign-out')
      .set({ ...APP_HEADERS, 'x-forwarded-for': nextIp(), cookie })
      .send({});

    expect(out.status).toBe(200);
    assertMatchesContract(contract, out, 'post', '/api/auth/sign-out');
    problem(await me(cookie), 401);
  });

  it('el inicio de sesión responde lo que documenta el contrato', async () => {
    const attempt = (body: Record<string, string>) =>
      request(app)
        .post('/api/auth/sign-in/email')
        .set({ ...APP_HEADERS, 'x-forwarded-for': nextIp() })
        .send(body);

    for (const [status, body] of [
      [200, { email: alpha.owner.email, password: PASSWORD }],
      [400, { email: alpha.owner.email }],
      [401, { email: alpha.owner.email, password: 'otra-clave-123' }],
    ] as const) {
      const res = await attempt(body);
      expect(res.status).toBe(status);
      assertMatchesContract(contract, res, 'post', '/api/auth/sign-in/email');
    }
  });

  it('@pos/api-client entra con la cookie que guarda la app', async () => {
    const cookie = await signIn(app, alpha.owner.email);
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => cookie });

    const me = await unwrap(api.GET('/api/v1/me')).finally(server.close);

    expect(me.organization).toEqual(alpha.organization);
  });

  it('el inicio de sesión audita y repara el vendedor propio, como en la web', async () => {
    const where = { userId: beta.admin.id, organizationId: beta.organization.id };
    await fixtures.db.seller.deleteMany({ where });
    const ip = nextIp();

    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .set({ ...APP_HEADERS, 'x-forwarded-for': ip, 'x-real-ip': '198.51.100.99' })
      .send({ email: beta.admin.email, password: PASSWORD });

    expect(cookieOf(res)).toContain('pos-api.session_token=');
    expect(await fixtures.db.seller.count({ where })).toBe(1);
    const logins = { actorUserId: beta.admin.id, organizationId: beta.organization.id, action: 'LOGIN' as const };
    expect(await fixtures.db.auditLog.count({ where: { ...logins, ipAddress: ip } })).toBe(1);
  });

  describe('GET /api/v1/me/access', () => {
    const access = (cookie?: string) => {
      const req = request(app).get('/api/v1/me/access');
      return cookie ? req.set('cookie', cookie) : req;
    };

    it('un miembro entra al sistema con su rol', async () => {
      for (const [member, role] of [
        [alpha.owner, 'OWNER'],
        [alpha.admin, 'ADMIN'],
      ] as const) {
        const res = await access(await signIn(app, member.email));

        expect(res.status).toBe(200);
        assertMatchesContract(contract, res, 'get', '/api/v1/me/access');
        expect(res.body).toEqual({ state: 'member', role });
      }
    });

    it('quien aún no tiene negocio va al alta', async () => {
      const user = await fixtures.createUser('acceso-sin-negocio');

      const res = await access(await signIn(app, user.email));

      expect(res.status).toBe(200);
      assertMatchesContract(contract, res, 'get', '/api/v1/me/access');
      expect(res.body).toEqual({ state: 'onboarding' });
    });

    it('una membresía suspendida o una organización desactivada quedan bloqueadas con su motivo', async () => {
      const tenant = await fixtures.createTenant('acceso-bloqueado');
      const cookie = await signIn(app, tenant.admin.email);

      await fixtures.db.membership.updateMany({ where: { userId: tenant.admin.id }, data: { status: 'REVOKED' } });
      const suspended = await access(cookie);
      assertMatchesContract(contract, suspended, 'get', '/api/v1/me/access');
      expect(suspended.body).toEqual({ state: 'blocked', reason: 'membresia-suspendida' });

      await fixtures.db.organization.update({ where: { id: tenant.organization.id }, data: { isActive: false } });
      expect((await access(cookie)).body).toEqual({ state: 'blocked', reason: 'organizacion-desactivada' });
    });

    it('sin sesión responde 401 en formato RFC 9457', async () => {
      const res = await access();

      expect(res.status).toBe(401);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      assertMatchesContract(contract, res, 'get', '/api/v1/me/access');
    });
  });
});
