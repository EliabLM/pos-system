import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SHIFTS = '/api/v1/shifts';

const bogota = (local: string) => new Date(`${local}-05:00`);

describe('turnos: historial y reporte de cierre', () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const register = (tenant: Tenant, name: string) =>
    db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name },
      select: { id: true, name: true },
    });

  const shift = (tenant: Tenant, cashRegisterId: string, by: Member, openedAt: string, closedAt: string | null) =>
    db.cashShift.create({
      data: {
        organizationId: tenant.organization.id,
        cashRegisterId,
        openedById: by.id,
        openedAt: bogota(openedAt),
        base: 1000,
        ...(closedAt && {
          status: 'CLOSED',
          closedById: by.id,
          closedAt: bogota(closedAt),
          countedCash: 1000,
          expectedCash: 1000,
          difference: 0,
        }),
      },
      select: { id: true },
    });

  const history = async (member: Member, query: Record<string, string> = {}) => {
    const res = await request(app).get(SHIFTS).query(query).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', SHIFTS);
    return res;
  };

  const ids = (res: request.Response): string[] => res.body.data.map((item: { id: string }) => item.id);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-historial');
    beta = await fixtures.createTenant('beta-historial');
  });
  afterAll(() => fixtures.cleanUp());

  describe('GET /api/v1/shifts', () => {
    let caja1: { id: string; name: string };
    let caja2: { id: string; name: string };
    let open: { id: string };
    let owners: { id: string };
    let morning: { id: string };
    let night: { id: string };

    beforeAll(async () => {
      caja1 = await register(alpha, 'Caja 1');
      caja2 = await register(alpha, 'Caja 2');
      night = await shift(alpha, caja1.id, alpha.admin, '2026-03-09T23:30:00', '2026-03-10T02:00:00');
      morning = await shift(alpha, caja1.id, alpha.admin, '2026-03-10T00:15:00', '2026-03-10T14:00:00');
      owners = await shift(alpha, caja2.id, alpha.owner, '2026-03-10T23:50:00', '2026-03-11T01:00:00');
      open = await shift(alpha, caja1.id, alpha.admin, '2026-03-11T08:00:00', null);
      const betaCaja = await register(beta, 'Caja beta');
      await shift(beta, betaCaja.id, beta.admin, '2026-03-10T09:00:00', '2026-03-10T10:00:00');
    });

    it('el propietario ve todos los turnos de su organización, del más reciente al más antiguo', async () => {
      const res = await history(alpha.owner);

      expect(res.status).toBe(200);
      expect(ids(res)).toEqual([open.id, owners.id, morning.id, night.id]);
      expect(res.body.pageInfo).toEqual({ nextCursor: null });
      expect(res.body.data[1]).toEqual({
        id: owners.id,
        status: 'CLOSED',
        openedAt: '2026-03-11T04:50:00.000Z',
        closedAt: '2026-03-11T06:00:00.000Z',
        forced: false,
        cashRegister: { id: caja2.id, name: 'Caja 2' },
        store: { id: alpha.store.id, name: alpha.store.name },
        openedBy: { id: alpha.owner.id, name: alpha.owner.name },
        count: null,
      });
      expect(res.body.data[0]).toMatchObject({ status: 'OPEN', closedAt: null, count: null });
    });

    it('el administrador solo ve sus turnos', async () => {
      const res = await history(alpha.admin);

      expect(ids(res)).toEqual([open.id, morning.id, night.id]);
    });

    it('otra organización no ve ninguno, tampoco pidiendo una caja ajena', async () => {
      expect(ids(await history(beta.owner, { cashRegisterId: caja1.id }))).toEqual([]);
      expect(ids(await history(beta.owner))).not.toContain(owners.id);
      expect(ids(await history(beta.owner))).toHaveLength(1);
    });

    it('filtra por el día de apertura en la hora de Colombia', async () => {
      const res = await history(alpha.owner, { date: '2026-03-10' });

      expect(ids(res)).toEqual([owners.id, morning.id]);
    });

    it('filtra por caja, sola o junto con el día', async () => {
      expect(ids(await history(alpha.owner, { cashRegisterId: caja2.id }))).toEqual([owners.id]);
      expect(ids(await history(alpha.owner, { cashRegisterId: caja1.id, date: '2026-03-10' }))).toEqual([morning.id]);
      expect(ids(await history(alpha.admin, { cashRegisterId: caja2.id }))).toEqual([]);
    });

    it('pagina por cursor sin repetir ni saltar turnos, también con filtros', async () => {
      const first = await history(alpha.owner, { limit: '3' });
      expect(ids(first)).toEqual([open.id, owners.id, morning.id]);
      const second = await history(alpha.owner, { limit: '3', cursor: first.body.pageInfo.nextCursor });
      expect(ids(second)).toEqual([night.id]);
      expect(second.body.pageInfo.nextCursor).toBeNull();

      const filtered = await history(alpha.owner, { date: '2026-03-10', limit: '1' });
      const rest = await history(alpha.owner, { date: '2026-03-10', limit: '1', cursor: filtered.body.pageInfo.nextCursor });
      expect([...ids(filtered), ...ids(rest)]).toEqual([owners.id, morning.id]);
      expect(rest.body.pageInfo.nextCursor).toBeNull();
    });

    it('un cursor que no es de esta lista responde 422: inventado, o de turnos que quien pregunta no ve', async () => {
      const ownersCursor = (await history(alpha.owner, { limit: '2' })).body.pageInfo.nextCursor;

      for (const [member, cursor] of [
        [alpha.owner, 'no-es-un-cursor'],
        [alpha.admin, ownersCursor],
        [beta.owner, ownersCursor],
      ] as const) {
        const res = await history(member, { cursor });
        expect(res.status).toBe(422);
        expect(res.body.errors).toEqual([{ field: 'cursor', message: expect.any(String) }]);
      }
    });

    it('rechaza con 422 una fecha que no existe o una caja que no es un UUID', async () => {
      for (const query of [{ date: '2026-02-30' }, { date: '10/03/2026' }, { cashRegisterId: 'nada' }]) {
        expect((await history(alpha.owner, query as Record<string, string>)).status).toBe(422);
      }
    });

    it('un turno en cierre trae su conteo ya registrado; los demás, null', async () => {
      const betaCaja = await register(beta, 'Caja en cierre');
      const closing = await db.cashShift.create({
        data: {
          organizationId: beta.organization.id,
          cashRegisterId: betaCaja.id,
          openedById: beta.admin.id,
          openedAt: bogota('2026-03-12T08:00:00'),
          base: 1000,
          status: 'CLOSING',
          countedCash: 900,
          expectedCash: 1000,
          difference: -100,
        },
        select: { id: true },
      });

      const res = await history(beta.owner, { date: '2026-03-12' });

      expect(res.body.data).toEqual([
        expect.objectContaining({
          id: closing.id,
          status: 'CLOSING',
          count: { countedCash: 900, expectedCash: 1000, difference: -100 },
        }),
      ]);
    });

    it('sin sesión responde 401', async () => {
      const res = await request(app).get(SHIFTS);

      expect(res.status).toBe(401);
      assertMatchesContract(contract, res, 'get', SHIFTS);
    });
  });

  describe('GET /api/v1/shifts/{id}/report', () => {
    const REPORT = '/api/v1/shifts/{id}/report';
    let tenant: Tenant;
    let caja: { id: string; name: string };
    let closed: { id: string };
    let open: { id: string };
    let sales: Record<'cash' | 'card' | 'cancelled' | 'cancelledLater', { id: string }>;
    let movements: { id: string }[];
    let cash: { id: string };
    let card: { id: string };

    const report = async (member: Member, id: string) => {
      const res = await request(app).get(`${SHIFTS}/${id}/report`).set('cookie', await as(member));
      assertMatchesContract(contract, res, 'get', REPORT);
      return res;
    };

    beforeAll(async () => {
      tenant = await fixtures.createTenant('gamma-reporte');
      const organizationId = tenant.organization.id;
      caja = await register(tenant, 'Caja reporte');
      const seller = await db.seller.create({ data: { organizationId, name: 'Vendedora' }, select: { id: true } });
      const method = (name: string, type: 'CASH' | 'CARD') =>
        db.paymentMethod.create({ data: { organizationId, name, type }, select: { id: true } });
      cash = await method('Efectivo', 'CASH');
      card = await method('Tarjeta', 'CARD');

      closed = await db.cashShift.create({
        data: {
          organizationId,
          cashRegisterId: caja.id,
          openedById: tenant.admin.id,
          openedAt: bogota('2026-04-01T08:00:00'),
          base: 50000,
          proposedBase: 60000,
          baseDifference: -10000,
        },
        select: { id: true },
      });
      const sale = async (saleNumber: string, total: number, paymentMethodId: string) => {
        const created = await db.sale.create({
          data: {
            organizationId,
            storeId: tenant.store.id,
            saleNumber,
            userId: tenant.admin.id,
            sellerId: seller.id,
            shiftId: closed.id,
            subtotal: total,
            total,
          },
          select: { id: true },
        });
        await db.salePayment.create({ data: { saleId: created.id, shiftId: closed.id, paymentMethodId, amount: total } });
        return created;
      };
      sales = {
        cash: await sale('V-1', 30000, cash.id),
        card: await sale('V-2', 20000, card.id),
        cancelled: await sale('V-3', 5000, cash.id),
        cancelledLater: await sale('V-4', 8000, cash.id),
      };
      await db.sale.update({
        where: { id: sales.cancelled.id },
        data: { status: 'CANCELLED', cancelledAt: bogota('2026-04-01T10:00:00') },
      });
      const movement = (type: 'DEPOSIT' | 'WITHDRAWAL' | 'REFUND', amount: number, reason: string, time: string) =>
        db.cashMovement.create({
          data: {
            organizationId,
            shiftId: closed.id,
            type,
            amount,
            reason,
            createdById: tenant.admin.id,
            createdAt: bogota(`2026-04-01T${time}`),
            ...(type === 'REFUND' ? { saleId: sales.cancelled.id } : {}),
          },
          select: { id: true },
        });
      movements = [
        await movement('DEPOSIT', 10000, 'Cambio del propietario', '09:00:00'),
        await movement('WITHDRAWAL', 15000, 'A la caja fuerte', '11:00:00'),
        await movement('REFUND', 7000, 'Devolución de una venta anterior', '12:00:00'),
      ];
      await db.cashShift.update({
        where: { id: closed.id },
        data: {
          status: 'CLOSED',
          forced: true,
          closedById: tenant.owner.id,
          closedAt: bogota('2026-04-01T18:00:00'),
          expectedCash: 76000,
          countedCash: 75000.5,
          difference: -999.5,
          closingNote: 'Faltó vuelto',
        },
      });
      await db.sale.update({
        where: { id: sales.cancelledLater.id },
        data: { status: 'CANCELLED', cancelledAt: bogota('2026-04-02T09:00:00') },
      });
      open = await shift(tenant, caja.id, tenant.admin, '2026-04-02T08:00:00', null);
    });

    it('trae el arqueo completo del turno cerrado', async () => {
      const res = await report(tenant.owner, closed.id);

      expect(res.status).toBe(200);
      const by = { id: tenant.admin.id, name: tenant.admin.name };
      expect(res.body).toEqual({
        shift: {
          id: closed.id,
          status: 'CLOSED',
          openedAt: '2026-04-01T13:00:00.000Z',
          closedAt: '2026-04-01T23:00:00.000Z',
          forced: true,
          cashRegister: { id: caja.id, name: 'Caja reporte' },
          store: { id: tenant.store.id, name: tenant.store.name },
          openedBy: by,
          closedBy: { id: tenant.owner.id, name: tenant.owner.name },
          base: 50000,
          lastCountedCash: 60000,
          baseDifference: -10000,
          expectedCash: 76000,
          countedCash: 75000.5,
          difference: -999.5,
          closingNote: 'Faltó vuelto',
        },
        salesCount: 3,
        paymentTotals: [
          { paymentMethodId: cash.id, name: 'Efectivo', type: 'CASH', total: 38000 },
          { paymentMethodId: card.id, name: 'Tarjeta', type: 'CARD', total: 20000 },
        ],
        cancelledSales: [
          { id: sales.cancelled.id, saleNumber: 'V-3', total: 5000, cancelledAt: '2026-04-01T15:00:00.000Z', afterClose: false },
          { id: sales.cancelledLater.id, saleNumber: 'V-4', total: 8000, cancelledAt: '2026-04-02T14:00:00.000Z', afterClose: true },
        ],
        movements: [
          { id: movements[0]!.id, type: 'DEPOSIT', amount: 10000, reason: 'Cambio del propietario', createdAt: '2026-04-01T14:00:00.000Z', createdBy: by },
          { id: movements[1]!.id, type: 'WITHDRAWAL', amount: 15000, reason: 'A la caja fuerte', createdAt: '2026-04-01T16:00:00.000Z', createdBy: by },
          { id: movements[2]!.id, type: 'REFUND', amount: 7000, reason: 'Devolución de una venta anterior', createdAt: '2026-04-01T17:00:00.000Z', createdBy: by },
        ],
      });
    });

    it('el responsable ve el reporte de su turno', async () => {
      expect((await report(tenant.admin, closed.id)).status).toBe(200);
    });

    it('otro administrador recibe 403', async () => {
      const other = await fixtures.createUser('gamma-otro');
      await db.membership.create({
        data: { userId: other.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: tenant.store.id },
      });

      const res = await report(other, closed.id);

      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo puedes ver los reportes de tus turnos');
    });

    it('otra organización recibe 404, como con un turno que no existe', async () => {
      for (const res of [await report(beta.owner, closed.id), await report(tenant.owner, tenant.organization.id)]) {
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Turno no encontrado');
      }
    });

    it('un turno que sigue abierto responde 409', async () => {
      const res = await report(tenant.owner, open.id);

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('El turno sigue abierto. Cierra el turno para ver el reporte');
    });

    it('un id que no es un UUID responde 422 y sin sesión 401', async () => {
      expect((await report(tenant.owner, 'nada')).status).toBe(422);
      const anonymous = await request(app).get(`${SHIFTS}/${closed.id}/report`);
      expect(anonymous.status).toBe(401);
      assertMatchesContract(contract, anonymous, 'get', REPORT);
    });
  });
});
