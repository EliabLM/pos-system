import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { getAccountsPayableSummary } from '@pos/core/accounts-payable';
import { runAsTenant } from '@pos/core/tenant';
import { prisma } from '@pos/core/db';
import { claimNoticeDelivery } from '@pos/core/due-notices';
import { createApp } from '../app.js';
import { createTenantFixtures, type Member, type Tenant } from '../test/fixtures.js';
import { EmailSendError, type EmailMessage, type EmailSender } from './email-sender.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => new Date(Date.parse(`${from}T00:00:00.000Z`) + index * 86_400_000).toISOString().slice(0, 10));

class FakeSender implements EmailSender {
  readonly attempts: EmailMessage[] = [];
  readonly outbox: EmailMessage[] = [];
  private readonly failures = new Map<string, number>();

  constructor(private readonly delayMs = 5) {}

  failFor(email: string, times: number): void {
    this.failures.set(email, times);
  }

  to(email: string): EmailMessage[] {
    return this.outbox.filter((message) => message.to === email);
  }

  triesFor(email: string): EmailMessage[] {
    return this.attempts.filter((message) => message.to === email);
  }

  async send(message: EmailMessage): Promise<{ id: string }> {
    this.attempts.push(message);
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const left = this.failures.get(message.to) ?? 0;
    if (left > 0) {
      this.failures.set(message.to, left - 1);
      throw new EmailSendError(503);
    }
    if (this.outbox.some((sent) => sent.idempotencyKey === message.idempotencyKey)) {
      return { id: `re-${message.idempotencyKey}` };
    }
    this.outbox.push(message);
    return { id: `fake-${this.outbox.length}` };
  }
}

