import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { noticeUnsubscribeToken } from '@pos/core/notice-unsubscribe';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { FakeSender } from '../test/fake-sender.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const PATH = '/api/v1/notice-unsubscribe';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);

describe('Apagar el aviso de vencimientos desde el correo', () => {
  const app = createApp({ emailSender: new FakeSender(1), webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  const logger = pino({ level: 'silent' }, new Writable({ write: (_chunk, _encoding, done) => done() }));
  let contract: OpenApiDocument;
  let alpha: Tenant;
  let beta: Tenant;
  let partner: Member;
  let numbers = 0;

  const run = (sender: FakeSender, now: Date) => runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now });
  const verify = (member: Member) => db.user.update({ where: { id: member.id }, data: { emailVerified: true, emailVerifiedAt: new Date('2026-12-01T12:00:00.000Z') } });

  const debt = async (tenant: Tenant) => {
    numbers += 1;
    const supplier = await db.supplier.create({
      data: { organizationId: tenant.organization.id, name: 'Distribuidora La Sabana', taxId: `NIT-813-${numbers}` },
    });
    await db.purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId: supplier.id,
        purchaseNumber: `COMP-813${String(numbers).padStart(2, '0')}`,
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

  const enabledOf = async (member: Member, tenant: Tenant) =>
    (await db.membership.findFirstOrThrow({ where: { userId: member.id, organizationId: tenant.organization.id } })).dueNoticeEnabled;

  const auditOf = (tenant: Tenant) =>
    db.auditLog.findMany({
      where: { organizationId: tenant.organization.id, metadata: { path: ['event'], equals: 'notice_preference.updated' } },
      orderBy: { createdAt: 'asc' },
    });

  const linkIn = (text: string) => {
    const match = /Dejar de recibir este aviso: (\S+)/.exec(text);
    return new URL(match![1]!);
  };

  const sentTo = async (member: Member, day = '2027-01-04') => {
    const sender = new FakeSender();
    await run(sender, at(day));
    const message = sender.to(member.email)[0];
    expect(message, `correo para ${member.email}`).toBeDefined();
    return message!;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('813-alfa');
    beta = await fixtures.createTenant('813-beta');
    partner = await fixtures.createUser('813-socio');
    await db.membership.create({ data: { userId: partner.id, organizationId: alpha.organization.id, role: 'OWNER' } });
    for (const member of [alpha.owner, partner, beta.owner]) await verify(member);
    await debt(alpha);
    await debt(beta);
  });
  afterAll(() => fixtures.cleanUp());

  describe('el correo', () => {
    it('lleva el enlace a la página y las cabeceras de baja con un clic, y los dos funcionan', async () => {
      const message = await sentTo(alpha.owner);
      const page = linkIn(message.text);
      expect(page.origin + page.pathname).toBe(`${WEB_URL}/avisos/apagar`);
      const token = page.searchParams.get('token')!;
      expect(message.html).toContain(`href="${page.toString()}"`);

      const unsubscribe = message.headers?.['List-Unsubscribe'];
      expect(unsubscribe).toBe(`<${WEB_URL}/api/v1/notice-unsubscribe?token=${encodeURIComponent(token)}>`);
      expect(message.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

      const oneClick = new URL(unsubscribe!.slice(1, -1));
      const res = await request(app)
        .post(oneClick.pathname + oneClick.search)
        .type('form')
        .send({ 'List-Unsubscribe': 'One-Click' });
      expect(res.status).toBe(200);
      expect(await enabledOf(alpha.owner, alpha)).toBe(false);
      await db.membership.updateMany({ where: { userId: alpha.owner.id }, data: { dueNoticeEnabled: true } });
      await db.auditLog.deleteMany({ where: { organizationId: alpha.organization.id } });
    });

    it('cada propietario recibe un enlace distinto, el suyo, y el de otro negocio también', async () => {
      const sender = new FakeSender();
      await run(sender, at('2027-01-05'));
      const links = [alpha.owner, partner, beta.owner].map((member) => linkIn(sender.to(member.email)[0]!.text).searchParams.get('token'));
      expect(new Set(links).size).toBe(3);
      expect(links[0]).toBe(noticeUnsubscribeToken(alpha.owner.id, alpha.organization.id));
    });

    it('el correo de confirmar el correo no lleva el enlace de baja: se ignora y no llega nada más', async () => {
      const tenant = await fixtures.createTenant('813-sin-confirmar');
      await debt(tenant);
      const sender = new FakeSender();
      await run(sender, at('2027-01-04'));
      const message = sender.to(tenant.owner.email)[0]!;
      expect(message.subject).toMatch(/^Confirme su correo/);
      expect(message.headers).toBeUndefined();
    });
  });

  describe('la página', () => {
    const token = () => noticeUnsubscribeToken(alpha.owner.id, alpha.organization.id);

    it('abrir el enlace dice de qué negocio es y no apaga nada', async () => {
      const res = await request(app).get(PATH).query({ token: token() });
      expect(res.status).toBe(200);
      assertMatchesContract(contract, res, 'get', PATH);
      expect(res.body).toEqual({ organizationName: alpha.organization.name });
      expect(res.headers['cache-control']).toBe('no-store');
      expect(await enabledOf(alpha.owner, alpha)).toBe(true);
      expect(await auditOf(alpha)).toHaveLength(0);
    });

    it('el botón apaga solo el aviso de esa persona en ese negocio y queda en la Bitácora a su nombre', async () => {
      const res = await request(app).post(PATH).send({ token: token() });
      expect(res.status).toBe(200);
      assertMatchesContract(contract, res, 'post', PATH);
      expect(res.body).toEqual({ organizationName: alpha.organization.name });

      expect(await enabledOf(alpha.owner, alpha)).toBe(false);
      expect(await enabledOf(partner, alpha)).toBe(true);
      expect(await enabledOf(beta.owner, beta)).toBe(true);

      const rows = await auditOf(alpha);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actorUserId: alpha.owner.id, theme: 'USERS', action: 'UPDATE' });
      expect([rows[0]!.oldValues, rows[0]!.newValues]).toEqual([{ dueNoticeEnabled: true }, { dueNoticeEnabled: false }]);
      expect(await auditOf(beta)).toHaveLength(0);
    });

    it('se ve en Mi perfil', async () => {
      const res = await request(app).get('/api/v1/me/notice-preferences').set('cookie', await signIn(app, alpha.owner.email));
      expect(res.body).toMatchObject({ dueNoticeEnabled: false });
    });

    it('pulsarlo otra vez dice lo mismo y no deja otro registro', async () => {
      const res = await request(app).post(PATH).send({ token: token() });
      expect(res.status).toBe(200);
      expect(await auditOf(alpha)).toHaveLength(1);
    });

    it('el aviso ya no le llega a esa persona y sigue llegando a las demás', async () => {
      const sender = new FakeSender();
      await run(sender, at('2027-01-08'));
      expect(sender.to(alpha.owner.email)).toHaveLength(0);
      expect(sender.to(partner.email)).toHaveLength(1);
      expect(sender.to(beta.owner.email)).toHaveLength(1);
    });

    it('puede volver a encenderlo en Mi perfil', async () => {
      const cookie = await signIn(app, alpha.owner.email);
      const res = await request(app).patch('/api/v1/me/notice-preferences').set('cookie', cookie).send({ dueNoticeEnabled: true });
      expect(res.body).toMatchObject({ dueNoticeEnabled: true });
      expect(await auditOf(alpha)).toHaveLength(2);
    });

    it('el token también sirve en la dirección de la baja con un clic y el cuerpo de un formulario no lo cambia', async () => {
      const res = await request(app).post(`${PATH}?token=${encodeURIComponent(token())}`).type('form').send({ 'List-Unsubscribe': 'One-Click' });
      expect(res.status).toBe(200);
      expect(await enabledOf(alpha.owner, alpha)).toBe(false);
      await db.membership.updateMany({ where: { userId: alpha.owner.id, organizationId: alpha.organization.id }, data: { dueNoticeEnabled: true } });
    });
  });

  describe('un enlace alterado o que no sirve se rechaza sin decir de quién es', () => {
    const valid = () => noticeUnsubscribeToken(alpha.owner.id, alpha.organization.id);
    const flip = (value: string) => `${value.slice(0, -1)}${value.endsWith('A') ? 'B' : 'A'}`;

    const bad = () => {
      const [user, organization, sig] = valid().split('.') as [string, string, string];
      return {
        'firma alterada': `${user}.${organization}.${flip(sig)}`,
        'otro negocio con la firma de este': `${user}.${beta.organization.id}.${sig}`,
        'otra persona con la firma de este': `${beta.owner.id}.${organization}.${sig}`,
        'sin firma': `${user}.${organization}`,
        basura: 'abc',
        vacío: '',
        'firma de otra persona': noticeUnsubscribeToken(beta.owner.id, alpha.organization.id),
      };
    };

    it('leer y apagar responden 404 sin nombre de negocio, de persona ni correo, y no cambian nada', async () => {
      for (const [label, token] of Object.entries(bad())) {
        const read = await request(app).get(PATH).query({ token });
        const write = await request(app).post(PATH).send({ token });
        for (const res of [read, write]) {
          expect(res.status, label).toBe(404);
          expect(res.headers['content-type'], label).toMatch(/^application\/problem\+json/);
          const body = JSON.stringify(res.body);
          for (const secret of [alpha.organization.name, beta.organization.name, alpha.owner.email, alpha.owner.name, alpha.organization.id, alpha.owner.id]) {
            expect(body, label).not.toContain(secret);
          }
        }
      }
      expect(await enabledOf(alpha.owner, alpha)).toBe(true);
      expect(await enabledOf(beta.owner, beta)).toBe(true);
      expect(await auditOf(beta)).toHaveLength(0);
    });

    it('sin token también se rechaza', async () => {
      expect((await request(app).get(PATH)).status).toBe(404);
      expect((await request(app).post(PATH).send({})).status).toBe(404);
      expect((await request(app).post(PATH)).status).toBe(404);
    });

    it('el enlace de un administrador, de un propietario retirado o de un negocio desactivado no sirve', async () => {
      const admin = noticeUnsubscribeToken(alpha.admin.id, alpha.organization.id);
      expect((await request(app).post(PATH).send({ token: admin })).status).toBe(404);
      expect(await enabledOf(alpha.admin, alpha)).toBe(true);

      const former = await fixtures.createUser('813-retirado');
      await db.membership.create({ data: { userId: former.id, organizationId: alpha.organization.id, role: 'OWNER', status: 'REVOKED' } });
      expect((await request(app).post(PATH).send({ token: noticeUnsubscribeToken(former.id, alpha.organization.id) })).status).toBe(404);
      expect(await enabledOf(former, alpha)).toBe(true);

      const off = await fixtures.createTenant('813-desactivado');
      await db.organization.update({ where: { id: off.organization.id }, data: { isActive: false } });
      expect((await request(app).get(PATH).query({ token: noticeUnsubscribeToken(off.owner.id, off.organization.id) })).status).toBe(404);
    });
  });

  it('no pide sesión ni Idempotency-Key, y el contrato lo dice', () => {
    const operation = (method: 'get' | 'post') => (contract.paths[PATH] as Record<string, { security?: unknown; parameters?: { name: string }[] }>)[method]!;
    for (const method of ['get', 'post'] as const) {
      expect(operation(method).security).toEqual([]);
      expect((operation(method).parameters ?? []).map((parameter) => parameter.name)).not.toContain('Idempotency-Key');
    }
  });
});
