import { createHmac, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { FakeSender } from '../test/fake-sender.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const SECRET = `whsec_${Buffer.from('clave-de-firma-de-prueba-816-rebotes').toString('base64')}`;
const OTHER_SECRET = `whsec_${Buffer.from('otra-clave-que-no-es-la-de-pos-816').toString('base64')}`;
const PATH = '/api/v1/email-events';

const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const plusDays = (day: string, count: number) =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + count * 86_400_000).toISOString().slice(0, 10);

const DAYS = {
  bounce: '2028-02-01',
  transient: '2028-02-08',
  complaint: '2028-02-15',
  invalid: '2028-02-22',
  foreign: '2028-02-29',
  isolation: '2028-03-07',
  retry: '2028-03-14',
  quota: '2028-03-21',
  twoBusinesses: '2028-03-28',
} as const;

const quotaDays = () => [DAYS.quota, plusDays(DAYS.quota, 1)].map(asDate);

const tokenIn = (text: string) => {
  const match = /confirmar-correo\?token=([\w.-]+)/.exec(text);
  if (!match) throw new Error('el correo no trae el enlace de confirmación');
  return match[1]!;
};

const signature = (id: string, timestamp: string, body: string, secret = SECRET) =>
  `v1,${createHmac('sha256', Buffer.from(secret.slice('whsec_'.length), 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64')}`;

interface EventOptions {
  type?: 'email.bounced' | 'email.complained' | 'email.delivered' | 'email.suppressed';
  bounce?: 'Permanent' | 'Transient' | 'Undetermined';
  tags?: unknown;
  createdAt?: Date;
}

const eventFor = (to: string, { type = 'email.bounced', bounce = 'Permanent', tags = { app: 'pos' }, createdAt = new Date() }: EventOptions = {}) => ({
  type,
  created_at: createdAt.toISOString(),
  data: {
    created_at: createdAt.toISOString(),
    email_id: randomUUID(),
    from: 'POS Ágil <no-responder@posagil.com>',
    to: [to],
    subject: 'Organización: 1 cuota por vencer',
    ...(type === 'email.bounced' ? { bounce: { type: bounce, subType: 'General', message: 'El buzón no existe' } } : {}),
    ...(tags === null ? {} : { tags }),
  },
});