describe('Aviso de vencimientos por correo', () => {
  const app = createApp();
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
  let numbers = 0;
  let nits = 0;

  const run = (sender: EmailSender, now: Date) => runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now });

  const verify = (member: Member) => db.user.update({ where: { id: member.id }, data: { emailVerified: true } });

  const supplier = async (tenant: Tenant, name: string) =>
    (await db.supplier.create({ data: { organizationId: tenant.organization.id, name, taxId: `NIT-810-${++nits}` } })).id;

  const debt = async (
    tenant: Tenant,
    supplierId: string,
    {
      total,
      plan,
      payments = [],
      kind = 'PURCHASE',
    }: {
      total: number;
      plan: { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string } | null;
      payments?: { amount: number; date: string }[];
      kind?: 'PURCHASE' | 'OPENING_BALANCE';
    },
  ) => {
    numbers += 1;
    const number = `${kind === 'OPENING_BALANCE' ? 'SALDO' : 'COMP'}-810${String(numbers).padStart(2, '0')}`;
    const purchase = await db.purchase.create({
      data: {
        organizationId: tenant.organization.id,
        supplierId,
        purchaseNumber: number,
        total,
        status: 'RECEIVED',
        kind,
        paymentsTracked: true,
        planFrequency: plan?.frequency ?? null,
        planInstallment: plan?.installment ?? null,
        planFirstDate: plan ? asDate(plan.firstDate) : null,
        receivedDate: asDate('2026-12-20'),
      },
    });
    const method =
      (await db.paymentMethod.findFirst({ where: { organizationId: tenant.organization.id, name: 'Transferencia' } })) ??
      (await db.paymentMethod.create({ data: { organizationId: tenant.organization.id, name: 'Transferencia', type: 'TRANSFER' } }));
    for (const payment of payments) {
      await db.supplierPayment.create({
        data: {
          organizationId: tenant.organization.id,
          supplierId,
          purchaseId: purchase.id,
          paymentDate: asDate(payment.date),
          amount: payment.amount,
          paymentMethodId: method.id,
          createdById: tenant.owner.id,
        },
      });
    }
    return number;
  };

  const reference = { total: 1_200_000, plan: { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2027-01-04' } };

  const owner = async (tenant: Tenant, label: string, membership: { status?: 'ACTIVE' | 'REVOKED' } = {}) => {
    const member = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: member.id, organizationId: tenant.organization.id, role: 'OWNER', status: membership.status ?? 'ACTIVE' },
    });
    return member;
  };

  const deliveriesOf = (tenant: Tenant) =>
    db.noticeDelivery.findMany({ where: { organizationId: tenant.organization.id }, orderBy: [{ day: 'asc' }, { userId: 'asc' }] });

  let reference808: Tenant;
  let referenceNumber: string;

  beforeAll(async () => {
    reference808 = await fixtures.createTenant('aviso-ref');
    await verify(reference808.owner);
    referenceNumber = await debt(reference808, await supplier(reference808, 'Distribuidora La Sabana'), reference);
  });

  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('ejemplo de referencia de #808', () => {
    it('sale día por día a las 7:00 a. m., una sola vez aunque la tarea corra otra vez', async () => {
      const sender = new FakeSender();
      for (const day of days('2026-12-28', 22)) {
        await run(sender, at(day));
        await run(sender, at(day, '09:30'));
      }
      const sent = sender.to(reference808.owner.email);
      expect(sent).toHaveLength(7);
      const deliveries = await deliveriesOf(reference808);
      expect(deliveries.map((row) => [row.day.toISOString().slice(0, 10), row.status, row.attempts])).toEqual([
        ['2027-01-01', 'SENT', 1],
        ['2027-01-04', 'SENT', 1],
        ['2027-01-05', 'SENT', 1],
        ['2027-01-08', 'SENT', 1],
        ['2027-01-11', 'SENT', 1],
        ['2027-01-12', 'SENT', 1],
        ['2027-01-18', 'SENT', 1],
      ]);
      const organization = reference808.organization.name;
      expect(sent.map((message) => message.subject)).toEqual([
        `${organization}: 1 cuota por pagar a proveedores`,
        `${organization}: 2 cuotas por pagar a proveedores`,
        `${organization}: 2 cuotas por pagar a proveedores`,
        `${organization}: 2 cuotas por pagar a proveedores`,
        `${organization}: 2 cuotas por pagar a proveedores`,
        `${organization}: 2 cuotas por pagar a proveedores`,
        `${organization}: 2 cuotas por pagar a proveedores`,
      ]);
      expect(sent.every((message) => !message.subject.includes('$'))).toBe(true);
      expect(sent.map((message) => message.idempotencyKey)).toEqual(deliveries.map((row) => `notice-delivery/${row.id}`));

      expect(sent[0]!.text).toBe(
        [
          `Aviso de vencimientos de ${organization}`,
          '',
          `Buenos días, ${reference808.owner.name}. Estas son las cuotas que su negocio debe a sus proveedores.`,
          '',
          'Vencido: $0',
          'No tiene cuotas vencidas.',
          '',
          'Próximos 7 días, hasta el 8 de enero de 2027: $600.000 (1 cuota)',
          `- Distribuidora La Sabana, compra ${referenceNumber}: falta $600.000, vence el 4 de enero de 2027`,
          '',
          `Ver Cuentas por pagar: ${WEB_URL}/dashboard/accounts-payable`,
          '',
          `Recibe este correo porque es propietario de ${organization} en POS Ágil.`,
        ].join('\n'),
      );
      expect(sent[2]!.text).toContain('Vencido: $600.000 (1 cuota)');
      expect(sent[2]!.text).toContain(`- Distribuidora La Sabana, compra ${referenceNumber}: falta $600.000, venció el 4 de enero de 2027`);
      expect(sent[5]!.text).toContain('Vencido: $1.200.000 (2 cuotas)');
      expect(sent[6]!.text).toContain('Vencido: $1.200.000 (2 cuotas)');
      expect(sent[0]!.html).toContain(`href="${WEB_URL}/dashboard/accounts-payable"`);
      expect(sent[0]!.html).toContain('Ver Cuentas por pagar');
    });
  });

  describe('a quién le llega', () => {
    it('a cada propietario activo con el correo confirmado, a nadie más', async () => {
      const tenant = await fixtures.createTenant('aviso-quien');
      const second = await owner(tenant, 'aviso-quien-socio');
      const unconfirmed = await owner(tenant, 'aviso-quien-sin-confirmar');
      const inactive = await owner(tenant, 'aviso-quien-inactivo');
      const revoked = await owner(tenant, 'aviso-quien-suspendido', { status: 'REVOKED' });
      const removed = await owner(tenant, 'aviso-quien-borrado');
      for (const member of [tenant.owner, tenant.admin, second, inactive, revoked, removed]) await verify(member);
      await db.user.update({ where: { id: inactive.id }, data: { isActive: false } });
      await db.user.update({ where: { id: removed.id }, data: { isDeleted: true, deletedAt: new Date() } });
      await debt(tenant, await supplier(tenant, 'Granja Alta'), reference);

      const offTenant = await fixtures.createTenant('aviso-negocio-inactivo');
      const deletedTenant = await fixtures.createTenant('aviso-negocio-borrado');
      for (const other of [offTenant, deletedTenant]) {
        await verify(other.owner);
        await debt(other, await supplier(other, 'Proveedor Apagado'), reference);
      }
      await db.organization.update({ where: { id: offTenant.organization.id }, data: { isActive: false } });
      await db.organization.update({ where: { id: deletedTenant.organization.id }, data: { isDeleted: true, deletedAt: new Date() } });

      const sender = new FakeSender();
      await run(sender, at('2027-01-04'));
      const recipients = [tenant.owner, second, tenant.admin, unconfirmed, inactive, revoked, removed, offTenant.owner, deletedTenant.owner];
      expect(recipients.map((member) => sender.triesFor(member.email).length)).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0]);
      expect((await deliveriesOf(tenant)).map((row) => row.userId).sort()).toEqual([tenant.owner.id, second.id].sort());
    });

    it('cada negocio recibe solo sus cuotas, y la fila de otro negocio no se ve', async () => {
      const other = await fixtures.createTenant('aviso-otro');
      await verify(other.owner);
      await debt(other, await supplier(other, 'Lácteos Pradera Verde'), { total: 80_000, plan: { frequency: 'ONCE', installment: null, firstDate: '2027-02-04' } });
      const sender = new FakeSender();
      await run(sender, at('2027-02-01'));
      await run(sender, at('2027-02-04'));
      const [first, second] = sender.to(other.owner.email);
      expect(first!.text).toContain('Lácteos Pradera Verde');
      expect(second!.text).toContain('Lácteos Pradera Verde');
      for (const message of sender.to(other.owner.email)) expect(message.text).not.toContain('Distribuidora La Sabana');
      expect(sender.to(reference808.owner.email).every((message) => !message.text.includes('Lácteos Pradera Verde'))).toBe(true);

      const visible = await runAsTenant(other.organization.id, () => prisma.noticeDelivery.findMany({ select: { organizationId: true } }));
      expect(visible.length).toBeGreaterThan(0);
      expect(new Set(visible.map((row) => row.organizationId))).toEqual(new Set([other.organization.id]));
    });
  });

  describe('qué trae', () => {
    it('el total vencido y el de los próximos 7 días son los del resumen de Cuentas por pagar', async () => {
      const tenant = await fixtures.createTenant('aviso-cifras');
      await verify(tenant.owner);
      const sabana = await supplier(tenant, 'Distribuidora La Sabana');
      const pradera = await supplier(tenant, 'Lácteos Pradera Verde');
      await debt(tenant, sabana, reference);
      const balance = await debt(tenant, pradera, {
        total: 450_500.5,
        kind: 'OPENING_BALANCE',
        plan: { frequency: 'ONCE', installment: null, firstDate: '2027-01-15' },
      });
      await debt(tenant, pradera, {
        total: 300_000,
        payments: [{ amount: 50_000, date: '2027-01-02' }],
        plan: { frequency: 'WEEKLY', installment: 100_000, firstDate: '2026-12-28' },
      });
      await debt(tenant, pradera, { total: 999_000, plan: null });

      const now = at('2027-01-11');
      const sender = new FakeSender();
      await run(sender, now);
      const summary = await runAsTenant(tenant.organization.id, () =>
        getAccountsPayableSummary(prisma, { userId: tenant.owner.id, organizationId: tenant.organization.id, role: 'OWNER', storeId: null }, now),
      );
      expect(summary.overdue).toBe(750_000);
      expect(summary.upcoming.amount).toBe(1_150_500.5);
      const [message] = sender.to(tenant.owner.email);
      expect(message!.subject).toBe(`${tenant.organization.name}: 6 cuotas por pagar a proveedores`);
      expect(message!.text).toContain('Vencido: $750.000 (3 cuotas)');
      expect(message!.text).toContain('Próximos 7 días, hasta el 18 de enero de 2027: $1.150.500,50 (3 cuotas)');
      expect(message!.text).toContain(`- Lácteos Pradera Verde, saldo inicial ${balance}: falta $450.500,50, vence el 15 de enero de 2027`);
      expect(message!.text).not.toContain('999.000');
    });

    it('cada bloque trae hasta 10 cuotas, la más vieja primero, y dice cuántas más hay', async () => {
      const tenant = await fixtures.createTenant('aviso-muchas');
      await verify(tenant.owner);
      await debt(tenant, await supplier(tenant, 'Granja Alta'), {
        total: 1_200_000,
        plan: { frequency: 'WEEKLY', installment: 100_000, firstDate: '2026-10-26' },
      });
      const sender = new FakeSender();
      await run(sender, at('2027-01-18'));
      const [message] = sender.to(tenant.owner.email);
      const lines = message!.text.split('\n').filter((line) => line.startsWith('- Granja Alta'));
      expect(lines).toHaveLength(10);
      expect(lines[0]).toContain('venció el 26 de octubre de 2026');
      expect(lines[9]).toContain('venció el 28 de diciembre de 2026');
      expect(message!.text).toContain('Y 2 cuotas más.');
      expect(message!.text).toContain('Vencido: $1.200.000 (12 cuotas)');
    });

    it('una compra sin plan no avisa, y una cuota pagada antes de las 7:00 a. m. tampoco', async () => {
      const tenant = await fixtures.createTenant('aviso-pagada');
      await verify(tenant.owner);
      const granja = await supplier(tenant, 'Granja Alta');
      await debt(tenant, granja, { total: 500_000, plan: null });
      await debt(tenant, granja, { ...reference, payments: [{ amount: 600_000, date: '2027-01-04' }] });
      const sender = new FakeSender();
      await run(sender, at('2027-01-04'));
      await run(sender, at('2027-01-05'));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);
      expect(await deliveriesOf(tenant)).toHaveLength(0);
    });
  });

  describe('cuando algo falla', () => {
    it('reintenta con la misma clave hasta que sale, y no vuelve a enviar', async () => {
      const tenant = await fixtures.createTenant('aviso-reintento');
      await verify(tenant.owner);
      await debt(tenant, await supplier(tenant, 'Granja Alta'), reference);
      const sender = new FakeSender();
      sender.failFor(tenant.owner.email, 2);
      for (const time of ['07:00', '07:05', '07:10', '07:15', '11:55']) await run(sender, at('2027-01-04', time));
      const tries = sender.triesFor(tenant.owner.email);
      expect(tries).toHaveLength(3);
      expect(new Set(tries.map((message) => message.idempotencyKey)).size).toBe(1);
      expect(sender.to(tenant.owner.email)).toHaveLength(1);
      const [row] = await deliveriesOf(tenant);
      expect(row).toMatchObject({ status: 'SENT', attempts: 3, providerId: expect.stringMatching(/^fake-/) });
    });

    it('a las 12:00 m. deja de intentar y ese día se salta', async () => {
      const tenant = await fixtures.createTenant('aviso-mediodia');
      await verify(tenant.owner);
      await debt(tenant, await supplier(tenant, 'Granja Alta'), reference);
      const sender = new FakeSender();
      sender.failFor(tenant.owner.email, 1000);
      for (const time of ['07:00', '09:00', '11:59', '12:00', '15:00']) await run(sender, at('2027-01-04', time));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(3);
      expect(sender.to(tenant.owner.email)).toHaveLength(0);
      const [row] = await deliveriesOf(tenant);
      expect(row).toMatchObject({ status: 'FAILED', attempts: 3, providerId: null });
      await run(new FakeSender(), at('2027-01-06'));
      expect((await deliveriesOf(tenant)).map((delivery) => delivery.day.toISOString().slice(0, 10))).toEqual(['2027-01-04']);
    });

    it('dos tareas a la vez envían un solo correo', async () => {
      const tenant = await fixtures.createTenant('aviso-carrera');
      await verify(tenant.owner);
      await debt(tenant, await supplier(tenant, 'Granja Alta'), reference);
      const sender = new FakeSender(1500);
      await Promise.all([run(sender, at('2027-01-04')), run(sender, at('2027-01-04')), run(sender, at('2027-01-04', '07:01'))]);
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(1);
      expect(await deliveriesOf(tenant)).toHaveLength(1);
    });

    it('si la API se cae en pleno envío, la otra copia espera y reenvía con la misma clave', async () => {
      const tenant = await fixtures.createTenant('aviso-caida');
      await verify(tenant.owner);
      await debt(tenant, await supplier(tenant, 'Granja Alta'), reference);
      const claim = await runAsTenant(tenant.organization.id, () =>
        claimNoticeDelivery(prisma, { organizationId: tenant.organization.id, userId: tenant.owner.id, day: '2027-01-04', kind: 'DUE_NOTICE' }, at('2027-01-04')),
      );
      expect(claim).not.toBeNull();
      const sender = new FakeSender();
      await run(sender, at('2027-01-04', '07:02'));
      expect(sender.triesFor(tenant.owner.email)).toHaveLength(0);
      await run(sender, at('2027-01-04', '07:06'));
      expect(sender.to(tenant.owner.email).map((message) => message.idempotencyKey)).toEqual([`notice-delivery/${claim!.id}`]);
    });
  });

  describe('la hora de cada reserva', () => {
    const twoOwners = async (label: string) => {
      const tenant = await fixtures.createTenant(label);
      const second = await owner(tenant, `${label}-socio`);
      await verify(tenant.owner);
      await verify(second);
      await debt(tenant, await supplier(tenant, 'Granja Alta'), reference);
      return { tenant, second };
    };

    it('una vuelta que pasa de las 12:00 m. no reserva ni envía después', async () => {
      const { tenant, second } = await twoOwners('aviso-vuelta-larga');
      let now = at('2027-01-04', '11:59');
      const sender = new FakeSender();
      const slow: EmailSender = {
        send: async (message) => {
          now = at('2027-01-04', '12:00');
          return sender.send(message);
        },
      };
      await runDueNotices({ sender: slow, webUrl: WEB_URL, logger, clock: () => now });
      expect([tenant.owner, second].map((member) => sender.triesFor(member.email).length)).toEqual([1, 0]);
      expect((await deliveriesOf(tenant)).map((row) => row.userId)).toEqual([tenant.owner.id]);
    });

    it('cada reserva dura 5 minutos desde que se toma, no desde que empezó la vuelta', async () => {
      const { tenant, second } = await twoOwners('aviso-reserva-tardia');
      let now = at('2027-01-04', '07:00');
      const sender = new FakeSender();
      let rival: Promise<unknown> = Promise.resolve();
      const slow: EmailSender = {
        send: async (message) => {
          if (message.to === tenant.owner.email) now = at('2027-01-04', '07:10');
          if (message.to === second.email) {
            rival = runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => at('2027-01-04', '07:12') });
            await rival;
          }
          return sender.send(message);
        },
      };
      await runDueNotices({ sender: slow, webUrl: WEB_URL, logger, clock: () => now });
      await rival;
      expect(sender.triesFor(second.email)).toHaveLength(1);
      expect(sender.to(second.email)).toHaveLength(1);
      const rows = await deliveriesOf(tenant);
      expect(rows.map((row) => [row.status, row.attempts, row.sentAt?.toISOString()])).toEqual([
        ['SENT', 1, at('2027-01-04', '07:10').toISOString()],
        ['SENT', 1, at('2027-01-04', '07:10').toISOString()],
      ]);
    });
  });

  describe('lo que se guarda y se registra', () => {
    it('la fila no guarda el contenido del correo', async () => {
      const columns = await db.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns WHERE table_name = 'notice_deliveries' ORDER BY ordinal_position`;
      expect(columns.map((column) => column.column_name)).toEqual([
        'id',
        'organization_id',
        'user_id',
        'day',
        'kind',
        'status',
        'attempts',
        'locked_until',
        'provider_id',
        'sent_at',
        'created_at',
        'updated_at',
      ]);
    });

    it('los registros de la API no traen correos, enlaces ni montos', () => {
      expect(logLines.length).toBeGreaterThan(0);
      const log = logLines.join('');
      expect(log).not.toMatch(/@pos\.test|https?:|\$|600\.000/);
    });
  });
});
