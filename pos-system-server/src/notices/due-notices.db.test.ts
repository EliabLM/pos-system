import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pino } from 'pino';
import { getAccountsPayableSummary } from '@pos/core/accounts-payable';
import { getLoansSummary } from '@pos/core/loans';
import { runAsTenant } from '@pos/core/tenant';
import { prisma } from '@pos/core/db';
import { claimNoticeDelivery } from '@pos/core/due-notices';
import { noticeUnsubscribeLinks, noticeUnsubscribeToken } from '@pos/core/notice-unsubscribe';
import { createApp } from '../app.js';
import { createTenantFixtures, type Member, type Tenant } from '../test/fixtures.js';
import type { EmailSender } from './email-sender.js';
import { FakeSender } from '../test/fake-sender.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => new Date(Date.parse(`${from}T00:00:00.000Z`) + index * 86_400_000).toISOString().slice(0, 10));

describe('Aviso de vencimientos por correo', { timeout: 30_000 }, () => {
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
        `${organization}: 1 cuota por vencer`,
        `${organization}: 2 cuotas por vencer`,
        `${organization}: 1 cuota vencida y 1 por vencer`,
        `${organization}: 1 cuota vencida y 1 por vencer`,
        `${organization}: 1 cuota vencida y 1 por vencer`,
        `${organization}: 2 cuotas vencidas`,
        `${organization}: 2 cuotas vencidas`,
      ]);
      expect(sent.every((message) => !message.subject.includes('$'))).toBe(true);
      expect(sent.map((message) => message.idempotencyKey)).toEqual(deliveries.map((row) => `notice-delivery/${row.id}`));

      const unsubscribe = noticeUnsubscribeLinks(WEB_URL, noticeUnsubscribeToken(reference808.owner.id, reference808.organization.id));
      expect(sent[0]!.text).toBe(
        [
          `POS Ágil · Aviso de vencimientos · ${organization}`,
          '',
          `Buenos días. Esto es lo que ${organization} tiene por pagar a sus proveedores hoy, viernes 1 de enero.`,
          '',
          'VENCIDO: $ 0 (sin cuotas vencidas)',
          '',
          'PRÓXIMOS 7 DÍAS: $ 600.000 (1 cuota, del 1 al 8 de enero)',
          `- Distribuidora La Sabana · Compra ${referenceNumber} · vence el lun 4 ene · $ 600.000`,
          '',
          `Ver cuentas por pagar: ${WEB_URL}/dashboard/accounts-payable`,
          '',
          '--',
          `Le llega este aviso porque es propietario de ${organization} en POS Ágil. Las cifras son las de hoy a las 7:00 a. m.; si ya pagó algo después, no se ve aquí.`,
          `Dejar de recibir este aviso: ${unsubscribe.page}`,
        ].join('\n'),
      );
      expect(sent[2]!.text).toContain('VENCIDO: $ 600.000 (1 cuota, primero la más vieja)');
      expect(sent[2]!.text).toContain(`- Distribuidora La Sabana · Compra ${referenceNumber} · venció el 4 ene · $ 600.000`);
      expect(sent[5]!.text).toContain('VENCIDO: $ 1.200.000 (2 cuotas, primero la más vieja)');
      expect(sent[6]!.text).toContain('VENCIDO: $ 1.200.000 (2 cuotas, primero la más vieja)');
      expect(sent[0]!.html).toContain(`href="${WEB_URL}/dashboard/accounts-payable"`);
      expect(sent[0]!.html).toContain('Ver cuentas por pagar');
      expect(sent[0]!.html).toContain(`href="${unsubscribe.page}"`);
      expect(sent.every((message) => message.headers?.['List-Unsubscribe'] === `<${unsubscribe.oneClick}>`)).toBe(true);
    });
  });

  describe('a quién le llega', () => {
    it('a cada propietario activo con el correo confirmado; al que no lo confirmó, solo la confirmación', async () => {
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
      expect(recipients.map((member) => sender.triesFor(member.email).length)).toEqual([1, 1, 0, 1, 0, 0, 0, 0, 0]);
      expect(sender.to(unconfirmed.email)[0]!.subject).toBe(`Confirme su correo para el aviso de vencimientos de ${tenant.organization.name}`);
      expect((await deliveriesOf(tenant)).map((row) => [row.userId, row.kind]).sort()).toEqual(
        [
          [tenant.owner.id, 'DUE_NOTICE'],
          [second.id, 'DUE_NOTICE'],
          [unconfirmed.id, 'EMAIL_CONFIRMATION'],
        ].sort(),
      );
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
      expect(message!.subject).toBe(`${tenant.organization.name}: 3 cuotas vencidas y 3 por vencer`);
      expect(message!.text).toContain('VENCIDO: $ 750.000 (3 cuotas, primero la más vieja)');
      expect(message!.text).toContain('PRÓXIMOS 7 DÍAS: $ 1.150.500,50 (3 cuotas, del 11 al 18 de enero)');
      expect(message!.text).toContain(`- Lácteos Pradera Verde · Saldo inicial ${balance} · vence el vie 15 ene · $ 450.500,50`);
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
      expect(lines[0]).toContain('venció el 26 oct');
      expect(lines[9]).toContain('venció el 28 dic');
      expect(message!.text).toContain('Y 2 cuotas más vencidas. Véalas todas en Cuentas por pagar.');
      expect(message!.text).toContain('VENCIDO: $ 1.200.000 (12 cuotas, primero la más vieja)');
      expect(message!.subject).toBe(`${tenant.organization.name}: 12 cuotas vencidas`);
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

  describe('préstamos en el aviso (#836)', () => {
    const efrain = 'Don Efraín Rojas';

    const loan = async (
      tenant: Tenant,
      lender: string,
      plan: { frequency: 'DAILY' | 'MONTHLY'; installments: number; installment: number; total: number; firstDate: string },
      principal: number,
      options: { paid?: number; deleted?: boolean } = {},
    ) => {
      const created = await db.loan.create({
        data: {
          organizationId: tenant.organization.id,
          lender,
          principal,
          loanDate: asDate('2027-03-01'),
          planKind: 'EQUAL',
          planFrequency: plan.frequency,
          planInstallments: plan.installments,
          planInstallment: plan.installment,
          planTotal: plan.total,
          planFirstDate: asDate(plan.firstDate),
          createdById: tenant.owner.id,
          isDeleted: options.deleted ?? false,
        },
      });
      if (options.paid) {
        const method =
          (await db.paymentMethod.findFirst({ where: { organizationId: tenant.organization.id, name: 'Transferencia' } })) ??
          (await db.paymentMethod.create({ data: { organizationId: tenant.organization.id, name: 'Transferencia', type: 'TRANSFER' } }));
        await db.loanPayment.create({
          data: {
            organizationId: tenant.organization.id,
            loanId: created.id,
            paymentDate: asDate('2027-03-01'),
            amount: options.paid,
            paymentMethodId: method.id,
            createdById: tenant.owner.id,
          },
        });
      }
    };

    const daily = (firstDate: string) => ({ frequency: 'DAILY' as const, installments: 60, installment: 20_000, total: 1_200_000, firstDate });
    const bank = { frequency: 'MONTHLY' as const, installments: 12, installment: 1_000_000, total: 12_000_000, firstDate: '2027-03-15' };

    const sentOn = async (tenant: Tenant, from: string, count: number) => {
      const sender = new FakeSender();
      const sentDays: string[] = [];
      for (const day of days(from, count)) {
        const before = sender.to(tenant.owner.email).length;
        await run(sender, at(day));
        if (sender.to(tenant.owner.email).length > before) sentDays.push(day);
      }
      return { sender, sentDays, messages: sender.to(tenant.owner.email) };
    };

    it('un préstamo diario al día no genera correo ni el día que vence la cuota sin cubrir', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-aldia');
      await verify(tenant.owner);
      await loan(tenant, efrain, daily('2027-03-03'), 1_000_000, { paid: 260_000 });
      const { sentDays, messages } = await sentOn(tenant, '2027-03-03', 14);
      expect(sentDays).toEqual([]);
      expect(messages).toEqual([]);
      const late = await sentOn(tenant, '2027-03-17', 1);
      expect(late.sentDays).toEqual(['2027-03-17']);
      expect(late.messages[0]!.subject).toBe(`${tenant.organization.name}: 1 cuota vencida y 8 por vencer`);
    });

    it('recién atrasado avisa al día siguiente, atrasado varios días solo los lunes', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-atraso');
      await verify(tenant.owner);
      await loan(tenant, efrain, daily('2027-03-03'), 1_000_000);
      const { sentDays, messages } = await sentOn(tenant, '2027-03-03', 14);
      expect(sentDays).toEqual(['2027-03-04', '2027-03-08', '2027-03-15']);
      const organization = tenant.organization.name;
      expect(messages.map((message) => message.subject)).toEqual([
        `${organization}: 1 cuota vencida y 8 por vencer`,
        `${organization}: 5 cuotas vencidas y 8 por vencer`,
        `${organization}: 12 cuotas vencidas y 8 por vencer`,
      ]);
      expect(messages.every((message) => !message.subject.includes('$'))).toBe(true);
      expect(messages[0]!.text).toContain('tiene por pagar de sus préstamos hoy, jueves 4 de marzo.');
      expect(messages[0]!.text).toContain('PRÉSTAMOS · VENCIDO: $ 20.000 (1 cuota, primero la más vieja)');
      expect(messages[0]!.text).toContain(`- ${efrain} · Cuota diaria · venció el 3 mar · $ 20.000`);
      expect(messages[0]!.text).toContain('PRÉSTAMOS · PRÓXIMOS 7 DÍAS: $ 160.000 (8 cuotas, del 4 al 11 de marzo)');
      expect(messages[0]!.text).toContain(`- ${efrain} · 8 cuotas diarias de $ 20.000 · del 4 al 11 mar · $ 160.000`);
      expect(messages[2]!.text).toContain('PRÉSTAMOS · VENCIDO: $ 240.000 (12 cuotas, primero la más vieja)');
      expect(messages[2]!.text).toContain(`- ${efrain} · 12 cuotas diarias de $ 20.000 · del 3 al 14 mar · $ 240.000`);
      expect(messages[2]!.text).toContain(`Ver préstamos: ${WEB_URL}/dashboard/loans`);
      expect(messages[2]!.text).not.toContain('Ver cuentas por pagar');
      expect(messages[2]!.html).toContain(`href="${WEB_URL}/dashboard/loans"`);
      const rows = await deliveriesOf(tenant);
      expect(rows.map((row) => [row.day.toISOString().slice(0, 10), row.kind, row.status])).toEqual([
        ['2027-03-04', 'DUE_NOTICE', 'SENT'],
        ['2027-03-08', 'DUE_NOTICE', 'SENT'],
        ['2027-03-15', 'DUE_NOTICE', 'SENT'],
      ]);
    });

    it('una cuota mensual sigue las reglas: 3 días antes, el día, el día siguiente y el lunes', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-banco');
      await verify(tenant.owner);
      await loan(tenant, 'Banco del Valle', bank, 10_000_000);
      const { sentDays, messages } = await sentOn(tenant, '2027-03-10', 14);
      expect(sentDays).toEqual(['2027-03-12', '2027-03-15', '2027-03-16', '2027-03-22']);
      const organization = tenant.organization.name;
      expect(messages.map((message) => message.subject)).toEqual([
        `${organization}: 1 cuota por vencer`,
        `${organization}: 1 cuota por vencer`,
        `${organization}: 1 cuota vencida`,
        `${organization}: 1 cuota vencida`,
      ]);
      expect(messages[0]!.text).toContain('- Banco del Valle · Cuota mensual · vence el lun 15 mar · $ 1.000.000');
      expect(messages[2]!.text).toContain('- Banco del Valle · Cuota mensual · venció el 15 mar · $ 1.000.000');
    });

    it('un día con proveedores y préstamos sale un solo correo con las cuotas de los dos', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-mixto');
      await verify(tenant.owner);
      const number = await debt(tenant, await supplier(tenant, 'Distribuidora La Sabana'), {
        total: 1_200_000,
        plan: { frequency: 'WEEKLY', installment: 600_000, firstDate: '2027-03-08' },
      });
      await loan(tenant, efrain, daily('2027-03-08'), 1_000_000);
      const sender = new FakeSender();
      await run(sender, at('2027-03-08'));
      await run(sender, at('2027-03-08', '09:30'));
      const messages = sender.to(tenant.owner.email);
      expect(messages).toHaveLength(1);
      expect(await deliveriesOf(tenant)).toHaveLength(1);
      const [message] = messages;
      expect(message!.subject).toBe(`${tenant.organization.name}: 10 cuotas por vencer`);
      expect(message!.text).toContain('tiene por pagar a sus proveedores y de sus préstamos hoy, lunes 8 de marzo.');
      expect(message!.text).toContain('PRÓXIMOS 7 DÍAS: $ 1.200.000 (2 cuotas, del 8 al 15 de marzo)');
      expect(message!.text).toContain(`- Distribuidora La Sabana · Compra ${number} · vence el lun 8 mar · $ 600.000`);
      expect(message!.text).toContain('PRÉSTAMOS · PRÓXIMOS 7 DÍAS: $ 160.000 (8 cuotas, del 8 al 15 de marzo)');
      expect(message!.text).toContain(`Ver cuentas por pagar: ${WEB_URL}/dashboard/accounts-payable`);
      expect(message!.text).toContain(`Ver préstamos: ${WEB_URL}/dashboard/loans`);
    });

    it('las cifras de préstamos del correo son las del Panel', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-panel');
      await verify(tenant.owner);
      await loan(tenant, efrain, daily('2027-03-03'), 1_000_000, { paid: 40_000 });
      await loan(tenant, 'Banco del Valle', bank, 10_000_000);
      const now = at('2027-03-15');
      const summary = await runAsTenant(tenant.organization.id, () =>
        getLoansSummary(prisma, { userId: tenant.owner.id, organizationId: tenant.organization.id, role: 'OWNER', storeId: null }, now),
      );
      expect(summary.overdue.amount).toBe(200_000);
      expect(summary.upcoming.amount).toBe(1_160_000);
      const sender = new FakeSender();
      await run(sender, now);
      const [message] = sender.to(tenant.owner.email);
      expect(message!.subject).toBe(`${tenant.organization.name}: 10 cuotas vencidas y 9 por vencer`);
      expect(message!.text).toContain('PRÉSTAMOS · VENCIDO: $ 200.000 (10 cuotas, primero la más vieja)');
      expect(message!.text).toContain('PRÉSTAMOS · PRÓXIMOS 7 DÍAS: $ 1.160.000 (9 cuotas, del 15 al 22 de marzo)');
    });

    it('cada negocio ve solo sus préstamos, y el administrador, un préstamo borrado o uno pagado no generan correo', async () => {
      const mine = await fixtures.createTenant('aviso-pres-aislado');
      const other = await fixtures.createTenant('aviso-pres-ajeno');
      await verify(mine.owner);
      await verify(other.owner);
      await verify(other.admin);
      await loan(other, efrain, daily('2027-03-03'), 1_000_000);
      await loan(mine, 'Banco del Valle', bank, 10_000_000);
      await loan(mine, 'Prestamista Borrado', daily('2027-03-03'), 1_000_000, { deleted: true });
      await loan(mine, 'Prestamista Pagado', daily('2027-03-03'), 1_000_000, { paid: 1_200_000 });
      const sender = new FakeSender();
      for (const day of days('2027-03-04', 20)) await run(sender, at(day));
      expect(sender.to(other.admin.email)).toEqual([]);
      for (const message of sender.to(mine.owner.email)) {
        expect(message.text).not.toContain(efrain);
        expect(message.text).not.toContain('Prestamista Borrado');
      }
      expect(sender.to(mine.owner.email).map((message) => message.subject)).toEqual([
        `${mine.organization.name}: 1 cuota por vencer`,
        `${mine.organization.name}: 1 cuota por vencer`,
        `${mine.organization.name}: 1 cuota vencida`,
        `${mine.organization.name}: 1 cuota vencida`,
      ]);
      for (const message of sender.to(other.owner.email)) expect(message.text).not.toContain('Banco del Valle');
    });

    it('un préstamo sin plan no entra al correo ni lo dispara', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-sinplan');
      await verify(tenant.owner);
      await db.loan.create({
        data: { organizationId: tenant.organization.id, lender: 'Familiar', principal: 5_000_000, loanDate: asDate('2027-03-01'), createdById: tenant.owner.id },
      });
      const { sentDays } = await sentOn(tenant, '2027-03-02', 20);
      expect(sentDays).toEqual([]);
      await loan(tenant, 'Banco del Valle', bank, 10_000_000);
      const withPlan = await sentOn(tenant, '2027-03-12', 1);
      expect(withPlan.messages[0]!.text).not.toContain('Familiar');
    });

    it('quien no confirmó su correo recibe la confirmación el día en que le tocaría un aviso de préstamos', async () => {
      const tenant = await fixtures.createTenant('aviso-pres-sinconfirmar');
      await loan(tenant, 'Banco del Valle', bank, 10_000_000);
      const sender = new FakeSender();
      await run(sender, at('2027-03-11'));
      expect(sender.to(tenant.owner.email)).toEqual([]);
      await run(sender, at('2027-03-12'));
      const [message] = sender.to(tenant.owner.email);
      expect(message!.subject).toBe(`Confirme su correo para el aviso de vencimientos de ${tenant.organization.name}`);
      expect(message!.text).not.toContain('1.000.000');
      expect((await deliveriesOf(tenant)).map((row) => row.kind)).toEqual(['EMAIL_CONFIRMATION']);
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
