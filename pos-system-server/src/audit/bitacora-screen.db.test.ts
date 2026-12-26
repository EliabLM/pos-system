import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Prisma } from '@pos/core/prisma/client';
import { EXCEL_REPORT_CODES, EXCEL_REPORTS } from '@pos/core/report-export';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const AUDIT = '/api/v1/audit-logs';

interface Entry {
  id: string;
  event: string | null;
  eventLabel: string;
  theme: string | null;
  themeLabel: string | null;
  description: string;
  user: { id: string; name: string } | null;
  channel: string | null;
}

interface Detail extends Entry {
  changes: { field: string; label: string; before: string | null; after: string | null }[];
  link: { type: string; id: string; label: string } | null;
}

describe('la pantalla Bitácora por HTTP (#602)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const list = async (query: Record<string, string | number> = {}, cookie = owner) => {
    const res = await request(app).get(AUDIT).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', AUDIT);
    return res;
  };

  const ids = async (query: Record<string, string | number>) => {
    const res = await list({ limit: 100, ...query });
    expect(res.status).toBe(200);
    return (res.body.data as Entry[]).map((entry) => entry.id);
  };

  const detail = async (id: string, cookie = owner) => {
    const res = await request(app).get(`${AUDIT}/${id}`).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${AUDIT}/{id}`);
    return res;
  };

  const record = async (
    event: string,
    data: Partial<Prisma.AuditLogUncheckedCreateInput> = {},
    metadata: Prisma.InputJsonObject = {},
    tenant = alpha,
  ) =>
    (
      await db.auditLog.create({
        data: {
          organizationId: tenant.organization.id,
          actorUserId: tenant.owner.id,
          action: 'UPDATE',
          ...data,
          metadata: { event, ...metadata },
        },
        select: { id: true },
      })
    ).id;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('bitacora-pantalla');
    beta = await fixtures.createTenant('bitacora-pantalla-b');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('sobre qué, por quién y fechas, juntos', () => {
    let sale: string;
    let product: string;
    let assistant: string;
    let oldSale: string;
    let byAdmin: string;
    let outside: string;

    beforeAll(async () => {
      const at = (day: string) => new Date(`2027-03-${day}T15:00:00.000Z`);
      sale = await record('sale.created', { theme: 'SALES', createdAt: at('10') });
      product = await record('product.updated', { theme: 'CATALOG', createdAt: at('10') });
      assistant = await record(
        'sale.created',
        { theme: 'SALES', createdAt: at('11') },
        { channel: 'ASSISTANT', assistant: { clientId: 'https://claude.ai/c.json', name: 'Claude' } },
      );
      oldSale = await record('sale.cancelled', { createdAt: at('11') });
      byAdmin = await record('shift.opened', { theme: 'CASH', actorUserId: alpha.admin.id, createdAt: at('12') });
      outside = await record('sale.created', { theme: 'SALES', createdAt: new Date('2027-04-20T15:00:00.000Z') });
    });

    const march = { from: '2027-03-01', to: '2027-03-31' };

    it('por tema, incluidos los registros viejos sin tema que se reconocen por su código', async () => {
      expect(await ids({ ...march, theme: 'SALES' })).toEqual([oldSale, assistant, sale]);
      expect(await ids({ ...march, theme: 'CATALOG' })).toEqual([product]);
      expect(await ids({ ...march, theme: 'CASH' })).toEqual([byAdmin]);
      expect(await ids({ ...march, theme: 'EXPENSES' })).toEqual([]);
    });

    it('por quién, con el asistente aparte de las personas', async () => {
      expect(await ids({ ...march, userId: alpha.admin.id })).toEqual([byAdmin]);
      expect(await ids({ ...march, channel: 'ASSISTANT' })).toEqual([assistant]);
    });

    it('los tres filtros a la vez, con paginación que no repite ni salta', async () => {
      expect(await ids({ theme: 'SALES', userId: alpha.owner.id, from: '2027-03-11', to: '2027-03-11' })).toEqual([
        oldSale,
        assistant,
      ]);
      expect(await ids({ theme: 'SALES', channel: 'ASSISTANT', from: '2027-03-11', to: '2027-03-11' })).toEqual([
        assistant,
      ]);

      const first = await list({ ...march, theme: 'SALES', limit: 2 });
      expect(first.body.data.map((entry: Entry) => entry.id)).toEqual([oldSale, assistant]);
      const second = await list({ ...march, theme: 'SALES', limit: 2, cursor: first.body.pageInfo.nextCursor });
      expect(second.body.data.map((entry: Entry) => entry.id)).toEqual([sale]);
      expect(second.body.pageInfo.nextCursor).toBeNull();
      expect(await ids({ theme: 'SALES', from: '2027-04-01', to: '2027-04-30' })).toEqual([outside]);
    });

    it('cada fila trae su tema en español', async () => {
      const res = await list({ ...march, theme: 'CASH' });
      expect(res.body.data[0]).toMatchObject({ theme: 'CASH', themeLabel: 'Caja' });
      const old = (await list({ ...march, theme: 'SALES' })).body.data[0];
      expect(old).toMatchObject({ event: 'sale.cancelled', theme: 'SALES', themeLabel: 'Ventas' });
    });

    it('422 con un tema o un canal que no existen', async () => {
      expect((await list({ theme: 'COSAS' })).status).toBe(422);
      expect((await list({ channel: 'ROBOT' })).status).toBe(422);
    });

    it('el orden es el de la secuencia aunque compartan la hora', async () => {
      const at = new Date('2027-06-06T15:00:00.000Z');
      const written: string[] = [];
      for (let index = 0; index < 5; index += 1) written.push(await record('sale.created', { createdAt: at }));
      const range = { from: '2027-06-06', to: '2027-06-06' };
      const pages: string[] = [];
      let cursor: string | undefined;
      do {
        const res = await list({ ...range, limit: 2, ...(cursor ? { cursor } : {}) });
        pages.push(...res.body.data.map((entry: Entry) => entry.id));
        cursor = res.body.pageInfo.nextCursor ?? undefined;
      } while (cursor);
      expect(pages).toEqual([...written].reverse());
    });
  });

  describe('el detalle de un registro', () => {
    it('muestra el antes y el después de cada campo con los nombres de hoy', async () => {
      const category = await db.category.create({
        data: { organizationId: alpha.organization.id, name: 'Bebidas' },
        select: { id: true },
      });
      const brand = await db.brand.create({
        data: { organizationId: alpha.organization.id, name: 'Marca Sol' },
        select: { id: true },
      });
      const product = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Ron añejo', costPrice: 1000, salePrice: 2500 },
        select: { id: true },
      });
      const id = await record('product.updated', {
        theme: 'CATALOG',
        targetType: 'product',
        targetId: product.id,
        oldValues: { salePrice: 2000, isActive: true, categoryId: null, brandId: null, name: 'Ron' },
        newValues: { salePrice: 2500, isActive: false, categoryId: category.id, brandId: brand.id, name: 'Ron añejo' },
      });

      const res = await detail(id);

      expect(res.status).toBe(200);
      const body = res.body as Detail;
      expect(body).toMatchObject({
        id,
        event: 'product.updated',
        eventLabel: 'Producto modificado',
        theme: 'CATALOG',
        themeLabel: 'Catálogo',
        user: { id: alpha.owner.id },
        link: { type: 'product', id: product.id, label: 'Ron añejo' },
      });
      const change = (field: string) => body.changes.find((item) => item.field === field);
      expect(change('salePrice')).toMatchObject({
        label: 'Precio de venta',
        before: expect.stringMatching(/^\$\s2\.000$/),
        after: expect.stringMatching(/^\$\s2\.500$/),
      });
      expect(change('isActive')).toMatchObject({ label: 'Activo', before: 'Sí', after: 'No' });
      expect(change('categoryId')).toMatchObject({ label: 'Categoría', before: '—', after: 'Bebidas' });
      expect(change('brandId')).toMatchObject({ before: '—', after: 'Marca Sol' });
      expect(change('name')).toMatchObject({ label: 'Nombre', before: 'Ron', after: 'Ron añejo' });
    });

    it('el aviso por correo modificado sale como «Aviso por correo», no con su clave interna (#863)', async () => {
      const id = await record('notice_preference.updated', {
        targetType: 'membership',
        oldValues: { dueNoticeEnabled: true },
        newValues: { dueNoticeEnabled: false },
      });

      const { body } = await detail(id);

      expect((body as Detail).changes).toEqual([
        { field: 'dueNoticeEnabled', label: 'Aviso por correo', before: 'Sí', after: 'No' },
      ]);
    });

    it('de un alta muestra todos sus datos y de un borrado lo que había', async () => {
      const created = await record('category.created', { targetType: 'category', newValues: { name: 'Licores' } });
      const deleted = await record('category.deleted', {
        targetType: 'category',
        action: 'SOFT_DELETE',
        oldValues: { name: 'Viejas' },
      });

      expect((await detail(created)).body.changes).toEqual([
        { field: 'name', label: 'Nombre', before: null, after: 'Licores' },
      ]);
      expect((await detail(deleted)).body.changes).toEqual([
        { field: 'name', label: 'Nombre', before: 'Viejas', after: null },
      ]);
    });

    it('un dato personal sale oculto, no como su valor', async () => {
      const id = await record('seller.updated', {
        targetType: 'seller',
        oldValues: { name: '***', isActive: true },
        newValues: { name: '***', isActive: false },
      });

      const { changes } = (await detail(id)).body as Detail;

      expect(changes.find((item) => item.field === 'name')).toMatchObject({
        before: 'Dato personal',
        after: 'Dato personal',
      });
    });

    it('lleva a la venta de un abono y a la compra, y no a lo que ya no existe', async () => {
      const supplier = await db.supplier.create({
        data: { organizationId: alpha.organization.id, name: 'Proveedor Uno' },
        select: { id: true },
      });
      const purchase = await db.purchase.create({
        data: {
          organizationId: alpha.organization.id,
          supplierId: supplier.id,
          purchaseNumber: 'COMP-20270101-0001',
          total: 100,
          status: 'PENDING',
        },
        select: { id: true },
      });
      const received = await record('purchase.received', {
        theme: 'PURCHASES',
        targetType: 'purchase',
        targetId: purchase.id,
        oldValues: { status: 'PENDING' },
        newValues: { status: 'RECEIVED' },
      });
      const gone = await record('product.deleted', {
        targetType: 'product',
        targetId: randomUUID(),
        oldValues: { name: 'Fantasma' },
      });

      const link = ((await detail(received)).body as Detail).link;
      expect(link).toEqual({ type: 'purchase', id: purchase.id, label: 'COMP-20270101-0001' });
      expect(((await detail(received)).body as Detail).changes[0]).toMatchObject({
        field: 'status',
        before: 'Pendiente',
        after: 'Recibida',
      });
      expect(((await detail(gone)).body as Detail).link).toBeNull();
    });

    describe('el turno de una venta, un abono y un movimiento de caja', () => {
      const shiftOf = async (tenant: Tenant, name: string) => {
        const register = await db.cashRegister.create({
          data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name },
          select: { id: true },
        });
        return (
          await db.cashShift.create({
            data: {
              organizationId: tenant.organization.id,
              cashRegisterId: register.id,
              openedById: tenant.owner.id,
              openedAt: new Date('2026-12-18T14:30:00.000Z'),
              base: 50_000,
            },
            select: { id: true },
          })
        ).id;
      };

      const turnoDe = async (id: string) =>
        ((await detail(id)).body as Detail).changes.find((change) => change.field === 'shiftId');

      it('se nombra con su caja y la fecha de apertura, y no «Ya no existe»', async () => {
        const shiftId = await shiftOf(alpha, 'Caja 616');
        const sale = await record('sale.created', { targetType: 'sale', newValues: { shiftId } });
        const movement = await record('cash_movement.created', {
          targetType: 'cash_movement',
          newValues: { shiftId, amount: 1000 },
        });

        for (const id of [sale, movement]) {
          expect(await turnoDe(id)).toMatchObject({ label: 'Turno', after: 'Caja 616 · 18/12/2026, 9:30 a. m.' });
        }
      });

      it('de otra organización o inexistente dice «Ya no existe» sin dar su nombre', async () => {
        const foreign = await shiftOf(beta, 'Caja secreta de beta');
        const foreignEntry = await record('sale.created', { targetType: 'sale', newValues: { shiftId: foreign } });
        const goneEntry = await record('sale.created', { targetType: 'sale', newValues: { shiftId: randomUUID() } });

        expect(await turnoDe(foreignEntry)).toMatchObject({ after: 'Ya no existe' });
        expect(await turnoDe(goneEntry)).toMatchObject({ after: 'Ya no existe' });
        expect(JSON.stringify((await detail(foreignEntry)).body)).not.toContain('Caja secreta de beta');
      });
    });

    it('el motivo de un intento fallido y el reporte exportado salen con su nombre', async () => {
      const failed = await record(
        'auth.login_failed',
        { targetType: 'user', newValues: { reason: 'INVALID_CREDENTIALS' } },
        { channel: 'WEB' },
      );
      const exported = await record('report.exported', {
        targetType: 'report',
        newValues: { report: 'financial.profit_loss', filters: {} },
      });
      const unknown = await record('report.exported', {
        targetType: 'report',
        newValues: { report: 'otro.reporte', filters: {} },
      });

      const odd = await record('auth.login_failed', { targetType: 'user', newValues: { reason: 'toString' } });

      const after = async (id: string, field: string) =>
        ((await detail(id)).body as Detail).changes.find((change) => change.field === field)?.after;

      expect(await after(failed, 'reason')).toBe('Clave equivocada');
      expect(await after(exported, 'report')).toBe('Estado de resultados');
      expect(await after(unknown, 'report')).toBe('otro.reporte');
      expect(await after(odd, 'reason')).toBe('toString');
      for (const report of EXCEL_REPORT_CODES) {
        const id = await record('report.exported', { targetType: 'report', newValues: { report, filters: {} } });
        expect(await after(id, 'report')).toBe(EXCEL_REPORTS[report].label);
      }
      for (const [reason, label] of [
        ['ACCESS_DENIED', 'Acceso negado: la cuenta, el negocio o la tienda no están activos'],
        ['UNKNOWN_USER', 'Correo que no es de ninguna persona'],
      ]) {
        const id = await record('auth.login_failed', { targetType: 'user', newValues: { reason } });
        expect(await after(id, 'reason')).toBe(label);
      }
    });

    it('un código que no se conoce se lee «Hizo un cambio» y no rompe', async () => {
      const id = await record('gift_card.redeemed', { newValues: { amount: 10 } });
      const old = await db.auditLog.create({
        data: { organizationId: alpha.organization.id, action: 'UPDATE', metadata: {} },
        select: { id: true },
      });

      expect((await detail(id)).body).toMatchObject({ event: null, eventLabel: 'Hizo un cambio' });
      expect((await detail(old.id)).body).toMatchObject({ event: null, eventLabel: 'Hizo un cambio', changes: [] });
    });

    it('sin el id del objeto de una invitación, que es el secreto de su enlace', async () => {
      const secret = randomUUID();
      const id = await record('invitation.created', {
        targetType: 'invitation',
        targetId: secret,
        newValues: { role: 'ADMIN' },
      });

      const res = await detail(id);

      expect(JSON.stringify(res.body)).not.toContain(secret);
      expect((res.body as Detail).link).toBeNull();
    });
  });

  describe('permisos y aislamiento', () => {
    it('el administrador recibe 403 en la lista y en el detalle, y sin sesión 401', async () => {
      const id = await record('sale.created', { theme: 'SALES' });

      expect((await list({}, admin)).status).toBe(403);
      expect((await detail(id, admin)).status).toBe(403);
      expect((await list({}, '')).status).toBe(401);
      expect((await detail(id, '')).status).toBe(401);
    });

    it('otra organización no ve el registro: 404, y 422 con un id que no es un id', async () => {
      const id = await record('category.created', { targetType: 'category', newValues: { name: 'Mía' } });

      expect((await detail(id, betaOwner)).status).toBe(404);
      expect((await detail(randomUUID())).status).toBe(404);
      expect((await detail('uno')).status).toBe(422);
    });

    it('el detalle no nombra lo de otra organización', async () => {
      const foreign = await db.product.create({
        data: { organizationId: beta.organization.id, name: 'Secreto de beta', costPrice: 1, salePrice: 2 },
        select: { id: true },
      });
      const id = await record('stock_movement.created', {
        targetType: 'stock_movement',
        newValues: { productId: foreign.id, quantity: 1 },
      });

      const res = await detail(id);

      expect(JSON.stringify(res.body)).not.toContain('Secreto de beta');
      expect((res.body as Detail).link).toBeNull();
    });

    it('los filtros de una organización no traen lo de otra', async () => {
      const mine = await record('sale.created', { theme: 'SALES', createdAt: new Date('2027-08-08T15:00:00.000Z') });
      const theirs = await record(
        'sale.created',
        { theme: 'SALES', createdAt: new Date('2027-08-08T15:00:00.000Z') },
        {},
        beta,
      );
      const range = { theme: 'SALES', from: '2027-08-08', to: '2027-08-08' };

      expect(await ids(range)).toEqual([mine]);
      const betaRes = await list({ ...range }, betaOwner);
      expect(betaRes.body.data.map((entry: Entry) => entry.id)).toEqual([theirs]);
    });
  });
});
