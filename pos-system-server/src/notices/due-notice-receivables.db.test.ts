import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { businessDayKey, businessDayStart } from '@pos/core/business-day';
import { createApp } from '../app.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import { FakeSender } from '../test/fake-sender.js';
import { runDueNotices } from './due-notice-job.js';

const WEB_URL = 'https://pos.ejemplo.test';
const at = (day: string, time = '07:00') => new Date(`${day}T${time}:00.000-05:00`);
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const plusDays = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + count * 86_400_000).toISOString().slice(0, 10);
const days = (from: string, count: number) => Array.from({ length: count }, (_, index) => plusDays(from, index));
const PRIORITY_DAY = '2027-06-15';

interface Shop {
  tenant: Tenant;
  storeId: string;
  sellerId: string;
  shiftId: string;
  cashId: string;
  creditId: string;
}

describe('Aviso de vencimientos con ventas por cobrar (#887)', { timeout: 120_000 }, () => {
  const app = createApp({ webUrl: WEB_URL });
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

  const run = (sender: FakeSender, now: Date, dailyLimit?: number) =>
    runDueNotices({ sender, webUrl: WEB_URL, logger, clock: () => now, ...(dailyLimit === undefined ? {} : { dailyLimit }) });

  const verify = (member: Member) => db.user.update({ where: { id: member.id }, data: { emailVerified: true, emailVerifiedAt: at('2026-12-01') } });

  const shopOf = async (label: string, { confirmed = true }: { confirmed?: boolean } = {}): Promise<Shop> => {
    const tenant = await fixtures.createTenant(label);
    if (confirmed) await verify(tenant.owner);
    const organizationId = tenant.organization.id;
    const register = await db.cashRegister.create({ data: { organizationId, storeId: tenant.store.id, name: `Caja ${label}` } });
    const shift = await db.cashShift.create({ data: { organizationId, cashRegisterId: register.id, openedById: tenant.owner.id, base: 0 } });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } });
    const credit = await db.paymentMethod.create({ data: { organizationId, name: 'Crédito', type: 'CREDIT' } });
    return { tenant, storeId: tenant.store.id, sellerId: seller.id, shiftId: shift.id, cashId: cash.id, creditId: credit.id };
  };

  const customer = async (shop: Shop, firstName: string, lastName: string) =>
    (
      await db.customer.create({
        data: {
          organizationId: shop.tenant.organization.id,
          firstName,
          lastName,
          phone: '3001234567',
          document: `CC-${++numbers}-998877`,
        },
      })
    ).id;

  const sell = async (
    shop: Shop,
    {
      customerId,
      due,
      total,
      paid = 0,
      creditPaid = 0,
      status = 'PENDING',
      storeId = shop.storeId,
    }: {
      customerId: string | null;
      due: string;
      total: number;
      paid?: number;
      creditPaid?: number;
      status?: 'PENDING' | 'OVERDUE' | 'PAID' | 'CANCELLED';
      storeId?: string;
    },
  ) => {
    const organizationId = shop.tenant.organization.id;
    numbers += 1;
    const sale = await db.sale.create({
      data: {
        organizationId,
        storeId,
        saleNumber: `V-887-${numbers}`,
        customerId,
        userId: shop.tenant.owner.id,
        sellerId: shop.sellerId,
        shiftId: shop.shiftId,
        subtotal: total,
        total,
        status,
        saleDate: at(plusDays(due, -30), '10:00'),
        dueDate: businessDayStart(due),
      },
    });
    for (const [amount, paymentMethodId] of [
      [paid, shop.cashId],
      [creditPaid, shop.creditId],
    ] as const) {
      if (amount > 0) {
        await db.salePayment.create({ data: { organizationId, saleId: sale.id, paymentMethodId, shiftId: shop.shiftId, amount } });
      }
    }
    return sale.id;
  };

  const touched = () => [...days('2027-01-04', 99), PRIORITY_DAY, '2027-05-10', businessDayKey(new Date())].map(asDate);

  beforeAll(async () => {
    await db.emailQuota.deleteMany({ where: { day: { in: touched() } } });
  });

  afterAll(async () => {
    await fixtures.cleanUp();
    await db.emailQuota.deleteMany({ where: { day: { in: touched() } } });
  });

  describe('ejemplo de referencia de #882', () => {
    let shop: Shop;

    beforeAll(async () => {
      shop = await shopOf('cobro-ref');
      await sell(shop, { customerId: await customer(shop, 'Marta', 'Gómez'), due: '2027-01-05', total: 100_000 });
      await sell(shop, { customerId: await customer(shop, 'Luis', 'Herrera'), due: '2027-01-07', total: 80_000 });
    });

    it('sale día por día solo los días de la tabla, hasta el día 90 de vencida', async () => {
      const sender = new FakeSender(0);
      for (const day of days('2027-01-04', 99)) await run(sender, at(day));
      const deliveries = await db.noticeDelivery.findMany({
        where: { organizationId: shop.tenant.organization.id },
        orderBy: { day: 'asc' },
      });
      const mondays = days('2027-01-11', 85).filter((day) => asDate(day).getUTCDay() === 1);
      expect(deliveries.map((row) => row.day.toISOString().slice(0, 10))).toEqual(['2027-01-06', '2027-01-08', ...mondays]);
      expect(mondays.at(-1)).toBe('2027-04-05');
      expect(deliveries.every((row) => row.status === 'SENT')).toBe(true);

      const [wednesday, friday] = sender.to(shop.tenant.owner.email);
      expect(wednesday!.subject).toBe(`${shop.tenant.organization.name}: 1 cliente con pagos vencidos`);
      expect(wednesday!.text).toContain('VENCIDO: $ 100.000 (1 venta de 1 cliente, primero la deuda más vieja)');
      expect(wednesday!.text).toContain('- Marta Gómez · 1 venta · venció el 5 ene · $ 100.000');
      expect(wednesday!.text).toContain('PRÓXIMOS 7 DÍAS: $ 80.000 (1 venta de 1 cliente, del 6 al 13 de enero)');
      expect(wednesday!.text).toContain('- Luis Herrera · 1 venta · vence el jue 7 ene · $ 80.000');
      expect(wednesday!.text).not.toContain('proveedores');
      expect(friday!.subject).toBe(`${shop.tenant.organization.name}: 2 clientes con pagos vencidos`);
      expect(friday!.text).toContain('VENCIDO: $ 180.000 (2 ventas de 2 clientes, primero la deuda más vieja)');
      expect(friday!.text).toContain(`Ver cuentas por cobrar: ${WEB_URL}/dashboard/accounts-receivable`);
    });

    it('el 12 de abril, si sale por una cuota a un proveedor, trae también los $180.000', async () => {
      const supplier = await db.supplier.create({ data: { organizationId: shop.tenant.organization.id, name: 'Granja Alta', taxId: 'NIT-887-1' } });
      await db.purchase.create({
        data: {
          organizationId: shop.tenant.organization.id,
          supplierId: supplier.id,
          purchaseNumber: 'COMP-88701',
          total: 300_000,
          status: 'RECEIVED',
          kind: 'PURCHASE',
          paymentsTracked: true,
          planFrequency: 'ONCE',
          planInstallment: null,
          planFirstDate: asDate('2027-04-15'),
          receivedDate: asDate('2027-03-20'),
        },
      });
      const sender = new FakeSender(0);
      await run(sender, at('2027-04-12'));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.subject).toBe(`${shop.tenant.organization.name}: 1 cuota por vencer y 2 clientes con pagos vencidos`);
      expect(message!.text).toContain('PRÓXIMOS 7 DÍAS: $ 300.000 (1 cuota, del 12 al 19 de abril)');
      expect(message!.text).toContain('VENCIDO: $ 180.000 (2 ventas de 2 clientes, primero la deuda más vieja)');
    });
  });

  describe('qué trae el bloque Por cobrar a clientes', () => {
    it('el total vencido es el de la API de ventas filtrada por vencidas, con abonos, clientes desactivados, tiendas cerradas y sin cliente', async () => {
      const today = businessDayKey(new Date());
      const shop = await shopOf('cobro-misma-cifra');
      const organizationId = shop.tenant.organization.id;
      const closed = await db.store.create({ data: { organizationId, name: 'Tienda cerrada', address: 'Calle 9', isActive: false } });
      const rosa = await customer(shop, 'Rosa', 'Díaz');
      const jorge = await customer(shop, 'Jorge', 'Pineda');
      const carmen = await customer(shop, 'Carmen', 'Ruiz');
      await sell(shop, { customerId: rosa, due: plusDays(today, -20), total: 300_000, paid: 50_000 });
      await sell(shop, { customerId: rosa, due: plusDays(today, -5), total: 200_000, creditPaid: 200_000 });
      await sell(shop, { customerId: rosa, due: plusDays(today, 2), total: 70_000 });
      await sell(shop, { customerId: null, due: plusDays(today, -12), total: 90_000 });
      await sell(shop, { customerId: null, due: plusDays(today, -3), total: 10_000, status: 'OVERDUE' });
      await sell(shop, { customerId: jorge, due: plusDays(today, -1), total: 120_000, storeId: closed.id });
      await sell(shop, { customerId: carmen, due: plusDays(today, -8), total: 40_000 });
      await db.customer.update({ where: { id: carmen }, data: { isActive: false, isDeleted: true, deletedAt: new Date() } });
      await sell(shop, { customerId: jorge, due: plusDays(today, -2), total: 500_000, status: 'CANCELLED' });
      await sell(shop, { customerId: jorge, due: plusDays(today, -2), total: 60_000, paid: 60_000, status: 'PAID' });
      await sell(shop, { customerId: carmen, due: plusDays(today, -4), total: 30_000, paid: 30_000 });
      await sell(shop, { customerId: jorge, due: plusDays(today, 8), total: 999_000 });

      const sender = new FakeSender(0);
      await run(sender, at(today));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.subject).toBe(`${shop.tenant.organization.name}: 4 clientes con pagos vencidos`);
      const lines = message!.text.split('\n');
      const overdueAt = lines.findIndex((line) => line.startsWith('VENCIDO'));
      expect(lines[overdueAt]).toBe('VENCIDO: $ 710.000 (6 ventas de 4 clientes, primero la deuda más vieja)');
      expect(lines.slice(overdueAt + 1, overdueAt + 5).map((line) => line.replace(/ el .* ·/, ' ·'))).toEqual([
        '- Rosa Díaz · 2 ventas · la más vieja venció · $ 450.000',
        '- Sin cliente · 2 ventas · la más vieja venció · $ 100.000',
        '- Carmen Ruiz · 1 venta · venció · $ 40.000',
        '- Jorge Pineda · 1 venta · venció · $ 120.000',
      ]);
      const upcomingAt = lines.findIndex((line) => line.startsWith('PRÓXIMOS 7 DÍAS'));
      expect(lines[upcomingAt]).toMatch(/^PRÓXIMOS 7 DÍAS: \$ 70\.000 \(1 venta de 1 cliente, /);
      expect(lines[upcomingAt + 1]).toMatch(/^- Rosa Díaz · 1 venta · vence el .* · \$ 70\.000$/);
      expect(message!.text).not.toContain('999.000');
      expect(message!.text).not.toContain('500.000');
      expect(message!.html).toContain('$ 710.000');
      for (const body of [message!.text, message!.html]) expect(body).not.toMatch(/3001234567|998877/);

      const api = await request(app).get('/api/v1/sales').query({ status: 'OVERDUE' }).set('cookie', await signIn(app, shop.tenant.owner.email));
      expect(api.status).toBe(200);
      expect(api.body.overdue.total).toBe(710_000);
    });

    it('una venta que vence justo dentro de 7 días entra y la de 8 no; una venta o un abono borrados no cuentan', async () => {
      const shop = await shopOf('cobro-bordes');
      const day = '2027-05-10';
      const ana = await customer(shop, 'Ana', 'Borde');
      const beto = await customer(shop, 'Beto', 'Borde');
      const ciro = await customer(shop, 'Ciro', 'Borde');
      await sell(shop, { customerId: ana, due: plusDays(day, 7), total: 31_000 });
      await sell(shop, { customerId: beto, due: plusDays(day, 8), total: 47_000 });
      await sell(shop, { customerId: ciro, due: plusDays(day, -2), total: 15_000 });
      const deletedSale = await sell(shop, { customerId: beto, due: plusDays(day, -3), total: 99_000 });
      await db.sale.update({ where: { id: deletedSale }, data: { isDeleted: true, deletedAt: new Date() } });
      const forgiven = await sell(shop, { customerId: ciro, due: plusDays(day, -4), total: 20_000 });
      await db.salePayment.create({
        data: {
          organizationId: shop.tenant.organization.id,
          saleId: forgiven,
          paymentMethodId: shop.cashId,
          shiftId: shop.shiftId,
          amount: 20_000,
          isDeleted: true,
          deletedAt: new Date(),
        },
      });
      const sender = new FakeSender(0);
      await run(sender, at(day));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.subject).toBe(`${shop.tenant.organization.name}: 1 cliente con pagos vencidos`);
      expect(message!.text).toContain('VENCIDO: $ 35.000 (2 ventas de 1 cliente, primero la deuda más vieja)');
      expect(message!.text).toContain('- Ciro Borde · 2 ventas · la más vieja venció el 6 may · $ 35.000');
      expect(message!.text).toContain('PRÓXIMOS 7 DÍAS: $ 31.000 (1 venta de 1 cliente, del 10 al 17 de mayo)');
      expect(message!.text).toContain('- Ana Borde · 1 venta · vence el lun 17 may · $ 31.000');
      expect(message!.text).not.toMatch(/Beto|47\.000|99\.000/);
    });

    it('trae hasta 10 clientes por bloque, el de la venta más vieja primero, y dice cuántos más hay', async () => {
      const shop = await shopOf('cobro-muchos');
      const names = ['Ana', 'Beto', 'Ciro', 'Dora', 'Eva', 'Fito', 'Gina', 'Hugo', 'Inés', 'Juan', 'Kike', 'Lola'];
      for (const [index, name] of names.entries()) {
        await sell(shop, { customerId: await customer(shop, name, 'Ruiz'), due: plusDays('2027-03-01', -index), total: 10_000 });
      }
      const sender = new FakeSender(0);
      await run(sender, at('2027-03-08'));
      const [message] = sender.to(shop.tenant.owner.email);
      const rows = message!.text.split('\n').filter((line) => line.startsWith('- '));
      expect(rows.map((line) => line.split(' · ')[0])).toEqual(
        ['Lola', 'Kike', 'Juan', 'Inés', 'Hugo', 'Gina', 'Fito', 'Eva', 'Dora', 'Ciro'].map((name) => `- ${name} Ruiz`),
      );
      expect(message!.text).toContain('VENCIDO: $ 120.000 (12 ventas de 12 clientes, primero la deuda más vieja)');
      expect(message!.text).toContain('Y 2 clientes más con ventas vencidas. Véalos todos en Cuentas por cobrar.');
    });

    it('un negocio sin ventas por cobrar recibe el mismo correo de siempre', async () => {
      const shop = await shopOf('cobro-sin-ventas');
      await sell(shop, { customerId: null, due: '2027-03-05', total: 50_000, paid: 50_000, status: 'PAID' });
      const supplier = await db.supplier.create({ data: { organizationId: shop.tenant.organization.id, name: 'Granja Alta', taxId: 'NIT-887-2' } });
      await db.purchase.create({
        data: {
          organizationId: shop.tenant.organization.id,
          supplierId: supplier.id,
          purchaseNumber: 'COMP-88702',
          total: 300_000,
          status: 'RECEIVED',
          kind: 'PURCHASE',
          paymentsTracked: true,
          planFrequency: 'ONCE',
          planInstallment: null,
          planFirstDate: asDate('2027-03-11'),
          receivedDate: asDate('2027-03-01'),
        },
      });
      const sender = new FakeSender(0);
      await run(sender, at('2027-03-08'));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.subject).toBe(`${shop.tenant.organization.name}: 1 cuota por vencer`);
      expect(message!.text).not.toMatch(/POR COBRAR|clientes|teléfonos/);
      expect(message!.text).toContain('tiene por pagar a sus proveedores hoy');
    });
  });

  describe('a quién y cuándo', () => {
    it('cada negocio ve solo sus ventas por cobrar', async () => {
      const mine = await shopOf('cobro-aislado-a');
      const other = await shopOf('cobro-aislado-b');
      await sell(mine, { customerId: await customer(mine, 'Pedro', 'Mío'), due: '2027-03-10', total: 11_000 });
      await sell(other, { customerId: await customer(other, 'Paula', 'Ajena'), due: '2027-03-10', total: 22_000 });
      const sender = new FakeSender(0);
      await run(sender, at('2027-03-11'));
      const [own] = sender.to(mine.tenant.owner.email);
      const [foreign] = sender.to(other.tenant.owner.email);
      expect(own!.text).toContain('Pedro Mío');
      expect(own!.text).not.toMatch(/Paula|22\.000/);
      expect(foreign!.text).toContain('Paula Ajena');
      expect(foreign!.text).not.toMatch(/Pedro|11\.000/);
      expect(sender.to(mine.tenant.admin.email)).toHaveLength(0);
    });

    it('con el correo sin confirmar sale primero la confirmación; la mañana siguiente a confirmar basta una venta próxima', async () => {
      const shop = await shopOf('cobro-sin-confirmar', { confirmed: false });
      const nora = await customer(shop, 'Nora', 'Vélez');
      await sell(shop, { customerId: nora, due: '2027-03-09', total: 25_000 });
      await sell(shop, { customerId: nora, due: '2027-03-17', total: 15_000 });
      const sender = new FakeSender(0);
      await run(sender, at('2027-03-10'));
      const [confirmation] = sender.to(shop.tenant.owner.email);
      expect(confirmation!.subject).toBe(`Confirme su correo para el aviso de vencimientos de ${shop.tenant.organization.name}`);
      expect(confirmation!.text).not.toMatch(/25\.000|Nora/);

      await db.sale.updateMany({ where: { customerId: nora, total: 25_000 }, data: { status: 'PAID' } });
      await db.user.update({ where: { id: shop.tenant.owner.id }, data: { emailVerified: true, emailVerifiedAt: at('2027-03-11', '15:00') } });
      await run(sender, at('2027-03-12'));
      const [, notice] = sender.to(shop.tenant.owner.email);
      expect(notice!.subject).toBe(`${shop.tenant.organization.name}: 1 cliente por pagar esta semana`);
      expect(notice!.text).toContain('- Nora Vélez · 1 venta · vence el mié 17 mar · $ 15.000');
      expect(notice!.text).not.toContain('Ver cuentas por cobrar');
    });

    it('en el tope diario, un aviso con ventas vencidas va primero, aunque pasen de 90 días', async () => {
      const upcomingOnly = await shopOf('cobro-tope-proximo');
      const withOldSales = await shopOf('cobro-tope-vencido');
      for (const shop of [upcomingOnly, withOldSales]) {
        const supplier = await db.supplier.create({
          data: { organizationId: shop.tenant.organization.id, name: 'Granja Alta', taxId: `NIT-887-${shop.tenant.organization.id}` },
        });
        await db.purchase.create({
          data: {
            organizationId: shop.tenant.organization.id,
            supplierId: supplier.id,
            purchaseNumber: 'COMP-88703',
            total: 300_000,
            status: 'RECEIVED',
            kind: 'PURCHASE',
            paymentsTracked: true,
            planFrequency: 'ONCE',
            planInstallment: null,
            planFirstDate: asDate(plusDays(PRIORITY_DAY, 3)),
            receivedDate: asDate('2027-06-01'),
          },
        });
      }
      await sell(withOldSales, { customerId: await customer(withOldSales, 'Olga', 'Vieja'), due: '2027-01-02', total: 5_000 });
      const sender = new FakeSender(0);
      await run(sender, at(PRIORITY_DAY), 1);
      expect(sender.to(withOldSales.tenant.owner.email)).toHaveLength(1);
      expect(sender.triesFor(upcomingOnly.tenant.owner.email)).toHaveLength(0);
    });
  });

  describe('saldos iniciales de clientes (#902)', () => {
    const openingBalance = async (
      shop: Shop,
      {
        customerId,
        due,
        amount,
        paid = 0,
        storeId = shop.storeId,
        isDeleted = false,
      }: { customerId: string; due: string; amount: number; paid?: number; storeId?: string; isDeleted?: boolean },
    ) => {
      const organizationId = shop.tenant.organization.id;
      const row = await db.customerOpeningBalance.create({
        data: {
          organizationId,
          customerId,
          storeId,
          amount,
          dueDate: asDate(due),
          createdById: shop.tenant.owner.id,
          ...(isDeleted ? { isDeleted: true, deletedAt: new Date() } : {}),
        },
      });
      if (paid > 0) {
        await db.salePayment.create({
          data: { organizationId, customerOpeningBalanceId: row.id, paymentMethodId: shop.cashId, shiftId: shop.shiftId, amount: paid },
        });
      }
      return row.id;
    };

    it('un saldo inicial que venció ayer hace salir el correo, y el lunes también hasta el día 90', async () => {
      const shop = await shopOf('saldo-solo');
      await openingBalance(shop, { customerId: await customer(shop, 'Marta', 'Gómez'), due: '2027-01-05', amount: 100_000 });

      const sender = new FakeSender(0);
      for (const day of ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-11', '2027-04-05', '2027-04-12']) await run(sender, at(day));
      const sent = await db.noticeDelivery.findMany({ where: { organizationId: shop.tenant.organization.id }, orderBy: { day: 'asc' } });
      expect(sent.map((row) => row.day.toISOString().slice(0, 10))).toEqual(['2027-01-06', '2027-01-11', '2027-04-05']);

      const [first] = sender.to(shop.tenant.owner.email);
      expect(first!.subject).toBe(`${shop.tenant.organization.name}: 1 cliente con pagos vencidos`);
      expect(first!.text).toContain('VENCIDO: $ 100.000 (1 venta de 1 cliente, primero la deuda más vieja)');
      expect(first!.text).toContain('- Marta Gómez · 1 venta · venció el 5 ene · $ 100.000');
    });

    it('un cliente con ventas y saldos iniciales sale en una sola línea, con abonos descontados', async () => {
      const shop = await shopOf('saldo-suma');
      const rosa = await customer(shop, 'Rosa', 'Díaz');
      await sell(shop, { customerId: rosa, due: '2027-01-02', total: 70_000, paid: 20_000 });
      await openingBalance(shop, { customerId: rosa, due: '2027-01-05', amount: 150_000, paid: 40_000 });
      await openingBalance(shop, { customerId: rosa, due: '2027-01-12', amount: 25_000 });
      await openingBalance(shop, { customerId: rosa, due: '2027-01-03', amount: 30_000, paid: 30_000 });
      await openingBalance(shop, { customerId: rosa, due: '2027-01-03', amount: 99_000, isDeleted: true });

      const sender = new FakeSender(0);
      await run(sender, at('2027-01-06'));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.subject).toBe(`${shop.tenant.organization.name}: 1 cliente con pagos vencidos`);
      const lines = message!.text.split('\n');
      const overdueAt = lines.findIndex((line) => line.startsWith('VENCIDO'));
      expect(lines[overdueAt]).toBe('VENCIDO: $ 160.000 (2 ventas de 1 cliente, primero la deuda más vieja)');
      expect(lines[overdueAt + 1]).toBe('- Rosa Díaz · 2 ventas · la más vieja venció el 2 ene · $ 160.000');
      expect(lines[overdueAt + 2]).toBe('');
      const upcomingAt = lines.findIndex((line) => line.startsWith('PRÓXIMOS 7 DÍAS'));
      expect(lines[upcomingAt]).toMatch(/^PRÓXIMOS 7 DÍAS: \$ 25\.000 \(1 venta de 1 cliente, /);
      expect(message!.text).not.toContain('99.000');
    });

    it('el total vencido es el de Cuentas por cobrar con todas las tiendas, con cliente desactivado y tienda cerrada', async () => {
      const today = businessDayKey(new Date());
      const shop = await shopOf('saldo-misma-cifra');
      const organizationId = shop.tenant.organization.id;
      const closed = await db.store.create({ data: { organizationId, name: 'Tienda cerrada', address: 'Calle 9', isActive: false } });
      const nora = await customer(shop, 'Nora', 'Saldo');
      const pedro = await customer(shop, 'Pedro', 'Saldo');
      const paula = await customer(shop, 'Paula', 'Saldo');
      await sell(shop, { customerId: nora, due: plusDays(today, -9), total: 80_000, paid: 30_000 });
      await sell(shop, { customerId: null, due: plusDays(today, -4), total: 12_000 });
      await openingBalance(shop, { customerId: nora, due: plusDays(today, -30), amount: 200_000, paid: 50_000 });
      await openingBalance(shop, { customerId: pedro, due: plusDays(today, -1), amount: 60_000, storeId: closed.id });
      await openingBalance(shop, { customerId: paula, due: plusDays(today, -7), amount: 45_000 });
      await openingBalance(shop, { customerId: paula, due: plusDays(today, 3), amount: 18_000 });
      await db.customer.update({ where: { id: paula }, data: { isActive: false } });

      const sender = new FakeSender(0);
      await run(sender, at(today));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.subject).toBe(`${shop.tenant.organization.name}: 4 clientes con pagos vencidos`);
      expect(message!.text).toContain('VENCIDO: $ 317.000 (5 ventas de 4 clientes, primero la deuda más vieja)');
      expect(message!.text).toContain('PRÓXIMOS 7 DÍAS: $ 18.000 (1 venta de 1 cliente, ');

      const cookie = await signIn(app, shop.tenant.owner.email);
      const screen = await request(app).get('/api/v1/accounts-receivable').set('cookie', cookie);
      expect(screen.status).toBe(200);
      expect(screen.body.summary.overdue).toBe(317_000);
      expect(screen.body.summary.upcoming).toMatchObject({ amount: 18_000, count: 1 });
    });

    it('el botón del correo lleva a Cuentas por cobrar', async () => {
      const shop = await shopOf('saldo-enlace');
      await openingBalance(shop, { customerId: await customer(shop, 'Lola', 'Enlace'), due: '2027-01-05', amount: 10_000 });
      const sender = new FakeSender(0);
      await run(sender, at('2027-01-06'));
      const [message] = sender.to(shop.tenant.owner.email);
      expect(message!.text).toContain(`Ver cuentas por cobrar: ${WEB_URL}/dashboard/accounts-receivable`);
      expect(message!.text).not.toContain('Ver ventas vencidas');
      expect(message!.html).toContain(`href="${WEB_URL}/dashboard/accounts-receivable"`);
    });

    it('el saldo inicial de otro negocio no entra al correo ni lo hace salir', async () => {
      const mine = await shopOf('saldo-aislado-a');
      const other = await shopOf('saldo-aislado-b');
      await openingBalance(other, { customerId: await customer(other, 'Otro', 'Negocio'), due: '2027-01-05', amount: 777_000 });
      await sell(mine, { customerId: await customer(mine, 'Mía', 'Venta'), due: '2027-01-05', total: 5_000 });
      const sender = new FakeSender(0);
      await run(sender, at('2027-01-06'));
      const [message] = sender.to(mine.tenant.owner.email);
      expect(message!.text).toContain('VENCIDO: $ 5.000 (1 venta de 1 cliente');
      expect(message!.text).not.toContain('777.000');
      expect(sender.to(other.tenant.owner.email)[0]!.text).toContain('VENCIDO: $ 777.000');
    });
  });

  it('los registros de la API no traen nombres de clientes ni montos', () => {
    const log = logLines.join('');
    expect(logLines.length).toBeGreaterThan(0);
    expect(log).not.toMatch(/Marta|Luis|Rosa|Nora|Pedro|Paula|\$|100\.000|180\.000/);
  });
});
