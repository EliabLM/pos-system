import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Actor } from '@pos/core/actor-error';
import { prisma } from '@pos/core/db';
import { exportReport } from '@pos/core/report-exports';
import { runAsTenant } from '@pos/core/tenant';
import { createApp } from '../app.js';
import { APP_HEADERS, cookieOf, createTenantFixtures, nextIp, PASSWORD, signIn, type Tenant } from '../test/fixtures.js';

interface Row {
  id: string;
  actorUserId: string | null;
  organizationId: string | null;
  storeId: string | null;
  targetType: string | null;
  targetId: string | null;
  action: string;
  theme: string | null;
  sequence: bigint | null;
  oldValues: unknown;
  newValues: unknown;
  ipAddress: string | null;
  metadata: unknown;
}

const EXPORTS = '/api/v1/reports/exports';

const stored = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? String(item) : item));

describe('la Bitácora registra las exportaciones y los intentos de entrar (#601)', { timeout: 60_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;

  const exportsOf = (organizationId: string) =>
    db.auditLog.findMany({
      where: { organizationId, metadata: { path: ['event'], equals: 'report.exported' } },
      orderBy: { sequence: 'asc' },
    }) as Promise<Row[]>;

  const exported = (cookie: string, body: object) =>
    request(app).post(EXPORTS).set('cookie', cookie).set('idempotency-key', randomUUID()).send(body);

  const ownerOf = (tenant: Tenant): Actor => ({
    userId: tenant.owner.id,
    organizationId: tenant.organization.id,
    role: 'OWNER',
    storeId: null,
    channel: { kind: 'WEB' },
  });

  const fromWeb = <Result>(tenant: Tenant, work: (actor: Actor) => Promise<Result>) =>
    runAsTenant(tenant.organization.id, () => work(ownerOf(tenant)));

  const failRegister = async (event: string) => {
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION bitacora_acceso_falla() RETURNS trigger AS $$
      BEGIN
        IF NEW.metadata->>'event' = '${event}' THEN RAISE EXCEPTION 'la Bitácora falla'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(
      'CREATE TRIGGER bitacora_acceso_falla BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION bitacora_acceso_falla()',
    );
  };
  const restoreRegister = () => db.$executeRawUnsafe('DROP TRIGGER IF EXISTS bitacora_acceso_falla ON audit_logs');

  const signInAs = (email: string, password: string, ip = nextIp()) =>
    request(app)
      .post('/api/auth/sign-in/email')
      .set({ ...APP_HEADERS, 'x-forwarded-for': ip, 'user-agent': 'prueba-601' })
      .send({ email, password });

  const byIp = (ip: string) =>
    db.auditLog.findMany({ where: { ipAddress: ip }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) as Promise<Row[]>;

  beforeAll(async () => {
    alpha = await fixtures.createTenant('bitacora-acceso');
    beta = await fixtures.createTenant('bitacora-acceso-b');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
  });
  afterAll(async () => {
    await restoreRegister();
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS bitacora_acceso_falla()');
    await db.auditLog.deleteMany({ where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } } });
    await db.auditLog.deleteMany({ where: { userAgent: 'prueba-601' } });
    await db.invitation.deleteMany({ where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } } });
    await fixtures.cleanUp();
  });

  describe('exportar un reporte a Excel', () => {
    it('por la API deja report.exported con el reporte y los filtros, con el id de la tienda', async () => {
      const res = await exported(owner, {
        report: 'sales.by_category',
        filters: { from: '2026-12-01', to: '2026-12-15', storeId: alpha.store.id },
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ report: 'sales.by_category' });

      const [row] = await exportsOf(alpha.organization.id);
      expect(row).toMatchObject({
        actorUserId: alpha.owner.id,
        action: 'EXPORT',
        theme: 'BUSINESS',
        targetType: 'report',
        targetId: null,
        storeId: alpha.store.id,
        oldValues: null,
        newValues: {
          report: 'sales.by_category',
          filters: { from: '2026-12-01', to: '2026-12-15', storeId: alpha.store.id },
        },
        metadata: { event: 'report.exported', channel: 'APP' },
      });
      expect(row?.sequence).not.toBeNull();
    });

    it('por la web deja el mismo registro que por la API, con su canal', async () => {
      const filters = { from: '2026-11-01', to: '2026-11-30' };
      expect((await exported(owner, { report: 'financial.profit_loss', filters })).status).toBe(201);
      await fromWeb(alpha, (actor) =>
        exportReport(prisma, actor, { report: 'financial.profit_loss', filters }, () => 'archivo'),
      );

      const rows = (await exportsOf(alpha.organization.id)).filter(
        (row) => (row.newValues as { report: string }).report === 'financial.profit_loss',
      );
      const shape = (row: Row) => ({ action: row.action, theme: row.theme, targetType: row.targetType, values: row.newValues });
      expect(rows.map(shape)).toEqual([shape(rows[0] as Row), shape(rows[0] as Row)]);
      expect(rows.map((row) => (row.metadata as { channel: string }).channel)).toEqual(['APP', 'WEB']);
    });

    it('un reporte sin rango de fechas, como el estado del inventario, se registra sin filtros', async () => {
      expect((await exported(owner, { report: 'inventory.stock_status', filters: {} })).status).toBe(201);
      const row = (await exportsOf(alpha.organization.id)).at(-1);
      expect(row?.newValues).toEqual({ report: 'inventory.stock_status', filters: {} });
    });

    it('el archivo se entrega solo después de que el registro se confirma', async () => {
      const build = vi.fn(async () => {
        const committed = await db.auditLog.count({
          where: { organizationId: alpha.organization.id, metadata: { path: ['event'], equals: 'report.exported' } },
        });
        return { committedWhileBuilding: committed };
      });
      const before = (await exportsOf(alpha.organization.id)).length;
      const file = await fromWeb(alpha, (actor) =>
        exportReport(prisma, actor, { report: 'customers.top', filters: { from: '2026-12-01', to: '2026-12-02' } }, build),
      );
      expect(build).toHaveBeenCalledOnce();
      expect(file).toEqual({ committedWhileBuilding: before });
      expect(await exportsOf(alpha.organization.id)).toHaveLength(before + 1);
    });

    it('si el registro falla, no hay archivo: ni por la web ni por la API', async () => {
      const before = (await exportsOf(alpha.organization.id)).length;
      const build = vi.fn(() => 'archivo');
      await failRegister('report.exported');
      try {
        await expect(
          fromWeb(alpha, (actor) =>
            exportReport(prisma, actor, { report: 'sales.detailed', filters: { from: '2026-12-01', to: '2026-12-02' } }, build),
          ),
        ).rejects.toThrow();
        const res = await exported(owner, { report: 'sales.detailed', filters: { from: '2026-12-01', to: '2026-12-02' } });
        expect(res.status).toBe(500);
      } finally {
        await restoreRegister();
      }
      expect(build).not.toHaveBeenCalled();
      expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
    });

    it('si armar el archivo falla, no queda el registro de una exportación que no se entregó', async () => {
      const before = (await exportsOf(alpha.organization.id)).length;
      await expect(
        fromWeb(alpha, (actor) =>
          exportReport(prisma, actor, { report: 'inventory.valuation', filters: {} }, () => {
            throw new Error('sin memoria');
          }),
        ),
      ).rejects.toThrow('sin memoria');
      expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
    });

    it('el núcleo impone la tienda del administrador: sin filtro o con otra tienda, se anota y se arma con la suya', async () => {
      const adminOf = (tenant: Tenant): Actor => ({
        userId: tenant.admin.id,
        organizationId: tenant.organization.id,
        role: 'ADMIN',
        storeId: tenant.store.id,
        channel: { kind: 'WEB' },
      });
      const asAdmin = <Result>(work: (actor: Actor) => Promise<Result>) =>
        runAsTenant(alpha.organization.id, () => work(adminOf(alpha)));
      const before = (await exportsOf(alpha.organization.id)).length;

      const without = await asAdmin((actor) =>
        exportReport(prisma, actor, { report: 'receivables.debts', filters: {} }, (_tx, filters) => filters),
      );
      const asked = await asAdmin((actor) =>
        exportReport(
          prisma,
          actor,
          { report: 'receivables.debts', filters: { storeId: beta.store.id } },
          (_tx, filters) => filters,
        ),
      );

      expect(without).toEqual({ storeId: alpha.store.id });
      expect(asked).toEqual({ storeId: alpha.store.id });
      const rows = (await exportsOf(alpha.organization.id)).slice(before);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toMatchObject({
          actorUserId: alpha.admin.id,
          storeId: alpha.store.id,
          newValues: { report: 'receivables.debts', filters: { storeId: alpha.store.id } },
        });
      }
    });

    it('el propietario conserva el filtro que pide, o ninguno', async () => {
      const without = await fromWeb(alpha, (actor) =>
        exportReport(prisma, actor, { report: 'receivables.debts', filters: {} }, (_tx, filters) => filters),
      );
      expect(without).toEqual({});
      const picked = await fromWeb(alpha, (actor) =>
        exportReport(prisma, actor, { report: 'receivables.debts', filters: { storeId: alpha.store.id } }, (_tx, filters) => filters),
      );
      expect(picked).toEqual({ storeId: alpha.store.id });
    });

    it('el administrador recibe 403; una tienda ajena, un reporte desconocido o un rango inválido no registran nada', async () => {
      const before = (await exportsOf(alpha.organization.id)).length;
      expect((await exported(admin, { report: 'sales.detailed', filters: { from: '2026-12-01', to: '2026-12-02' } })).status).toBe(403);
      const foreign = await exported(owner, {
        report: 'sales.detailed',
        filters: { from: '2026-12-01', to: '2026-12-02', storeId: beta.store.id },
      });
      expect(foreign.status).toBe(404);
      expect((await exported(owner, { report: 'customers.cohorts', filters: {} })).status).toBe(422);
      expect((await exported(owner, { report: 'sales.detailed', filters: {} })).status).toBe(422);
      expect((await exported(owner, { report: 'sales.detailed', filters: { from: '2026-12-09', to: '2026-12-01' } })).status).toBe(422);
      expect(
        (await exported(owner, { report: 'inventory.stock_status', filters: { from: '2026-12-01', to: '2026-12-02' } })).status,
      ).toBe(422);
      expect(await exportsOf(alpha.organization.id)).toHaveLength(before);
      expect(await exportsOf(beta.organization.id)).toHaveLength(0);
    });
  });

  describe('entrar y salir', () => {
    it('una entrada y una salida quedan con la persona, su negocio y la IP', async () => {
      const ip = nextIp();
      const res = await signInAs(alpha.owner.email, PASSWORD, ip);
      expect(res.status).toBe(200);
      const signOut = await request(app)
        .post('/api/auth/sign-out')
        .set({ ...APP_HEADERS, cookie: cookieOf(res), 'x-forwarded-for': ip, 'user-agent': 'prueba-601' });
      expect(signOut.status).toBe(200);
      const rows = await byIp(ip);
      expect(rows.map((row) => [(row.metadata as { event: string }).event, row.actorUserId, row.organizationId, row.theme])).toEqual([
        ['auth.login', alpha.owner.id, alpha.organization.id, 'USERS'],
        ['auth.logout', alpha.owner.id, alpha.organization.id, 'USERS'],
      ]);
    });

    it('una clave equivocada deja auth.login_failed con la persona y su negocio, sin la clave ni el correo', async () => {
      const ip = nextIp();
      const wrong = 'Equivocada#601';
      expect((await signInAs(alpha.admin.email, wrong, ip)).status).toBe(401);
      const [row, ...rest] = await byIp(ip);
      expect(rest).toEqual([]);
      expect(row).toMatchObject({
        actorUserId: alpha.admin.id,
        organizationId: alpha.organization.id,
        action: 'LOGIN_FAILED',
        theme: 'USERS',
        targetType: 'user',
        targetId: alpha.admin.id,
        newValues: { reason: 'INVALID_CREDENTIALS' },
        metadata: { event: 'auth.login_failed', channel: 'APP' },
      });
      const text = stored(row);
      expect(text).not.toContain(wrong);
      expect(text).not.toContain(alpha.admin.email);
    });

    it('un correo que no es de nadie queda sin persona ni negocio, y sin el correo tecleado', async () => {
      const ip = nextIp();
      const email = `nadie-${randomUUID().slice(0, 8)}@pos.test`;
      expect((await signInAs(email, 'Cualquiera#601', ip)).status).toBe(401);
      const [row, ...rest] = await byIp(ip);
      expect(rest).toEqual([]);
      expect(row).toMatchObject({
        actorUserId: null,
        organizationId: null,
        targetId: null,
        newValues: { reason: 'UNKNOWN_USER' },
        metadata: { event: 'auth.login_failed', channel: 'APP' },
      });
      expect(stored(row)).not.toContain(email);
      expect(stored(row)).not.toContain('Cualquiera#601');
    });

    it('una persona suspendida que intenta entrar con su clave queda con el motivo', async () => {
      const suspended = await fixtures.createUser('bitacora-acceso-suspendida');
      await db.membership.create({
        data: { userId: suspended.id, organizationId: beta.organization.id, role: 'ADMIN', defaultStoreId: beta.store.id, status: 'REVOKED' },
      });
      const ip = nextIp();
      expect((await signInAs(suspended.email, PASSWORD, ip)).status).toBe(403);
      const rows = await byIp(ip);
      expect(rows.map((row) => [row.actorUserId, row.organizationId, row.newValues])).toEqual([
        [suspended.id, beta.organization.id, { reason: 'ACCESS_DENIED' }],
      ]);
    });

    it('si la Bitácora falla, el intento fallido responde igual', async () => {
      await failRegister('auth.login_failed');
      try {
        expect((await signInAs(alpha.admin.email, 'Equivocada#601')).status).toBe(401);
      } finally {
        await restoreRegister();
      }
    });
  });

  describe('el vendedor propio que se repara al entrar', () => {
    it('queda como seller.created en la misma transacción, sin el nombre de la persona', async () => {
      await db.seller.deleteMany({ where: { userId: alpha.admin.id } });
      await signIn(app, alpha.admin.email);
      const seller = await db.seller.findFirstOrThrow({ where: { userId: alpha.admin.id, organizationId: alpha.organization.id } });
      const rows = (await db.auditLog.findMany({ where: { targetId: seller.id } })) as Row[];
      expect(rows.map((row) => [row.actorUserId, row.organizationId, row.theme, row.newValues, row.metadata])).toEqual([
        [
          alpha.admin.id,
          alpha.organization.id,
          'CATALOG',
          { name: '***', userId: alpha.admin.id, isActive: true },
          { event: 'seller.created', channel: 'APP' },
        ],
      ]);

      await signIn(app, alpha.admin.email);
      expect(await db.auditLog.count({ where: { targetId: seller.id } })).toBe(1);
    });
  });

  describe('las invitaciones', () => {
    it('crearla, reinvitar y revocarla guardan el rol y la tienda, nunca el correo', async () => {
      const email = `invitada-${randomUUID().slice(0, 8)}@pos.test`;
      const invite = () =>
        request(app).post('/api/v1/invitations').set('cookie', owner).send({ email, storeId: alpha.store.id });
      const first = await invite();
      expect(first.status).toBe(201);
      const second = await invite();
      expect(second.status).toBe(201);
      expect(
        (await request(app).delete(`/api/v1/invitations/${second.body.id as string}`).set('cookie', owner)).status,
      ).toBe(204);

      const rows = (await db.auditLog.findMany({
        where: { targetId: { in: [first.body.id as string, second.body.id as string] } },
        orderBy: { sequence: 'asc' },
      })) as Row[];
      expect(rows.map((row) => [(row.metadata as { event: string }).event, row.targetId, row.oldValues, row.newValues])).toEqual([
        ['invitation.created', first.body.id, null, { role: 'ADMIN', storeId: alpha.store.id }],
        ['invitation.cancelled', first.body.id, { role: 'ADMIN', storeId: alpha.store.id }, null],
        ['invitation.created', second.body.id, null, { role: 'ADMIN', storeId: alpha.store.id }],
        ['invitation.cancelled', second.body.id, { role: 'ADMIN', storeId: alpha.store.id }, null],
      ]);
      expect(stored(rows)).not.toContain(email);

      const read = await request(app).get('/api/v1/audit-logs').query({ event: 'invitation.created', limit: 1 }).set('cookie', owner);
      expect(read.body.data[0]).toMatchObject({ eventLabel: 'Invitación creada', description: `Administrador · ${alpha.store.name}` });
    });

    it('aceptarla guarda quién invitó con su id, sin el correo', async () => {
      const person = await fixtures.createUser('bitacora-acceso-invitada');
      const invitation = await request(app)
        .post('/api/v1/invitations')
        .set('cookie', owner)
        .send({ email: person.email, storeId: alpha.store.id });
      expect(invitation.status).toBe(201);
      const cookie = await signIn(app, person.email);
      const accepted = await request(app)
        .post('/api/auth/organization/accept-invitation')
        .set({ ...APP_HEADERS, cookie })
        .send({ invitationId: invitation.body.id });
      expect(accepted.status).toBe(200);
      const row = (await db.auditLog.findFirstOrThrow({
        where: { targetId: invitation.body.id as string, metadata: { path: ['event'], equals: 'invitation.accepted' } },
      })) as Row;
      expect(row).toMatchObject({
        actorUserId: person.id,
        organizationId: alpha.organization.id,
        newValues: { role: 'ADMIN', storeId: alpha.store.id, invitedBy: alpha.owner.id },
      });
      expect(stored(row)).not.toContain(person.email);
    });

    it('un registro viejo con el correo se sigue leyendo', async () => {
      await db.auditLog.create({
        data: {
          organizationId: alpha.organization.id,
          actorUserId: alpha.owner.id,
          action: 'CREATE',
          targetType: 'invitation',
          targetId: randomUUID(),
          newValues: { email: 'vieja@pos.test', role: 'ADMIN' },
          metadata: { event: 'invitation.created' },
          createdAt: new Date('2026-01-02T15:00:00Z'),
        },
      });
      const read = await request(app)
        .get('/api/v1/audit-logs')
        .query({ event: 'invitation.created', from: '2026-01-02', to: '2026-01-02' })
        .set('cookie', owner);
      expect(read.body.data).toMatchObject([{ description: 'vieja@pos.test' }]);
    });
  });
});
