import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { SUSPENDED_MEMBERSHIP_MESSAGE } from '@pos/core/auth';
import { createApp } from '../app.js';
import { APP_HEADERS, PASSWORD, cookieOf, createTenantFixtures, nextIp, type Member, type Tenant } from '../test/fixtures.js';

const WEB_URL = 'https://pos.canal.test';
const WEB_HEADERS = { origin: WEB_URL };

describe('el canal de la sesión se decide al iniciar sesión (#669)', { timeout: 60_000 }, () => {
  const app = createApp({ webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let tenant: Tenant;

  beforeAll(async () => {
    tenant = await fixtures.createTenant('canal');
  });
  afterAll(() => fixtures.cleanUp());

  const signInFrom = (headers: Record<string, string>, email: string, ip = nextIp(), extra: object = {}) =>
    request(app)
      .post('/api/auth/sign-in/email')
      .set({ ...headers, 'x-forwarded-for': ip })
      .send({ email, password: PASSWORD, ...extra });

  const channelOfSession = async (member: Member) =>
    (await db.session.findFirstOrThrow({ where: { userId: member.id }, orderBy: { createdAt: 'desc' } })).channel;

  const eventsAt = (ip: string) =>
    db.auditLog.findMany({
      where: { ipAddress: ip },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { action: true, metadata: true, ipAddress: true },
    });

  const eventOf = async (userId: string, event: string) =>
    db.auditLog.findFirst({
      where: { actorUserId: userId, metadata: { path: ['event'], equals: event } },
      orderBy: { sequence: 'desc' },
      select: { metadata: true, ipAddress: true },
    });

  it('una sesión iniciada desde la web queda como Web, con la IP real en la sesión y en la Bitácora', async () => {
    const ip = nextIp();

    const res = await signInFrom(WEB_HEADERS, tenant.owner.email, ip);

    expect(res.status).toBe(200);
    expect(cookieOf(res)).toContain('pos-api.session_token=');
    const session = await db.session.findFirstOrThrow({
      where: { userId: tenant.owner.id },
      orderBy: { createdAt: 'desc' },
    });
    expect({ channel: session.channel, ipAddress: session.ipAddress }).toEqual({ channel: 'WEB', ipAddress: ip });
    expect(await eventsAt(ip)).toEqual([
      { action: 'LOGIN', metadata: { event: 'auth.login', channel: 'WEB' }, ipAddress: ip },
    ]);
  });

  it('una sesión iniciada desde la app queda como App', async () => {
    const ip = nextIp();

    expect((await signInFrom(APP_HEADERS, tenant.admin.email, ip)).status).toBe(200);

    expect(await channelOfSession(tenant.admin)).toBe('APP');
    expect(await eventsAt(ip)).toEqual([
      { action: 'LOGIN', metadata: { event: 'auth.login', channel: 'APP' }, ipAddress: ip },
    ]);
  });

  it('ninguna cabecera ni campo de una petición cambia el canal de la sesión', async () => {
    const res = await signInFrom(APP_HEADERS, tenant.owner.email, nextIp(), { channel: 'WEB' });
    expect(res.status).toBe(200);
    expect(await channelOfSession(tenant.owner)).toBe('APP');
    const cookie = cookieOf(res);

    const created = await request(app)
      .post('/api/v1/categories')
      .set({ cookie, origin: WEB_URL, 'x-channel': 'WEB', 'x-forwarded-for': nextIp() })
      .send({ name: 'Categoría del canal' });

    expect(created.status).toBe(201);
    const audit = await db.auditLog.findFirstOrThrow({ where: { targetId: created.body.id } });
    expect(audit.metadata).toMatchObject({ event: 'category.created', channel: 'APP' });

    const out = await request(app)
      .post('/api/auth/sign-out')
      .set({ cookie, origin: WEB_URL, 'x-forwarded-for': nextIp() })
      .send({});
    expect(out.status).toBe(200);
    expect((await eventOf(tenant.owner.id, 'auth.logout'))?.metadata).toEqual({ event: 'auth.logout', channel: 'APP' });
  });

  it('cerrar sesión en la web la revoca y la Bitácora la registra como Web', async () => {
    const ip = nextIp();
    const cookie = cookieOf(await signInFrom(WEB_HEADERS, tenant.admin.email, ip));

    const out = await request(app)
      .post('/api/auth/sign-out')
      .set({ cookie, ...WEB_HEADERS, 'x-forwarded-for': nextIp() })
      .send({});

    expect(out.status).toBe(200);
    expect(await eventOf(tenant.admin.id, 'auth.logout')).toEqual({
      metadata: { event: 'auth.logout', channel: 'WEB' },
      ipAddress: ip,
    });
    expect((await request(app).get('/api/v1/me').set('cookie', cookie)).status).toBe(401);
  });

  it('los intentos fallidos desde la web quedan como Web con la IP real', async () => {
    const ip = nextIp();

    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .set({ ...WEB_HEADERS, 'x-forwarded-for': ip })
      .send({ email: tenant.admin.email, password: 'otra-clave-123' });

    expect(res.status).toBe(401);
    expect(await eventsAt(ip)).toEqual([
      { action: 'LOGIN_FAILED', metadata: { event: 'auth.login_failed', channel: 'WEB' }, ipAddress: ip },
    ]);
  });

  it('al iniciar sesión en la web se repara el vendedor propio, registrado como Web', async () => {
    const where = { userId: tenant.admin.id, organizationId: tenant.organization.id };
    await db.seller.deleteMany({ where });

    expect((await signInFrom(WEB_HEADERS, tenant.admin.email)).status).toBe(200);

    const seller = await db.seller.findFirstOrThrow({ where });
    const audit = await db.auditLog.findFirstOrThrow({ where: { targetId: seller.id } });
    expect(audit.metadata).toMatchObject({ event: 'seller.created', channel: 'WEB' });
  });

  describe('quien no puede entrar recibe el mismo mensaje desde la web', () => {
    const denied = async (message: string) => {
      const res = await signInFrom(WEB_HEADERS, tenant.admin.email);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ message });
    };

    it('usuario desactivado', async () => {
      await db.user.update({ where: { id: tenant.admin.id }, data: { isActive: false } });
      try {
        await denied('Su cuenta ha sido desactivada. Por favor contacte a soporte');
      } finally {
        await db.user.update({ where: { id: tenant.admin.id }, data: { isActive: true } });
      }
    });

    it('membresía suspendida', async () => {
      await db.membership.updateMany({ where: { userId: tenant.admin.id }, data: { status: 'REVOKED' } });
      try {
        await denied(SUSPENDED_MEMBERSHIP_MESSAGE);
      } finally {
        await db.membership.updateMany({ where: { userId: tenant.admin.id }, data: { status: 'ACTIVE' } });
      }
    });

    it('organización desactivada', async () => {
      await db.organization.update({ where: { id: tenant.organization.id }, data: { isActive: false } });
      try {
        await denied('Su organización ha sido desactivada. Por favor contacte a soporte');
      } finally {
        await db.organization.update({ where: { id: tenant.organization.id }, data: { isActive: true } });
      }
    });

    it('con una clave incorrecta no dice nada de la cuenta: 401 y el mensaje genérico', async () => {
      await db.user.update({ where: { id: tenant.admin.id }, data: { isActive: false } });
      await db.membership.updateMany({ where: { userId: tenant.admin.id }, data: { status: 'REVOKED' } });
      try {
        const res = await request(app)
          .post('/api/auth/sign-in/email')
          .set({ ...WEB_HEADERS, 'x-forwarded-for': nextIp() })
          .send({ email: tenant.admin.email, password: 'otra-clave-123' });

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' });
      } finally {
        await db.user.update({ where: { id: tenant.admin.id }, data: { isActive: true } });
        await db.membership.updateMany({ where: { userId: tenant.admin.id }, data: { status: 'ACTIVE' } });
      }
    });

    it('tienda desactivada', async () => {
      await db.store.update({ where: { id: tenant.store.id }, data: { isActive: false } });
      try {
        await denied('Su tienda ha sido desactivada. Por favor contacte al propietario');
      } finally {
        await db.store.update({ where: { id: tenant.store.id }, data: { isActive: true } });
      }
    });
  });

  it('la invitación aceptada desde la web queda en la Bitácora como Web', async () => {
    const owner = cookieOf(await signInFrom(WEB_HEADERS, tenant.owner.email));
    const person = await fixtures.createUser('canal-invitado');
    const invited = await request(app)
      .post('/api/v1/invitations')
      .set({ cookie: owner, 'x-forwarded-for': nextIp() })
      .send({ email: person.email, storeId: tenant.store.id });
    expect(invited.status).toBe(201);

    const cookie = cookieOf(await signInFrom(WEB_HEADERS, person.email));
    const accepted = await request(app)
      .post('/api/auth/organization/accept-invitation')
      .set({ cookie, ...WEB_HEADERS, 'x-forwarded-for': nextIp() })
      .send({ invitationId: invited.body.id });

    expect(accepted.status).toBe(200);
    expect((await eventOf(person.id, 'invitation.accepted'))?.metadata).toEqual({
      event: 'invitation.accepted',
      channel: 'WEB',
    });
  });
});
