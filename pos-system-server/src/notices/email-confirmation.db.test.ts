import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { issueEmailConfirmation } from '@pos/core/email-confirmation';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { FakeSender } from '../test/fake-sender.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => new Date(Date.parse(`${from}T00:00:00.000Z`) + index * 86_400_000).toISOString().slice(0, 10));

const tokenIn = (text: string) => {
  const match = /confirmar-correo\?token=([\w.-]+)/.exec(text);
  if (!match) throw new Error('el correo no trae el enlace de confirmación');
  return match[1]!;
};

describe('Confirmar el correo antes de recibir avisos', () => {
  const mail = new FakeSender(1);
  const app = createApp({ emailSender: mail, webUrl: WEB_URL });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  const logLines: string[] = [];
  const logger = pino(
    { level: 'info' },
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString());
        done();
      },
    }),
  );
  let contract: OpenApiDocument;
  let numbers = 0;
  let nits = 0;

  const run = (sender: FakeSender, now: Date) => runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now });

  const runWithClock = async (sender: FakeSender, now: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    try {
      return await run(sender, now);
    } finally {
      vi.useRealTimers();
    }
  };

  const verifyEmail = (token: string) => request(app).get('/api/auth/verify-email').query({ token });

  const reference = { total: 1_200_000, plan: { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2027-01-04' } };

  const debt = async (tenant: Tenant, plan: { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string }, total: number) => {
    numbers += 1;
    const supplier = await db.supplier.create({
      data: { organizationId: tenant.organization.id, name: 'Distribuidora La Sabana', taxId: `NIT-811-${++nits}` },
    });
    await db.purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId: supplier.id,
        purchaseNumber: `COMP-811${String(numbers).padStart(2, '0')}`,
        total,
        status: 'RECEIVED',
        kind: 'PURCHASE',
        paymentsTracked: true,
        planFrequency: plan.frequency,
        planInstallment: plan.installment,
        planFirstDate: asDate(plan.firstDate),
        receivedDate: asDate('2026-12-20'),
      },
    });
  };

  const deliveriesOf = (tenant: Tenant) =>
    db.noticeDelivery.findMany({ where: { organizationId: tenant.organization.id }, orderBy: [{ day: 'asc' }, { kind: 'asc' }] });

  const confirmAt = async (member: Member, when: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(when);
    try {
      const token = await issueEmailConfirmation({ userId: member.id, email: member.email, nonce: `prueba-${member.id}` }, when);
      const res = await verifyEmail(token);
      expect(res.status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  };

  const status = async (member: Member) => {
    const res = await request(app).get('/api/v1/me/email-confirmation').set('cookie', await signIn(app, member.email));
    assertMatchesContract(contract, res, 'get', '/api/v1/me/email-confirmation');
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('el correo Confirme su correo', () => {
    it('sale una única vez, el día del primer aviso, sin cifras, y el propietario que no lo abre no recibe nada más', async () => {
      const tenant = await fixtures.createTenant('confirmar-una-vez');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      for (const day of days('2026-12-28', 22)) {
        await run(sender, at(day));
        await run(sender, at(day, '10:30'));
      }
      const sent = sender.to(tenant.owner.email);
      expect(sent).toHaveLength(1);
      const [message] = sent;
      expect(message!.subject).toBe(`Confirme su correo para el aviso de vencimientos de ${tenant.organization.name}`);
      expect(message!.text).toContain(`Confirmar mi correo: ${WEB_URL}/confirmar-correo?token=`);
      expect(message!.text).toContain('El enlace dura 7 días. Puede seguir entrando a POS aunque no lo confirme.');
      for (const version of [message!.subject, message!.text, message!.html]) {
        expect(version).not.toMatch(/\$|600\.000|Distribuidora/);
      }
      const rows = await deliveriesOf(tenant);
      expect(rows.map((row) => [row.day.toISOString().slice(0, 10), row.kind, row.status, row.attempts])).toEqual([
        ['2027-01-01', 'EMAIL_CONFIRMATION', 'SENT', 1],
      ]);
      expect(message!.idempotencyKey).toBe(`notice-delivery/${rows[0]!.id}`);
    });

    it('si no salió en toda la mañana, sale el siguiente día con aviso', async () => {
      const tenant = await fixtures.createTenant('confirmar-reintento');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      sender.failFor(tenant.owner.email, 1000);
      await run(sender, at('2027-01-01'));
      sender.failFor(tenant.owner.email, 0);
      for (const day of ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']) await run(sender, at(day));
      expect(sender.to(tenant.owner.email)).toHaveLength(1);
      expect((await deliveriesOf(tenant)).map((row) => [row.day.toISOString().slice(0, 10), row.status])).toEqual([
        ['2027-01-01', 'FAILED'],
        ['2027-01-04', 'SENT'],
      ]);
    });

    it('un reintento de la tarea reenvía el mismo correo, aunque el primero sí hubiera salido', async () => {
      const tenant = await fixtures.createTenant('confirmar-misma-clave');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      sender.loseAnswerFor(tenant.owner.email, 1);
      await runWithClock(sender, at('2027-01-01'));
      await runWithClock(sender, at('2027-01-01', '07:05'));
      const tries = sender.triesFor(tenant.owner.email);
      expect(tries).toHaveLength(2);
      expect(new Set(tries.map((message) => message.idempotencyKey)).size).toBe(1);
      expect(tries[1]!.text).toBe(tries[0]!.text);
      expect(sender.to(tenant.owner.email)).toHaveLength(1);
      expect((await deliveriesOf(tenant)).map((row) => [row.kind, row.status])).toEqual([['EMAIL_CONFIRMATION', 'SENT']]);
      expect((await verifyEmail(tokenIn(tries[0]!.text))).status).toBe(200);
    });

    it('si el propietario cambia el correo, la confirmación sale a la dirección nueva y el enlace anterior ya no sirve', async () => {
      const tenant = await fixtures.createTenant('confirmar-cambia-correo');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));
      const oldLink = tokenIn(sender.to(tenant.owner.email)[0]!.text);
      const newEmail = `nuevo-${tenant.owner.email}`;
      const changed = await request(app)
        .patch(`/api/v1/users/${tenant.owner.id}`)
        .set('cookie', await signIn(app, tenant.owner.email))
        .send({ email: newEmail });
      expect(changed.status).toBe(200);
      const moved = { ...tenant.owner, email: newEmail };
      expect((await status(moved)).body).toEqual({ email: newEmail, verified: false, sent: false, available: true, needsConfirmation: false, stoppedBy: null });

      await run(sender, at('2027-01-04'));
      const sent = sender.to(newEmail);
      expect(sent).toHaveLength(1);
      expect((await verifyEmail(oldLink)).status).toBe(401);
      expect((await verifyEmail(tokenIn(sent[0]!.text))).status).toBe(200);
      expect((await db.user.findUniqueOrThrow({ where: { id: tenant.owner.id } })).emailVerified).toBe(true);
    });
  });

  describe('el enlace', () => {
    it('confirma el correo, deja su registro en la Bitácora y no inicia sesión', async () => {
      const tenant = await fixtures.createTenant('confirmar-enlace');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));
      const res = await verifyEmail(tokenIn(sender.to(tenant.owner.email)[0]!.text));
      expect(res.status).toBe(200);
      expect(res.headers['set-cookie']).toBeUndefined();
      const user = await db.user.findUniqueOrThrow({ where: { id: tenant.owner.id } });
      expect(user.emailVerified).toBe(true);
      expect(user.emailVerifiedAt).toBeInstanceOf(Date);
      const logs = await db.auditLog.findMany({ where: { targetId: tenant.owner.id, targetType: 'user' } });
      expect(logs.map((log) => [log.action, log.organizationId, (log.metadata as { event?: string }).event])).toEqual([
        ['EMAIL_VERIFIED', tenant.organization.id, 'user.email_verified'],
      ]);
      expect((await verifyEmail(tokenIn(sender.to(tenant.owner.email)[0]!.text))).status).toBe(200);
    });

    it('dura 7 días', async () => {
      const tenant = await fixtures.createTenant('confirmar-vence');
      const second = await fixtures.createUser('confirmar-vence-socio');
      await db.membership.create({ data: { userId: second.id, organizationId: tenant.organization.id, role: 'OWNER' } });
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(at('2027-01-01', '07:00'));
      const fresh = await issueEmailConfirmation({ userId: tenant.owner.id, email: tenant.owner.email, nonce: 'vence-1' });
      const old = await issueEmailConfirmation({ userId: second.id, email: second.email, nonce: 'vence-2' });
      vi.setSystemTime(at('2027-01-08', '06:59'));
      expect((await verifyEmail(fresh)).status).toBe(200);
      vi.setSystemTime(at('2027-01-08', '07:01'));
      const expired = await verifyEmail(old);
      expect(expired.status).toBe(401);
      expect(expired.body).toMatchObject({ code: 'TOKEN_EXPIRED' });
      expect((await db.user.findUniqueOrThrow({ where: { id: second.id } })).emailVerified).toBe(false);
    });

    it('un usuario borrado que tuvo el mismo correo no le quita el enlace al propietario', async () => {
      const tenant = await fixtures.createTenant('confirmar-correo-reusado');
      const gone = await fixtures.createUser('confirmar-correo-reusado-borrado');
      await db.user.update({ where: { id: gone.id }, data: { isDeleted: true, deletedAt: new Date() } });
      await db.user.update({ where: { id: tenant.owner.id }, data: { email: gone.email } });
      const token = await issueEmailConfirmation({ userId: tenant.owner.id, email: gone.email, nonce: 'reusado' });
      expect((await verifyEmail(token)).status).toBe(200);
      expect((await db.user.findUniqueOrThrow({ where: { id: tenant.owner.id } })).emailVerified).toBe(true);
      expect((await db.user.findUniqueOrThrow({ where: { id: gone.id } })).emailVerified).toBe(false);
    });

    it('un enlace alterado, de otra persona o reemplazado por uno nuevo no sirve', async () => {
      const tenant = await fixtures.createTenant('confirmar-no-sirve');
      const first = await issueEmailConfirmation({ userId: tenant.owner.id, email: tenant.owner.email, nonce: 'primero' });
      const latest = await issueEmailConfirmation({ userId: tenant.owner.id, email: tenant.owner.email, nonce: 'segundo' });
      const [header, , signature] = latest.split('.');
      const forged = `${header}.${Buffer.from(JSON.stringify({ email: tenant.admin.email, userId: tenant.admin.id, nonce: 'segundo' })).toString('base64url')}.${signature}`;

      for (const token of ['no-es-un-enlace', forged, first]) {
        const res = await verifyEmail(token);
        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ code: 'INVALID_TOKEN' });
      }
      expect((await db.user.findUniqueOrThrow({ where: { id: tenant.owner.id } })).emailVerified).toBe(false);
      expect((await db.user.findUniqueOrThrow({ where: { id: tenant.admin.id } })).emailVerified).toBe(false);
      expect((await verifyEmail(latest)).status).toBe(200);
    });
  });

  describe('la primera mañana después de confirmar', () => {
    it('sale el aviso con lo vencido y lo próximo, sin esperar al siguiente día de aviso', async () => {
      const tenant = await fixtures.createTenant('confirmar-primera');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));
      await confirmAt(tenant.owner, at('2027-01-06', '15:00'));
      for (const day of ['2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']) await run(sender, at(day, '11:00'));
      const notices = sender.to(tenant.owner.email).slice(1);
      expect(notices.map((message) => message.subject)).toEqual([
        `${tenant.organization.name}: 1 cuota vencida y 1 por vencer`,
        `${tenant.organization.name}: 1 cuota vencida y 1 por vencer`,
      ]);
      expect(notices[0]!.text).toContain('VENCIDO: $ 600.000 (1 cuota, primero la más vieja)');
      expect(notices[0]!.text).toContain('PRÓXIMOS 7 DÍAS: $ 600.000 (1 cuota, del 7 al 14 de enero)');
      expect((await deliveriesOf(tenant)).map((row) => [row.day.toISOString().slice(0, 10), row.kind])).toEqual([
        ['2027-01-01', 'EMAIL_CONFIRMATION'],
        ['2027-01-07', 'DUE_NOTICE'],
        ['2027-01-08', 'DUE_NOTICE'],
      ]);
    });

    it('el mismo día en que confirma no sale el aviso; sale a la mañana siguiente', async () => {
      const tenant = await fixtures.createTenant('confirmar-mismo-dia');
      await debt(tenant, reference.plan, reference.total);
      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));
      await confirmAt(tenant.owner, at('2027-01-04', '08:00'));
      await run(sender, at('2027-01-04', '08:05'));
      await run(sender, at('2027-01-05'));
      expect((await deliveriesOf(tenant)).map((row) => [row.day.toISOString().slice(0, 10), row.kind])).toEqual([
        ['2027-01-01', 'EMAIL_CONFIRMATION'],
        ['2027-01-05', 'DUE_NOTICE'],
      ]);
    });

    it('si no hay nada vencido ni de los próximos 7 días, no sale', async () => {
      const tenant = await fixtures.createTenant('confirmar-nada');
      await debt(tenant, { frequency: 'ONCE', installment: null, firstDate: '2027-03-01' }, 500_000);
      await confirmAt(tenant.owner, at('2027-01-06', '15:00'));
      const sender = new FakeSender();
      for (const day of days('2027-01-07', 7)) await run(sender, at(day));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);
      expect(await deliveriesOf(tenant)).toHaveLength(0);
    });
  });

  describe('la API', () => {
    it('dice si falta confirmar el correo, desde que salió la confirmación hasta que se abre', async () => {
      const tenant = await fixtures.createTenant('confirmar-estado');
      const other = await fixtures.createTenant('confirmar-estado-otro');
      await debt(other, reference.plan, reference.total);
      const before = await status(tenant.owner);
      expect(before.status).toBe(200);
      expect(before.body).toEqual({ email: tenant.owner.email, verified: false, sent: false, available: true, needsConfirmation: false, stoppedBy: null });

      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));
      expect(sender.to(other.owner.email)).toHaveLength(1);
      expect((await status(tenant.owner)).body).toMatchObject({ sent: false, needsConfirmation: false });
      expect((await status(other.owner)).body).toEqual({ email: other.owner.email, verified: false, sent: true, available: true, needsConfirmation: true, stoppedBy: null });

      await verifyEmail(tokenIn(sender.to(other.owner.email)[0]!.text));
      expect((await status(other.owner)).body).toEqual({ email: other.owner.email, verified: true, sent: true, available: true, needsConfirmation: false, stoppedBy: null });
    });

    it('reenvía la confirmación al propio correo; solo sirve el último enlace y hay límite de intentos', async () => {
      const tenant = await fixtures.createTenant('confirmar-reenviar');
      const cookie = await signIn(app, tenant.owner.email);
      const resend = () => request(app).post('/api/v1/me/email-confirmation').set('cookie', cookie);

      const first = await resend();
      expect(first.status).toBe(200);
      assertMatchesContract(contract, first, 'post', '/api/v1/me/email-confirmation');
      expect(first.body).toEqual({ email: tenant.owner.email, verified: false, sent: true, available: true, needsConfirmation: true, stoppedBy: null });
      expect((await resend()).status).toBe(200);
      expect((await resend()).status).toBe(200);
      const limited = await resend();
      expect(limited.status).toBe(429);
      assertMatchesContract(contract, limited, 'post', '/api/v1/me/email-confirmation');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(3500);
      expect(limited.body.detail).toBe('Ya pediste varios enlaces. Busca el último en tu correo, también en spam, o pide otro más tarde');

      const sent = mail.to(tenant.owner.email);
      expect(sent).toHaveLength(3);
      expect(sent.every((message) => message.subject === `Confirme su correo para el aviso de vencimientos de ${tenant.organization.name}`)).toBe(true);
      expect(new Set(sent.map((message) => message.idempotencyKey)).size).toBe(3);
      expect((await verifyEmail(tokenIn(sent[0]!.text))).status).toBe(401);
      expect((await verifyEmail(tokenIn(sent[2]!.text))).status).toBe(200);

      const again = await resend();
      expect(again.status).toBe(409);
      expect(again.body.detail).toBe('Tu correo ya está confirmado');
      expect(mail.to(tenant.owner.email)).toHaveLength(3);
    });

    it('cada organización confirma lo suyo: confirmar en una no cambia nada en la otra', async () => {
      const mine = await fixtures.createTenant('confirmar-aislado');
      const theirs = await fixtures.createTenant('confirmar-aislado-otro');
      await debt(mine, reference.plan, reference.total);
      await debt(theirs, reference.plan, reference.total);
      const sender = new FakeSender();
      await run(sender, at('2027-01-01'));

      expect((await verifyEmail(tokenIn(sender.to(mine.owner.email)[0]!.text))).status).toBe(200);
      expect((await status(mine.owner)).body).toMatchObject({ email: mine.owner.email, verified: true });
      expect((await status(theirs.owner)).body).toEqual({ email: theirs.owner.email, verified: false, sent: true, available: true, needsConfirmation: true, stoppedBy: null });
      expect(await db.auditLog.count({ where: { organizationId: theirs.organization.id, action: 'EMAIL_VERIFIED' } })).toBe(0);

      await run(sender, at('2027-01-04'));
      expect(sender.to(mine.owner.email).map((message) => message.subject)).not.toContain(
        `Confirme su correo para el aviso de vencimientos de ${theirs.organization.name}`,
      );
      expect((await deliveriesOf(theirs)).map((row) => row.kind)).toEqual(['EMAIL_CONFIRMATION']);
      expect((await deliveriesOf(mine)).map((row) => row.kind)).toEqual(['EMAIL_CONFIRMATION', 'DUE_NOTICE']);
    });

    it('si el reenvío no sale, el enlace anterior sigue sirviendo y no cuenta como enviado', async () => {
      const tenant = await fixtures.createTenant('confirmar-reenvio-falla');
      const cookie = await signIn(app, tenant.owner.email);
      const resend = () => request(app).post('/api/v1/me/email-confirmation').set('cookie', cookie);
      mail.failFor(tenant.owner.email, 1);
      expect((await resend()).status).toBe(503);
      expect((await status(tenant.owner)).body).toMatchObject({ sent: false, needsConfirmation: false });

      expect((await resend()).status).toBe(200);
      const link = tokenIn(mail.to(tenant.owner.email)[0]!.text);
      mail.failFor(tenant.owner.email, 1);
      expect((await resend()).status).toBe(503);
      expect((await verifyEmail(link)).status).toBe(200);
    });

    it('es solo del propietario: el administrador recibe 403', async () => {
      const tenant = await fixtures.createTenant('confirmar-admin');
      const cookie = await signIn(app, tenant.admin.email);
      const read = await request(app).get('/api/v1/me/email-confirmation').set('cookie', cookie);
      const write = await request(app).post('/api/v1/me/email-confirmation').set('cookie', cookie);
      expect([read.status, write.status]).toEqual([403, 403]);
      expect(mail.to(tenant.admin.email)).toHaveLength(0);
    });

    it('sin llave de Resend no envía nada ni pide confirmar', async () => {
      const quiet = createApp({ emailSender: null, webUrl: WEB_URL });
      const tenant = await fixtures.createTenant('confirmar-sin-llave');
      await debt(tenant, reference.plan, reference.total);
      await run(new FakeSender(), at('2027-01-01'));
      const cookie = await signIn(quiet, tenant.owner.email);
      const read = await request(quiet).get('/api/v1/me/email-confirmation').set('cookie', cookie);
      expect(read.body).toEqual({ email: tenant.owner.email, verified: false, sent: true, available: false, needsConfirmation: false, stoppedBy: null });
      const write = await request(quiet).post('/api/v1/me/email-confirmation').set('cookie', cookie);
      expect(write.status).toBe(503);
      expect(write.body.detail).toBe('Los correos de POS no están activos todavía');
    });

    it('entrar a POS funciona igual con el correo confirmado o sin confirmar', async () => {
      const tenant = await fixtures.createTenant('confirmar-entrar');
      await confirmAt(tenant.owner, new Date());
      for (const member of [tenant.owner, tenant.admin]) {
        const res = await request(app).get('/api/v1/me').set('cookie', await signIn(app, member.email));
        expect(res.status).toBe(200);
      }
      expect((await db.user.findUniqueOrThrow({ where: { id: tenant.admin.id } })).emailVerified).toBe(false);
    });

    it('los registros de la API no traen correos ni enlaces', () => {
      expect(logLines.length).toBeGreaterThan(0);
      expect(logLines.join('')).not.toMatch(/@pos\.test|https?:|token/);
    });
  });
});