describe('Dejar de enviar a un correo que rebota', () => {
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  const logger = pino({ level: 'info' }, stream);
  const mail = new FakeSender(1);
  const app = createApp({ emailSender: mail, webUrl: WEB_URL, emailWebhookSecret: SECRET, log: { level: 'info', stream } });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let contract: OpenApiDocument;
  let numbers = 0;
  let nits = 0;

  const run = (sender: FakeSender, now: Date, dailyLimit?: number) =>
    runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now, ...(dailyLimit === undefined ? {} : { dailyLimit }) });

  const owing = async (label: string, dueDay: string, { confirmed = true }: { confirmed?: boolean } = {}): Promise<Tenant> => {
    const tenant = await fixtures.createTenant(label);
    if (confirmed) await db.user.update({ where: { id: tenant.owner.id }, data: { emailVerified: true } });
    await debtOf(tenant, dueDay);
    return tenant;
  };

  const debtOf = async (tenant: Tenant, dueDay: string) => {
    numbers += 1;
    const supplier = await db.supplier.create({
      data: { organizationId: tenant.organization.id, name: 'Lácteos del Valle', taxId: `NIT-816-${++nits}` },
    });
    await db.purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId: supplier.id,
        purchaseNumber: `COMP-816${String(numbers).padStart(2, '0')}`,
        total: 450_000,
        status: 'RECEIVED',
        kind: 'PURCHASE',
        paymentsTracked: true,
        planFrequency: 'ONCE',
        planInstallment: null,
        planFirstDate: asDate(dueDay),
        receivedDate: asDate('2027-12-20'),
      },
    });
  };

  const partnerOf = async (tenant: Tenant, label: string): Promise<Member> => {
    const partner = await fixtures.createUser(label);
    await db.user.update({ where: { id: partner.id }, data: { emailVerified: true } });
    await db.membership.create({ data: { userId: partner.id, organizationId: tenant.organization.id, role: 'OWNER' } });
    return partner;
  };

  const deliver = (payload: unknown, { secret = SECRET, timestamp = `${Math.floor(Date.now() / 1000)}`, id = `msg_${randomUUID()}` } = {}) => {
    const body = JSON.stringify(payload);
    return request(app)
      .post(PATH)
      .set({ 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': signature(id, timestamp, body, secret) })
      .send(body);
  };

  const status = async (member: Member) => {
    const res = await request(app).get('/api/v1/me/email-confirmation').set('cookie', await signIn(app, member.email));
    expect(res.status).toBe(200);
    assertMatchesContract(contract, res, 'get', '/api/v1/me/email-confirmation');
    return res.body as Record<string, unknown>;
  };

  const confirmAt = async (token: string, when: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(when);
    try {
      const res = await request(app).get('/api/auth/verify-email').query({ token });
      expect(res.status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  };

  const noticesTo = (sender: FakeSender, member: Member) =>
    sender.to(member.email).filter((message) => !message.subject.startsWith('Confirme su correo'));

  beforeAll(async () => {
    contract = await readContract(app);
    await db.emailQuota.deleteMany({ where: { day: { in: quotaDays() } } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await fixtures.cleanUp();
    await db.emailQuota.deleteMany({ where: { day: { in: quotaDays() } } });
  });

  describe('el aviso de Resend', () => {
    it('tras un rebote permanente no sale ningún correo más a esa dirección, y el otro propietario sigue recibiendo el suyo', async () => {
      const day = DAYS.bounce;
      const tenant = await owing('rebote', plusDays(day, 3));
      const partner = await partnerOf(tenant, 'rebote-socio');

      const res = await deliver(eventFor(tenant.owner.email));
      expect(res.status).toBe(204);

      const sender = new FakeSender();
      for (const next of [day, plusDays(day, 3), plusDays(day, 4), plusDays(day, 6)]) await run(sender, at(next));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);
      expect(noticesTo(sender, partner).map((message) => message.subject)).toEqual([
        `${tenant.organization.name}: 1 cuota por vencer`,
        `${tenant.organization.name}: 1 cuota por vencer`,
        `${tenant.organization.name}: 1 cuota vencida`,
        `${tenant.organization.name}: 1 cuota vencida`,
      ]);
      expect(await status(tenant.owner)).toEqual({
        email: tenant.owner.email,
        verified: true,
        sent: false,
        available: true,
        needsConfirmation: false,
        stoppedBy: 'BOUNCE',
      });
      expect((await status(partner)).stoppedBy).toBeNull();
    });

    it('un rebote temporal o sin determinar no la frena', async () => {
      const day = DAYS.transient;
      const tenant = await owing('rebote-temporal', plusDays(day, 3));
      expect((await deliver(eventFor(tenant.owner.email, { bounce: 'Transient' }))).status).toBe(204);
      expect((await deliver(eventFor(tenant.owner.email, { bounce: 'Undetermined' }))).status).toBe(204);

      const sender = new FakeSender();
      await run(sender, at(day));
      expect(noticesTo(sender, tenant.owner)).toHaveLength(1);
      expect((await status(tenant.owner)).stoppedBy).toBeNull();
    });

    it('una queja por spam la frena igual y la API dice que la marcó como spam', async () => {
      const day = DAYS.complaint;
      const tenant = await owing('queja', plusDays(day, 3));
      expect((await deliver(eventFor(tenant.owner.email, { type: 'email.complained' }))).status).toBe(204);

      const sender = new FakeSender();
      await run(sender, at(day));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);
      expect(await status(tenant.owner)).toMatchObject({ stoppedBy: 'COMPLAINT', needsConfirmation: false });
    });

    it('un aviso repetido responde igual y no cambia nada', async () => {
      const tenant = await owing('rebote-repetido', '2028-12-01');
      const event = eventFor(tenant.owner.email, { type: 'email.complained' });
      const id = `msg_${randomUUID()}`;
      expect((await deliver(event, { id })).status).toBe(204);
      const first = await db.user.findUniqueOrThrow({ where: { id: tenant.owner.id } });
      expect((await deliver(event, { id })).status).toBe(204);
      expect((await deliver(eventFor(tenant.owner.email))).status).toBe(204);
      const again = await db.user.findUniqueOrThrow({ where: { id: tenant.owner.id } });
      expect(again).toEqual(first);
      expect((await status(tenant.owner)).stoppedBy).toBe('COMPLAINT');
    });

    it('una petición con firma inválida se rechaza y no cambia nada', async () => {
      const day = DAYS.invalid;
      const tenant = await owing('firma-invalida', plusDays(day, 3));
      const event = eventFor(tenant.owner.email);
      const body = JSON.stringify(event);
      const timestamp = `${Math.floor(Date.now() / 1000)}`;

      const otherKey = await deliver(event, { secret: OTHER_SECRET });
      expect(otherKey.status).toBe(401);
      assertMatchesContract(contract, otherKey, 'post', PATH);
      expect(otherKey.body.detail).toBe('La firma del aviso no es válida');

      const altered = await request(app)
        .post(PATH)
        .set({ 'content-type': 'application/json', 'svix-id': 'msg_1', 'svix-timestamp': timestamp, 'svix-signature': signature('msg_1', timestamp, body) })
        .send(body.replace('email.bounced', 'email.complained'));
      expect(altered.status).toBe(401);

      const unsigned = await request(app).post(PATH).set('content-type', 'application/json').send(body);
      expect(unsigned.status).toBe(401);

      const old = `${Math.floor(Date.now() / 1000) - 10 * 60}`;
      expect((await deliver(event, { timestamp: old })).status).toBe(401);

      const sender = new FakeSender();
      await run(sender, at(day));
      expect(noticesTo(sender, tenant.owner)).toHaveLength(1);
      expect((await status(tenant.owner)).stoppedBy).toBeNull();
    });

    it('sin la clave de firma configurada no acepta ningún aviso', async () => {
      const bare = createApp({ emailSender: mail, webUrl: WEB_URL, emailWebhookSecret: null });
      const body = JSON.stringify(eventFor('alguien@pos.test'));
      const timestamp = `${Math.floor(Date.now() / 1000)}`;
      const res = await request(bare)
        .post(PATH)
        .set({ 'content-type': 'application/json', 'svix-id': 'msg_2', 'svix-timestamp': timestamp, 'svix-signature': signature('msg_2', timestamp, body) })
        .send(body);
      expect(res.status).toBe(503);
      expect(res.body.detail).toBe('Los avisos de rebote no están activos');
    });

    it('los avisos de correos que no son de POS se ignoran sin error, porque la cuenta se comparte con Alfolí', async () => {
      const day = DAYS.foreign;
      const tenant = await owing('ajeno', plusDays(day, 3));
      for (const event of [
        eventFor(tenant.owner.email, { tags: { app: 'alfoli' } }),
        eventFor(tenant.owner.email, { tags: [{ name: 'app', value: 'alfoli' }] }),
        eventFor(tenant.owner.email, { tags: null }),
        eventFor(tenant.owner.email, { type: 'email.delivered' }),
        eventFor('nadie-de-pos@ejemplo.test'),
        { type: 'contact.created', created_at: new Date().toISOString(), data: { email: tenant.owner.email } },
      ]) {
        expect((await deliver(event)).status).toBe(204);
      }

      const sender = new FakeSender();
      await run(sender, at(day));
      expect(noticesTo(sender, tenant.owner)).toHaveLength(1);
      expect((await status(tenant.owner)).stoppedBy).toBeNull();
    });

    it('una dirección con _ o % frena solo esa dirección, no otras que se le parezcan en otro negocio', async () => {
      const run = randomUUID().slice(0, 8);
      const pairs = [
        [`comodin_${run}@pos.test`, `comodinX${run}@pos.test`],
        [`ciento%${run}@pos.test`, `cientoZZ${run}@pos.test`],
      ] as const;
      for (const [index, [exact, lookalike]] of pairs.entries()) {
        const target = await owing(`comodin-${index}`, '2028-12-01');
        const other = await owing(`comodin-otro-${index}`, '2028-12-01');
        await db.user.update({ where: { id: target.owner.id }, data: { email: exact } });
        await db.user.update({ where: { id: other.owner.id }, data: { email: lookalike } });

        expect((await deliver(eventFor(exact.toUpperCase()))).status).toBe(204);

        const reasons = await db.user.findMany({ where: { id: { in: [target.owner.id, other.owner.id] } }, select: { id: true, emailStopReason: true } });
        expect(Object.fromEntries(reasons.map((row) => [row.id, row.emailStopReason]))).toEqual({
          [target.owner.id]: 'BOUNCE',
          [other.owner.id]: null,
        });
      }
    });

    it('un envío que Resend suprimió frena la dirección, con su motivo', async () => {
      const tenant = await owing('suprimido', '2028-12-01');
      expect((await deliver(eventFor(tenant.owner.email, { type: 'email.suppressed' }))).status).toBe(204);
      expect(await status(tenant.owner)).toMatchObject({ stoppedBy: 'SUPPRESSED', needsConfirmation: false });
    });

    it('una clave de firma vacía cuenta como ausente: nadie puede firmar con ella', async () => {
      const empty = createApp({ emailSender: mail, webUrl: WEB_URL, emailWebhookSecret: 'whsec_' });
      const body = JSON.stringify(eventFor('alguien@pos.test'));
      const timestamp = `${Math.floor(Date.now() / 1000)}`;
      const res = await request(empty)
        .post(PATH)
        .set({ 'content-type': 'application/json', 'svix-id': 'msg_4', 'svix-timestamp': timestamp, 'svix-signature': signature('msg_4', timestamp, body, 'whsec_') })
        .send(body);
      expect(res.status).toBe(503);
    });

    it('acepta las etiquetas de POS como lista o como objeto', async () => {
      const tenant = await owing('etiquetas-lista', '2028-12-01');
      expect((await deliver(eventFor(tenant.owner.email, { tags: [{ name: 'app', value: 'pos' }] }))).status).toBe(204);
      expect((await status(tenant.owner)).stoppedBy).toBe('BOUNCE');
    });

    it('el rebote de una dirección no frena a otro negocio', async () => {
      const day = DAYS.isolation;
      const alpha = await owing('aislado-alfa', plusDays(day, 3));
      const beta = await owing('aislado-beta', plusDays(day, 3));
      expect((await deliver(eventFor(alpha.owner.email))).status).toBe(204);

      const sender = new FakeSender();
      await run(sender, at(day));
      expect(sender.triesFor(alpha.owner.email)).toHaveLength(0);
      expect(noticesTo(sender, beta.owner)).toHaveLength(1);
      expect((await status(beta.owner)).stoppedBy).toBeNull();
    });

    it('un cuerpo que no es JSON, con firma válida, responde 422', async () => {
      const body = 'no es json';
      const timestamp = `${Math.floor(Date.now() / 1000)}`;
      const res = await request(app)
        .post(PATH)
        .set({ 'content-type': 'application/json', 'svix-id': 'msg_3', 'svix-timestamp': timestamp, 'svix-signature': signature('msg_3', timestamp, body) })
        .send(body);
      expect(res.status).toBe(422);
    });
  });

  describe('Intentar otra vez', () => {
    it('envía una confirmación nueva y, al confirmarla, vuelven los avisos la mañana siguiente', async () => {
      const day = DAYS.retry;
      const tenant = await owing('reintentar', plusDays(day, 3));
      await deliver(eventFor(tenant.owner.email, { createdAt: at(day, '05:00') }));

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(at(day, '06:00'));
      const retry = await request(app).post('/api/v1/me/email-confirmation').set('cookie', await signIn(app, tenant.owner.email));
      vi.useRealTimers();
      expect(retry.status).toBe(200);
      assertMatchesContract(contract, retry, 'post', '/api/v1/me/email-confirmation');
      expect(retry.body).toEqual({
        email: tenant.owner.email,
        verified: false,
        sent: true,
        available: true,
        needsConfirmation: true,
        stoppedBy: null,
      });
      const [confirmation] = mail.to(tenant.owner.email);
      expect(confirmation!.subject).toBe(`Confirme su correo para el aviso de vencimientos de ${tenant.organization.name}`);

      const sender = new FakeSender();
      await run(sender, at(day));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);

      await confirmAt(tokenIn(confirmation!.text), at(day, '10:00'));
      expect(await status(tenant.owner)).toMatchObject({ verified: true, needsConfirmation: false, stoppedBy: null });
      await run(sender, at(plusDays(day, 1)));
      expect(noticesTo(sender, tenant.owner).map((message) => message.subject)).toEqual([
        `${tenant.organization.name}: 1 cuota por vencer`,
      ]);
    });

    it('un aviso viejo que llega después de intentar otra vez no la vuelve a frenar; un rebote nuevo sí', async () => {
      const tenant = await owing('reintentar-viejo', '2028-12-01');
      const bounced = new Date(Date.now() - 60_000);
      const event = eventFor(tenant.owner.email, { createdAt: bounced });
      await deliver(event);
      const retry = await request(app).post('/api/v1/me/email-confirmation').set('cookie', await signIn(app, tenant.owner.email));
      expect(retry.status).toBe(200);

      expect((await deliver(event)).status).toBe(204);
      expect(await status(tenant.owner)).toMatchObject({ needsConfirmation: true, stoppedBy: null });

      expect((await deliver(eventFor(tenant.owner.email, { createdAt: new Date(Date.now() + 1000) }))).status).toBe(204);
      expect(await status(tenant.owner)).toMatchObject({ needsConfirmation: false, stoppedBy: 'BOUNCE' });
    });

    it('usa el mismo límite de intentos que Reenviar', async () => {
      const tenant = await owing('reintentar-limite', '2028-12-01');
      await deliver(eventFor(tenant.owner.email, { createdAt: new Date(Date.now() - 60_000) }));
      const cookie = await signIn(app, tenant.owner.email);
      const again = () => request(app).post('/api/v1/me/email-confirmation').set('cookie', cookie);
      expect((await again()).status).toBe(200);
      expect((await again()).status).toBe(200);
      expect((await again()).status).toBe(200);
      const limited = await again();
      expect(limited.status).toBe(429);
      expect(mail.to(tenant.owner.email)).toHaveLength(3);
    });

    it('si la confirmación no sale, la dirección sigue frenada', async () => {
      const tenant = await owing('reintentar-falla', '2028-12-01');
      await deliver(eventFor(tenant.owner.email, { type: 'email.complained', createdAt: new Date(Date.now() - 60_000) }));
      mail.failFor(tenant.owner.email, 1);
      const res = await request(app).post('/api/v1/me/email-confirmation').set('cookie', await signIn(app, tenant.owner.email));
      expect(res.status).toBe(503);
      expect(await status(tenant.owner)).toMatchObject({ verified: true, needsConfirmation: false, stoppedBy: 'COMPLAINT' });
    });
  });

  describe('cambiar el correo', () => {
    it('una dirección nueva no hereda el freno de la anterior', async () => {
      const tenant = await owing('cambia-correo', '2028-12-01');
      await deliver(eventFor(tenant.owner.email));
      const newEmail = `nuevo-${tenant.owner.email}`;
      const changed = await request(app)
        .patch(`/api/v1/users/${tenant.owner.id}`)
        .set('cookie', await signIn(app, tenant.owner.email))
        .send({ email: newEmail });
      expect(changed.status).toBe(200);
      expect(await status({ ...tenant.owner, email: newEmail })).toMatchObject({ email: newEmail, verified: false, stoppedBy: null });
    });
  });

  describe('un propietario de dos negocios', () => {
    it('si la confirmación de un negocio no salió, la del otro sí sale ese día', async () => {
      const day = DAYS.twoBusinesses;
      const alpha = await owing('dos-negocios-alfa', plusDays(day, 3), { confirmed: false });
      const beta = await fixtures.createTenant('dos-negocios-beta');
      await db.membership.create({ data: { userId: alpha.owner.id, organizationId: beta.organization.id, role: 'OWNER' } });
      await debtOf(beta, plusDays(day, 3));

      const sender = new FakeSender();
      sender.failFor(alpha.owner.email, 1);
      await run(sender, at(day));

      expect(sender.triesFor(alpha.owner.email)).toHaveLength(2);
      expect(sender.to(alpha.owner.email).map((message) => message.subject.startsWith('Confirme su correo'))).toEqual([true]);
    });
  });

  describe('el tope diario', () => {
    it('una dirección frenada no gasta el tope', async () => {
      const day = DAYS.quota;
      const stopped = await owing('tope-frenado', plusDays(day, -1));
      const open = await owing('tope-abierto', plusDays(day, 3));
      await deliver(eventFor(stopped.owner.email));

      const sender = new FakeSender();
      await run(sender, at(day), 1);
      expect(sender.triesFor(stopped.owner.email)).toHaveLength(0);
      expect(noticesTo(sender, open.owner)).toHaveLength(1);
      expect(await db.emailQuota.findUnique({ where: { day: asDate(day) } })).toMatchObject({ sent: 1, capReachedAt: null });
    });
  });

  it('los registros de la API no traen correos, enlaces ni la firma', () => {
    const lines = logLines.join('\n');
    expect(lines).toContain(PATH);
    expect(lines).not.toMatch(/@pos\.test|@ejemplo\.test|v1,/);
  });
});
