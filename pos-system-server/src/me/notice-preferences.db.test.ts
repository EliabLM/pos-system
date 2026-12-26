import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { runDueNotices } from '../notices/due-notice-job.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { FakeSender } from '../test/fake-sender.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const WEB_URL = 'https://pos.ejemplo.test';
const PATH = '/api/v1/me/notice-preferences';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);

describe('Interruptor del aviso de vencimientos en Mi perfil', () => {
  const mail = new FakeSender(1);
  const app = createApp({ emailSender: mail, webUrl: WEB_URL });
  const appWithoutMail = createApp({ emailSender: null, webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  const logger = pino({ level: 'silent' }, new Writable({ write: (_chunk, _encoding, done) => done() }));
  let contract: OpenApiDocument;
  let alpha: Tenant;
  let beta: Tenant;
  let partner: Member;
  let numbers = 0;

  const get = async (member: Member, target = app) =>
    request(target).get(PATH).set('cookie', await signIn(target, member.email));
  const patch = async (member: Member, body: unknown) =>
    request(app).patch(PATH).set('cookie', await signIn(app, member.email)).send(body as object);
  const run = (sender: FakeSender, now: Date) => runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now });

  const verify = (member: Member) => db.user.update({ where: { id: member.id }, data: { emailVerified: true, emailVerifiedAt: at('2026-12-01') } });

  const debt = async (tenant: Tenant) => {
    numbers += 1;
    const supplier = await db.supplier.create({
      data: { organizationId: tenant.organization.id, name: 'Distribuidora La Sabana', taxId: `NIT-812-${numbers}` },
    });
    await db.purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId: supplier.id,
        purchaseNumber: `COMP-812${String(numbers).padStart(2, '0')}`,
        total: 1_200_000,
        status: 'RECEIVED',
        kind: 'PURCHASE',
        paymentsTracked: true,
        planFrequency: 'WEEKLY',
        planInstallment: 600_000,
        planFirstDate: new Date('2027-01-04T00:00:00.000Z'),
        receivedDate: new Date('2026-12-20T00:00:00.000Z'),
      },
    });
  };

  const auditOf = (tenant: Tenant) =>
    db.auditLog.findMany({
      where: { organizationId: tenant.organization.id, metadata: { path: ['event'], equals: 'notice_preference.updated' } },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('812-alfa');
    beta = await fixtures.createTenant('812-beta');
    partner = await fixtures.createUser('812-socio');
    await db.membership.create({ data: { userId: partner.id, organizationId: alpha.organization.id, role: 'OWNER' } });
  });
  afterAll(() => fixtures.cleanUp());

  it('viene encendido para el propietario, también para uno que ya existía, con su correo y si POS envía correos', async () => {
    const res = await get(alpha.owner);
    expect(res.status).toBe(200);
    assertMatchesContract(contract, res, 'get', PATH);
    expect(res.body).toEqual({ dueNoticeEnabled: true, email: alpha.owner.email, available: true });
  });

  it('sin llave de Resend responde que no está disponible, para que la sección no aparezca', async () => {
    const res = await get(alpha.owner, appWithoutMail);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dueNoticeEnabled: true, email: alpha.owner.email, available: false });
  });

  it('el administrador recibe 403 al leer y al cambiar, y quien no ha entrado 401', async () => {
    expect((await get(alpha.admin)).status).toBe(403);
    const changed = await patch(alpha.admin, { dueNoticeEnabled: false });
    expect(changed.status).toBe(403);
    expect(changed.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect((await request(app).get(PATH)).status).toBe(401);
    expect((await request(app).patch(PATH).send({ dueNoticeEnabled: false })).status).toBe(401);
    const membership = await db.membership.findFirstOrThrow({ where: { userId: alpha.admin.id } });
    expect(membership.dueNoticeEnabled).toBe(true);
    expect(await auditOf(alpha)).toHaveLength(0);
  });

  it('un cuerpo que no es booleano o trae otros campos se rechaza', async () => {
    for (const body of [{}, { dueNoticeEnabled: 'no' }, { dueNoticeEnabled: false, role: 'ADMIN' }]) {
      const res = await patch(alpha.owner, body);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
  });

  it('apagar y encender cambia solo el del propio propietario, ni el de otro del mismo negocio ni el de otro negocio', async () => {
    const off = await patch(alpha.owner, { dueNoticeEnabled: false });
    expect(off.status).toBe(200);
    assertMatchesContract(contract, off, 'patch', PATH);
    expect(off.body).toEqual({ dueNoticeEnabled: false, email: alpha.owner.email, available: true });

    expect((await get(alpha.owner)).body).toMatchObject({ dueNoticeEnabled: false });
    expect((await get(partner)).body).toMatchObject({ dueNoticeEnabled: true });
    expect((await get(beta.owner)).body).toMatchObject({ dueNoticeEnabled: true });

    const on = await patch(alpha.owner, { dueNoticeEnabled: true });
    expect(on.body).toEqual({ dueNoticeEnabled: true, email: alpha.owner.email, available: true });
    expect((await get(alpha.owner)).body).toMatchObject({ dueNoticeEnabled: true });
  });

  it('cada cambio queda en la Bitácora con quien lo hizo y el canal, y guardar sin cambios no deja registro', async () => {
    const before = (await auditOf(alpha)).length;
    expect(before).toBe(2);
    expect((await patch(alpha.owner, { dueNoticeEnabled: true })).status).toBe(200);
    expect(await auditOf(alpha)).toHaveLength(before);

    await patch(alpha.owner, { dueNoticeEnabled: false });
    const rows = await auditOf(alpha);
    expect(rows.map((row) => [row.oldValues, row.newValues])).toEqual([
      [{ dueNoticeEnabled: true }, { dueNoticeEnabled: false }],
      [{ dueNoticeEnabled: false }, { dueNoticeEnabled: true }],
      [{ dueNoticeEnabled: true }, { dueNoticeEnabled: false }],
    ]);
    expect(rows.every((row) => row.actorUserId === alpha.owner.id && row.theme === 'USERS' && row.action === 'UPDATE')).toBe(true);
    expect(rows[0]!.metadata).toMatchObject({ event: 'notice_preference.updated' });
    expect(await auditOf(beta)).toHaveLength(0);
    await patch(alpha.owner, { dueNoticeEnabled: true });
  });

  describe('lo que pasa con el correo', () => {
    it('apagado no sale ni el aviso ni la confirmación, y al encenderlo vuelven la siguiente mañana que toque', async () => {
      const tenant = await fixtures.createTenant('812-correo');
      await debt(tenant);
      const [confirmed, unconfirmed] = [tenant.owner, await fixtures.createUser('812-sin-confirmar')];
      await db.membership.create({ data: { userId: unconfirmed.id, organizationId: tenant.organization.id, role: 'OWNER' } });
      await verify(confirmed);
      await db.membership.updateMany({ where: { organizationId: tenant.organization.id, role: 'OWNER' }, data: { dueNoticeEnabled: false } });

      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));
      await run(sender, at('2027-01-04'));
      expect(sender.outbox).toHaveLength(0);
      expect(await db.noticeDelivery.count({ where: { organizationId: tenant.organization.id } })).toBe(0);

      await db.membership.updateMany({ where: { organizationId: tenant.organization.id, role: 'OWNER' }, data: { dueNoticeEnabled: true } });
      await run(sender, at('2027-01-05'));
      expect(sender.to(confirmed.email).map((message) => message.subject)).toEqual([
        `${tenant.organization.name}: 2 cuotas por pagar a proveedores`,
      ]);
      expect(sender.to(unconfirmed.email).map((message) => message.subject)).toEqual([
        `Confirme su correo para el aviso de vencimientos de ${tenant.organization.name}`,
      ]);
    });

    it('apagar el propio no apaga el aviso del otro propietario del negocio', async () => {
      const tenant = await fixtures.createTenant('812-dos-propietarios');
      await debt(tenant);
      const other = await fixtures.createUser('812-otro-propietario');
      await db.membership.create({ data: { userId: other.id, organizationId: tenant.organization.id, role: 'OWNER' } });
      await verify(tenant.owner);
      await verify(other);

      expect((await patch(tenant.owner, { dueNoticeEnabled: false })).status).toBe(200);
      const sender = new FakeSender();
      await run(sender, at('2027-01-04'));
      expect(sender.to(tenant.owner.email)).toHaveLength(0);
      expect(sender.to(other.email)).toHaveLength(1);
    });
  });
});
