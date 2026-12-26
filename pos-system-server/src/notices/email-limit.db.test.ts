import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { createApp } from '../app.js';
import { FakeSender } from '../test/fake-sender.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const today = () => new Date().toISOString().slice(0, 10);

const DAYS = ['2027-03-02', '2027-04-06', '2027-05-04', '2027-06-01', '2027-07-06', '2027-08-03', '2027-09-07', '2027-10-05'] as const;

const plusDays = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + count * 86_400_000).toISOString().slice(0, 10);
const touched = () => [...DAYS, plusDays(DAYS[0], 1), today()].map(asDate);

describe('Tope de correos de POS al día', () => {
  const logLines: string[] = [];
  const collect = (only?: string) =>
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        const text = chunk.toString();
        if (!only || text.includes(only)) logLines.push(text);
        done();
      },
    });
  const logger = pino({ level: 'info' }, collect());
  const stream = collect('"event"');
  const mail = new FakeSender(1);
  const app = createApp({ emailSender: mail, webUrl: WEB_URL, emailDailyLimit: 1, log: { level: 'info', stream } });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let numbers = 0;
  let nits = 0;

  const run = (sender: FakeSender, now: Date, dailyLimit?: number) =>
    runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now, ...(dailyLimit === undefined ? {} : { dailyLimit }) });

  const verify = (member: Member) => db.user.update({ where: { id: member.id }, data: { emailVerified: true } });

  const owing = async (label: string, dueDay: string, { confirmed = true }: { confirmed?: boolean } = {}): Promise<Tenant> => {
    const tenant = await fixtures.createTenant(label);
    if (confirmed) await verify(tenant.owner);
    numbers += 1;
    const supplier = await db.supplier.create({
      data: { organizationId: tenant.organization.id, name: 'Granja Alta', taxId: `NIT-817-${++nits}` },
    });
    await db.purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId: supplier.id,
        purchaseNumber: `COMP-817${String(numbers).padStart(2, '0')}`,
        total: 600_000,
        status: 'RECEIVED',
        kind: 'PURCHASE',
        paymentsTracked: true,
        planFrequency: 'ONCE',
        planInstallment: null,
        planFirstDate: asDate(dueDay),
        receivedDate: asDate('2026-12-20'),
      },
    });
    return tenant;
  };

  const quotaOf = async (day: string) => db.emailQuota.findUnique({ where: { day: asDate(day) } });
  const rowsOf = (tenant: Tenant) => db.noticeDelivery.findMany({ where: { organizationId: tenant.organization.id } });
  const eventsOf = (event: string) =>
    logLines
      .flatMap((chunk) => chunk.split('\n').filter(Boolean))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === event);

  beforeAll(async () => {
    await db.emailQuota.deleteMany({ where: { day: { in: touched() } } });
  });

  afterAll(async () => {
    await fixtures.cleanUp();
    await db.emailQuota.deleteMany({ where: { day: { in: touched() } } });
  });

  describe('la tarea', () => {
    it('con el tope en 3, salen 3 correos de 5 y el resto queda pendiente sin gastar intentos', async () => {
      const [day] = DAYS;
      const tenants = [];
      for (let index = 0; index < 5; index += 1) tenants.push(await owing(`tope-${index}`, plusDays(day, 3)));
      const sender = new FakeSender();
      for (const time of ['07:00', '07:05', '09:00']) await run(sender, at(day, time), 3);

      const sent = tenants.filter((tenant) => sender.to(tenant.owner.email).length === 1);
      expect(sent).toHaveLength(3);
      expect(tenants.reduce((total, tenant) => total + sender.triesFor(tenant.owner.email).length, 0)).toBe(3);
      expect(await quotaOf(day)).toMatchObject({ sent: 3 });
      const waiting = (await Promise.all(tenants.map(rowsOf))).flat().filter((row) => row.status !== 'SENT');
      expect(waiting.every((row) => row.status === 'PENDING' && row.attempts === 0 && row.lockedUntil === null)).toBe(true);
    });

    it('al llegar al tope deja un solo registro del día, sin correos ni montos', async () => {
      const events = eventsOf('email_daily_limit_reached');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ level: 50, day: DAYS[0], limit: 3, sent: 3 });
      expect((await quotaOf(DAYS[0]))!.capReachedAt).not.toBeNull();
      expect(JSON.stringify(events[0])).not.toMatch(/@pos\.test|https?:|\$|600/);
    });

    it('al día siguiente el tope vuelve a empezar', async () => {
      const [day] = DAYS;
      const next = plusDays(day, 1);
      const tenant = await owing('tope-siguiente', plusDays(next, 3));
      const sender = new FakeSender();
      await run(sender, at(next), 3);
      expect(sender.to(tenant.owner.email)).toHaveLength(1);
      expect(await quotaOf(next)).toMatchObject({ sent: sender.outbox.length, capReachedAt: null });
      expect(sender.outbox.length).toBeLessThan(3);
    });

    it('sin indicar el tope, el correo 81 no sale y el 80 sí', async () => {
      const day = DAYS[1];
      const first = await owing('tope-80-a', plusDays(day, 3));
      const second = await owing('tope-80-b', plusDays(day, 3));
      await db.emailQuota.create({ data: { day: asDate(day), sent: 79 } });
      const sender = new FakeSender();
      await run(sender, at(day));
      expect(sender.outbox).toHaveLength(1);
      expect([first, second].filter((tenant) => sender.to(tenant.owner.email).length === 1)).toHaveLength(1);
      expect(await quotaOf(day)).toMatchObject({ sent: 80 });
      await run(sender, at(day, '09:00'));
      expect(sender.outbox).toHaveLength(1);
    });

    it('con el tope en 0 no sale ninguno', async () => {
      const day = DAYS[2];
      const tenant = await owing('tope-cero', plusDays(day, 3));
      const sender = new FakeSender();
      await run(sender, at(day), 0);
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);
      expect(await quotaOf(day)).toMatchObject({ sent: 0 });
      expect(eventsOf('email_daily_limit_reached').filter((entry) => entry.day === day)).toHaveLength(1);
    });

    it('primero salen los avisos con algo vencido, aunque otros negocios estén antes', async () => {
      const day = DAYS[3];
      const upcoming = [];
      for (let index = 0; index < 3; index += 1) upcoming.push(await owing(`prioridad-proximo-${index}`, plusDays(day, 3)));
      const overdue = [await owing('prioridad-vencido-0', plusDays(day, -1)), await owing('prioridad-vencido-1', plusDays(day, -1))];
      const sender = new FakeSender();
      await run(sender, at(day), 2);
      expect(overdue.map((tenant) => sender.to(tenant.owner.email).length)).toEqual([1, 1]);
      expect(upcoming.map((tenant) => sender.triesFor(tenant.owner.email).length)).toEqual([0, 0, 0]);
      expect(await quotaOf(day)).toMatchObject({ sent: 2 });
    });

    it('la confirmación de quien tiene algo vencido sale antes que un aviso solo con lo próximo', async () => {
      const day = DAYS[4];
      const upcoming = await owing('prioridad-confirmar-proximo', plusDays(day, 3));
      const unconfirmed = await owing('prioridad-confirmar-vencido', plusDays(day, -1), { confirmed: false });
      const sender = new FakeSender();
      await run(sender, at(day), 1);
      expect(sender.to(unconfirmed.owner.email).map((message) => message.subject)).toEqual([
        `Confirme su correo para el aviso de vencimientos de ${unconfirmed.organization.name}`,
      ]);
      expect(sender.triesFor(upcoming.owner.email)).toHaveLength(0);
    });

    it('tres tareas a la vez no pasan del tope', async () => {
      const day = DAYS[5];
      const tenants = [];
      for (let index = 0; index < 6; index += 1) tenants.push(await owing(`carrera-${index}`, plusDays(day, 3)));
      const sender = new FakeSender(300);
      await Promise.all([run(sender, at(day), 2), run(sender, at(day), 2), run(sender, at(day, '07:01'), 2)]);
      expect(sender.attempts).toHaveLength(2);
      expect(sender.outbox).toHaveLength(2);
      expect(await quotaOf(day)).toMatchObject({ sent: 2 });
    });

    it('un envío que falla no gasta el tope: el siguiente negocio sale', async () => {
      const day = DAYS[6];
      const broken = await owing('falla-primero', plusDays(day, 3));
      const healthy = await owing('falla-segundo', plusDays(day, 3));
      const sender = new FakeSender();
      sender.failFor(broken.owner.email, 1000);
      for (const time of ['07:00', '07:05', '07:10']) await run(sender, at(day, time), 1);
      expect(sender.to(healthy.owner.email)).toHaveLength(1);
      expect(sender.triesFor(broken.owner.email).length).toBeGreaterThanOrEqual(1);
      expect(await quotaOf(day)).toMatchObject({ sent: 1 });
    });

    it('si agota los reintentos a las 12:00 m. lo deja en el registro, una vez por envío y sin datos', async () => {
      const day = DAYS[7];
      const tenant = await owing('agota', plusDays(day, 3));
      const sender = new FakeSender();
      sender.failFor(tenant.owner.email, 1000);
      await run(sender, at(day, '07:00'));
      await run(sender, at(day, '11:50'));
      expect(eventsOf('notice_retries_exhausted')).toHaveLength(0);
      await run(sender, at(day, '11:55'));
      await run(sender, at(day, '12:00'));
      await run(sender, at(day, '15:00'));
      const [row] = await rowsOf(tenant);
      const events = eventsOf('notice_retries_exhausted');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ level: 50, organizationId: tenant.organization.id, deliveryId: row!.id, attempt: 3 });
      expect(JSON.stringify(events[0])).not.toMatch(/@pos\.test|https?:|\$|600/);
    });
  });

  describe('Reenviar', () => {
    it('con el tope alcanzado responde que se intente al día siguiente y no envía', async () => {
      const tenant = await fixtures.createTenant('tope-reenviar');
      const other = await fixtures.createTenant('tope-reenviar-otro');
      const cookie = await signIn(app, tenant.owner.email);
      const otherCookie = await signIn(app, other.owner.email);
      const resend = (session: string) => request(app).post('/api/v1/me/email-confirmation').set('cookie', session);

      const first = await resend(cookie);
      expect(first.status).toBe(200);
      expect(await quotaOf(today())).toMatchObject({ sent: 1 });

      const capped = await resend(otherCookie);
      expect(capped.status).toBe(503);
      expect(capped.body.detail).toBe('Hoy POS ya envió todos los correos que puede enviar. Intenta de nuevo mañana');
      expect(mail.to(other.owner.email)).toHaveLength(0);
      expect(await quotaOf(today())).toMatchObject({ sent: 1 });
      expect(eventsOf('email_daily_limit_reached').filter((entry) => entry.day === today())).toHaveLength(1);

      const again = await resend(otherCookie);
      expect(again.status).toBe(503);
      expect(eventsOf('email_daily_limit_reached').filter((entry) => entry.day === today())).toHaveLength(1);
    });

    it('un reenvío que falla devuelve su lugar del día', async () => {
      await db.emailQuota.update({ where: { day: asDate(today()) }, data: { sent: 0 } });
      const tenant = await fixtures.createTenant('tope-reenviar-falla');
      const cookie = await signIn(app, tenant.owner.email);
      mail.failFor(tenant.owner.email, 1);
      const failed = await request(app).post('/api/v1/me/email-confirmation').set('cookie', cookie);
      expect(failed.status).toBe(503);
      expect(await quotaOf(today())).toMatchObject({ sent: 0 });
    });

    it('el administrador sigue recibiendo 403 y no gasta el tope', async () => {
      const tenant = await fixtures.createTenant('tope-reenviar-admin');
      const cookie = await signIn(app, tenant.admin.email);
      const res = await request(app).post('/api/v1/me/email-confirmation').set('cookie', cookie);
      expect(res.status).toBe(403);
      expect(await quotaOf(today())).toMatchObject({ sent: 0 });
    });
  });

  describe('lo que se guarda', () => {
    it('el contador solo tiene el día, la cuenta y cuándo se llegó al tope', async () => {
      const columns = await db.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns WHERE table_name = 'email_quotas' ORDER BY ordinal_position`;
      expect(columns.map((column) => column.column_name)).toEqual(['day', 'sent', 'cap_reached_at', 'updated_at']);
    });

    it('los registros de la API no traen correos, enlaces ni montos', () => {
      expect(logLines.length).toBeGreaterThan(0);
      expect(logLines.join('')).not.toMatch(/@pos\.test|https?:|\$|600\.000/);
    });
  });
});
