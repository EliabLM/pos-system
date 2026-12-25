import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { APP_HEADERS, createTenantFixtures, nextIp, PASSWORD, signIn, type Member, type Tenant } from '../test/fixtures.js';

const USERS = '/api/v1/users';
const USER = '/api/v1/users/{id}';
const PASSWORD_PATH = '/api/v1/users/{id}/password';
const RESTORE = '/api/v1/users/{id}/restore';
const ME = '/api/v1/me';
const AUDIT = '/api/v1/audit-logs';
const NEW_PASSWORD = 'Otra#Clave2026';
const COMMON_PASSWORD = 'Password123!';
const COMMON_PASSWORD_HASH = '$2b$12$wdmElxU3smPPNtGs9rkyLe7s00.9X2YclMqGqJPVJ4BV.YjckMc16';
const CLIENT_ID = 'https://assistant.example.com/oauth/355-client.json';

describe('usuarios y membresías por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let shared: Member;
  let coOwner: Member;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const send = async (method: HttpMethod, path: string, cookie: string, id: string, body?: object) => {
    const pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };
  const list = async (cookie: string, query: Record<string, string | number> = {}) => {
    const res = await request(app).get(USERS).query(query).set('cookie', cookie);
    assertMatchesContract(contract, res, 'get', USERS);
    return res;
  };
  const emails = (res: request.Response) => (res.body.data as { email: string }[]).map((item) => item.email);
  const me = async (cookie: string) => (await request(app).get(ME).set('cookie', cookie)).status;
  const signInStatus = async (email: string, password: string) =>
    (
      await request(app)
        .post('/api/auth/sign-in/email')
        .set({ ...APP_HEADERS, 'x-forwarded-for': nextIp() })
        .send({ email, password })
    ).status;

  const newAdmin = async (label: string) => {
    const member = await fixtures.createUser(label);
    const organizationId = alpha.organization.id;
    await db.membership.create({
      data: { userId: member.id, organizationId, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    await db.seller.create({ data: { organizationId, userId: member.id, name: member.name } });
    const cookie = await signIn(app, member.email);
    const connection = { clientId: CLIENT_ID, userId: member.id, referenceId: organizationId };
    await db.oauthConsent.create({ data: { ...connection, scopes: ['pos:read'], createdAt: new Date() } });
    await db.oauthRefreshToken.create({ data: { ...connection, token: `355-${member.id}` } });
    return { member, cookie };
  };

  const whileUncommitted = async <T>(
    write: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<unknown>,
    call: () => Promise<T>,
  ): Promise<T> => {
    const pending = await db.$transaction(
      async (tx) => {
        await write(tx);
        let answered = false;
        const response = call().finally(() => (answered = true));
        await vi.waitFor(
          async () => {
            const [row] = await db.$queryRaw<{ waiting: number }[]>`
              SELECT count(*)::int AS waiting FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`;
            expect(answered || (row?.waiting ?? 0) > 0).toBe(true);
          },
          { timeout: 20_000, interval: 50 },
        );
        return { response };
      },
      { timeout: 30_000 },
    );
    return pending.response;
  };

  const lifecycleOf = async (userId: string) => {
    const organizationId = alpha.organization.id;
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const membership = await db.membership.findFirstOrThrow({ where: { userId, organizationId } });
    const seller = await db.seller.findFirstOrThrow({ where: { userId, organizationId } });
    return {
      userDeleted: user.isDeleted,
      userActive: user.isActive,
      membershipDeleted: membership.deletedAt !== null,
      sellerActive: seller.isActive,
      sessions: await db.session.count({ where: { userId } }),
      connections: await db.oauthConsent.count({ where: { userId, referenceId: organizationId } }),
      refreshTokens: await db.oauthRefreshToken.count({ where: { userId, referenceId: organizationId } }),
    };
  };
  const ALIVE = { userDeleted: false, userActive: true, membershipDeleted: false, sellerActive: true };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    shared = await fixtures.createUser('compartido');
    coOwner = await fixtures.createUser('copropietario');
    await db.membership.createMany({
      data: [
        { userId: shared.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
        { userId: shared.id, organizationId: beta.organization.id, role: 'ADMIN', defaultStoreId: beta.store.id },
        { userId: coOwner.id, organizationId: alpha.organization.id, role: 'OWNER' },
      ],
    });
    await db.seller.create({ data: { organizationId: alpha.organization.id, userId: alpha.admin.id, name: alpha.admin.name } });
    await db.oauthClient.create({ data: { clientId: CLIENT_ID, name: 'Asistente 355' } });
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(async () => {
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS fail_355 ON sellers');
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS fail_355()');
    await db.oauthRefreshToken.deleteMany({ where: { clientId: CLIENT_ID } });
    await db.oauthConsent.deleteMany({ where: { clientId: CLIENT_ID } });
    await db.oauthClient.deleteMany({ where: { clientId: CLIENT_ID } });
    await fixtures.cleanUp();
  });

  describe('GET /users', () => {
    it('lista las personas de la organización con rol, tienda y estado', async () => {
      const res = await list(owner);

      expect(res.status).toBe(200);
      expect(emails(res).sort()).toEqual([alpha.owner.email, alpha.admin.email, shared.email, coOwner.email].sort());
      expect(res.body.data.find((item: { id: string }) => item.id === alpha.admin.id)).toEqual({
        id: alpha.admin.id,
        name: alpha.admin.name,
        email: alpha.admin.email,
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerified: expect.any(Boolean),
        store: { id: alpha.store.id, name: alpha.store.name },
        lastLoginAt: expect.any(String),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        passwordChangedAt: null,
      });
      expect(res.body.data.find((item: { id: string }) => item.id === alpha.owner.id)).toMatchObject({
        role: 'OWNER',
        store: null,
      });
    });

    it('filtra por rol y busca por nombre o correo', async () => {
      expect(emails(await list(owner, { role: 'OWNER' })).sort()).toEqual([alpha.owner.email, coOwner.email].sort());
      expect(emails(await list(owner, { search: 'COMPARTIDO' }))).toEqual([shared.email]);
    });

    it('pagina por cursor sin repetir ni saltar', async () => {
      const first = await list(owner, { limit: 3 });
      const second = await list(owner, { limit: 3, cursor: first.body.pageInfo.nextCursor });

      expect(emails(first)).toHaveLength(3);
      expect([...emails(first), ...emails(second)].sort()).toEqual(emails(await list(owner)).sort());
      expect(second.body.pageInfo).toEqual({ nextCursor: null });
      expect((await list(owner, { cursor: 'no-es-un-cursor' })).status).toBe(422);
    });

    it('cada organización ve a los suyos y el administrador recibe 403', async () => {
      expect(emails(await list(betaOwner)).sort()).toEqual([beta.owner.email, beta.admin.email, shared.email].sort());
      expect((await list(admin)).status).toBe(403);
    });
  });

  describe('GET /users/{id}', () => {
    it('da el detalle de una persona de la organización', async () => {
      const res = await send('get', USER, owner, shared.id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: shared.id, email: shared.email, role: 'ADMIN', store: { id: alpha.store.id } });
    });

    it.each(['INVITED', 'REVOKED'] as const)('un propietario con la membresía %s sale con su rol, no como ADMIN', async (status) => {
      const member = await fixtures.createUser(`propietario-${status.toLowerCase()}`);
      await db.membership.create({
        data: { userId: member.id, organizationId: alpha.organization.id, role: 'OWNER', status },
      });

      const detail = await send('get', USER, owner, member.id);
      const edited = await send('patch', USER, owner, member.id, { name: 'Sin acceso' });

      expect(detail.body).toMatchObject({ id: member.id, role: 'OWNER' });
      expect(edited.body).toMatchObject({ id: member.id, role: 'OWNER' });
      await db.membership.deleteMany({ where: { userId: member.id } });
    });

    it('una persona de otra organización no existe y el administrador recibe 403', async () => {
      expect((await send('get', USER, owner, beta.admin.id)).status).toBe(404);
      expect((await send('get', USER, admin, alpha.admin.id)).status).toBe(403);
    });
  });

  describe('PATCH /users/{id}', () => {
    it('cambia el nombre, que acompaña su vendedor, y la tienda del administrador', async () => {
      const store = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Tienda norte', address: 'Calle 2' },
        select: { id: true, name: true },
      });

      const res = await send('patch', USER, owner, alpha.admin.id, { name: 'Administradora Alfa', storeId: store.id });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ name: 'Administradora Alfa', store });
      const seller = await db.seller.findFirstOrThrow({ where: { userId: alpha.admin.id } });
      expect(seller.name).toBe('Administradora Alfa');
    });

    it('rechaza campos desconocidos, un cambio vacío y la contraseña por aquí', async () => {
      for (const body of [{ organizationId: beta.organization.id }, {}, { password: NEW_PASSWORD }]) {
        expect((await send('patch', USER, owner, alpha.admin.id, body)).status).toBe(422);
      }
    });

    it('no asigna una tienda inactiva ni de otra organización', async () => {
      const inactive = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Tienda cerrada', address: 'Calle 3', isActive: false },
        select: { id: true },
      });
      for (const storeId of [inactive.id, beta.store.id]) {
        const res = await send('patch', USER, owner, alpha.admin.id, { storeId });
        expect(res.status).toBe(422);
        expect(res.body.detail).toMatch(/no es de tu organización/);
      }
    });

    it('no deja a un administrador sin tienda, ni cambia nada de lo que venía con ello', async () => {
      const { member } = await newAdmin('sin-tienda');

      for (const body of [{ storeId: null }, { storeId: null, role: 'ADMIN', name: 'Otro nombre' }]) {
        const res = await send('patch', USER, owner, member.id, body);

        expect(res.status).toBe(422);
        expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
        expect(res.body.detail).toBe('Un administrador no puede quedar sin tienda');
      }
      const after = await send('get', USER, owner, member.id);
      expect(after.body).toMatchObject({ name: member.name, store: { id: alpha.store.id } });
    });

    it('a un propietario sí lo deja sin tienda', async () => {
      await db.membership.updateMany({ where: { userId: coOwner.id }, data: { defaultStoreId: alpha.store.id } });

      const res = await send('patch', USER, owner, coOwner.id, { storeId: null });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ role: 'OWNER', store: null });
    });

    it('el propietario no se quita su rol ni cambia el de otro propietario', async () => {
      expect((await send('patch', USER, owner, alpha.owner.id, { role: 'ADMIN' })).status).toBe(422);
      expect((await send('patch', USER, owner, coOwner.id, { role: 'ADMIN' })).status).toBe(403);
    });

    it('no cambia los datos de quien también está en otra organización, pero sí su tienda aquí', async () => {
      for (const body of [{ name: 'Otro nombre' }, { email: 'otro-355@pos.test' }, { isActive: false }]) {
        const res = await send('patch', USER, owner, shared.id, body);
        expect(res.status).toBe(409);
      }
      const user = await db.user.findUniqueOrThrow({ where: { id: shared.id } });
      expect(user).toMatchObject({ name: shared.name, email: shared.email, isActive: true });
      expect((await send('patch', USER, owner, shared.id, { storeId: alpha.store.id })).status).toBe(200);
    });

    it('quien queda desactivado pierde la sesión abierta y no vuelve a entrar', async () => {
      const { member, cookie } = await newAdmin('desactivada');
      expect(await me(cookie)).toBe(200);

      const res = await send('patch', USER, owner, member.id, { isActive: false });

      expect(res.body).toMatchObject({ status: 'INACTIVE' });
      expect([401, 403]).toContain(await me(cookie));
      expect(await signInStatus(member.email, PASSWORD)).not.toBe(200);
    });

    it('un correo nuevo queda sin confirmar; cambiar otra cosa conserva la confirmación', async () => {
      const { member } = await newAdmin('correo-confirmado');
      await db.user.update({ where: { id: member.id }, data: { emailVerified: true } });

      expect((await send('patch', USER, owner, member.id, { name: 'Nombre nuevo' })).status).toBe(200);
      expect((await db.user.findUniqueOrThrow({ where: { id: member.id } })).emailVerified).toBe(true);

      expect((await send('patch', USER, owner, member.id, { email: `nuevo-${member.email}` })).status).toBe(200);
      expect((await db.user.findUniqueOrThrow({ where: { id: member.id } })).emailVerified).toBe(false);
    });

    it('rechaza un correo que ya usa otra persona', async () => {
      const res = await send('patch', USER, owner, alpha.admin.id, { email: beta.owner.email });
      expect(res.status).toBe(409);
    });

    it('no toca personas de otra organización y el administrador recibe 403', async () => {
      expect((await send('patch', USER, owner, beta.admin.id, { name: 'Intruso' })).status).toBe(404);
      expect((await send('patch', USER, admin, alpha.admin.id, { name: 'Yo' })).status).toBe(403);
      const user = await db.user.findUniqueOrThrow({ where: { id: beta.admin.id } });
      expect(user.name).toBe(beta.admin.name);
    });
  });

  describe('POST /users/{id}/password', () => {
    it('cambia la contraseña y cierra todas sus sesiones, sin devolverla ni auditarla', async () => {
      const { member, cookie } = await newAdmin('clave');
      expect(await me(cookie)).toBe(200);

      const res = await send('post', PASSWORD_PATH, owner, member.id, { password: NEW_PASSWORD });

      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(await me(cookie)).toBe(401);
      expect(await db.session.count({ where: { userId: member.id } })).toBe(0);
      expect(await signInStatus(member.email, NEW_PASSWORD)).toBe(200);
      const { sequence, ...audit } = await db.auditLog.findFirstOrThrow({
        where: { targetId: member.id, action: 'PASSWORD_CHANGE' },
      });
      expect(sequence).not.toBeNull();
      expect(JSON.stringify(audit)).not.toContain(NEW_PASSWORD);
      expect(JSON.stringify(audit)).not.toMatch(/\$2[aby]\$/);
    });

    it('desconecta sus asistentes y la auditoría dice cuántos', async () => {
      const { member } = await newAdmin('clave-asistentes');

      await send('post', PASSWORD_PATH, owner, member.id, { password: NEW_PASSWORD });

      expect(await lifecycleOf(member.id)).toMatchObject({ sessions: 0, connections: 0, refreshTokens: 0 });
      const res = await request(app).get(AUDIT).query({ limit: 1 }).set('cookie', owner);
      expect(res.body.data).toMatchObject([
        {
          event: 'user.password_changed',
          description: `${member.name} · sesiones cerradas: 2 · asistentes desconectados: 1`,
        },
      ]);
    });

    it('si no se pueden desconectar los asistentes, la contraseña no cambia', async () => {
      const { member, cookie } = await newAdmin('clave-a-medias');
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION fail_449() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'falla de prueba 449'; END $$ LANGUAGE plpgsql`);
      await db.$executeRawUnsafe(`
        CREATE TRIGGER fail_449 BEFORE DELETE ON oauth_consents FOR EACH ROW
        WHEN (OLD.user_id = '${member.id}') EXECUTE FUNCTION fail_449()`);
      try {
        const res = await send('post', PASSWORD_PATH, owner, member.id, { password: NEW_PASSWORD });
        expect(res.status).toBe(500);
      } finally {
        await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS fail_449 ON oauth_consents');
        await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS fail_449()');
      }
      expect(await lifecycleOf(member.id)).toMatchObject({ sessions: 2, connections: 1, refreshTokens: 1 });
      expect(await me(cookie)).toBe(200);
      expect(await signInStatus(member.email, NEW_PASSWORD)).toBe(401);
    });

    it('nadie cambia su contraseña por Better Auth, que no desconectaría sus asistentes', async () => {
      const { member, cookie } = await newAdmin('clave-propia');

      const res = await request(app)
        .post('/api/auth/change-password')
        .set({ ...APP_HEADERS, 'x-forwarded-for': nextIp(), cookie })
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true });

      expect(res.status).toBe(404);
      expect(await signInStatus(member.email, NEW_PASSWORD)).toBe(401);
      expect(await signInStatus(member.email, PASSWORD)).toBe(200);
    });

    it('exige la política de contraseñas del registro y rechaza campos desconocidos', async () => {
      for (const body of [{ password: 'corta' }, { password: NEW_PASSWORD, userId: beta.admin.id }]) {
        expect((await send('post', PASSWORD_PATH, owner, alpha.admin.id, body)).status).toBe(422);
      }
    });

    it('rechaza una contraseña muy común y deja entrar a quien ya la tenía', async () => {
      const { member } = await newAdmin('clave-comun');

      const rejected = await send('post', PASSWORD_PATH, owner, member.id, { password: COMMON_PASSWORD });
      expect(rejected.status).toBe(422);
      expect(JSON.stringify(rejected.body)).toContain('La contraseña es muy común');

      await db.account.updateMany({
        where: { userId: member.id, providerId: 'credential' },
        data: { password: COMMON_PASSWORD_HASH },
      });
      expect(await signInStatus(member.email, COMMON_PASSWORD)).toBe(200);
    });

    it('no cambia la de un propietario, la de quien está en otra organización ni la de otra organización', async () => {
      expect((await send('post', PASSWORD_PATH, owner, coOwner.id, { password: NEW_PASSWORD })).status).toBe(403);
      expect((await send('post', PASSWORD_PATH, owner, shared.id, { password: NEW_PASSWORD })).status).toBe(409);
      expect((await send('post', PASSWORD_PATH, owner, beta.admin.id, { password: NEW_PASSWORD })).status).toBe(404);
      expect((await send('post', PASSWORD_PATH, admin, alpha.admin.id, { password: NEW_PASSWORD })).status).toBe(403);
      expect(await signInStatus(shared.email, NEW_PASSWORD)).toBe(401);
    });
  });

  describe('DELETE /users/{id} y POST /users/{id}/restore', () => {
    let target: Awaited<ReturnType<typeof newAdmin>>;
    beforeEach(async () => {
      target = await newAdmin(`baja-${Math.random().toString(36).slice(2, 8)}`);
    });

    it('la baja desactiva el vendedor, cierra las sesiones y revoca los asistentes', async () => {
      const res = await send('delete', USER, owner, target.member.id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: target.member.id, status: 'DELETED' });
      expect(await lifecycleOf(target.member.id)).toEqual({
        userDeleted: true,
        userActive: false,
        membershipDeleted: true,
        sellerActive: false,
        sessions: 0,
        connections: 0,
        refreshTokens: 0,
      });
      expect(await me(target.cookie)).toBe(401);
      expect(emails(await list(owner))).not.toContain(target.member.email);
      expect(emails(await list(owner, { status: 'deleted' }))).toContain(target.member.email);
    });

    it('si algo falla a mitad, nada queda a medias', async () => {
      const before = await lifecycleOf(target.member.id);
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION fail_355() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'falla de prueba 355'; END $$ LANGUAGE plpgsql`);
      await db.$executeRawUnsafe(`
        CREATE TRIGGER fail_355 BEFORE UPDATE ON sellers FOR EACH ROW
        WHEN (OLD.user_id = '${target.member.id}') EXECUTE FUNCTION fail_355()`);
      try {
        const res = await send('delete', USER, owner, target.member.id);
        expect(res.status).toBe(500);
      } finally {
        await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS fail_355 ON sellers');
      }

      expect(before).toMatchObject({ ...ALIVE, connections: 1, refreshTokens: 1 });
      expect(before.sessions).toBeGreaterThan(0);
      expect(await lifecycleOf(target.member.id)).toEqual(before);
    });

    it('restaurar reactiva a la persona y a su vendedor; puede volver a entrar', async () => {
      await send('delete', USER, owner, target.member.id);

      const res = await send('post', RESTORE, owner, target.member.id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: target.member.id, status: 'ACTIVE', role: 'ADMIN' });
      expect(await lifecycleOf(target.member.id)).toMatchObject(ALIVE);
      expect(await signInStatus(target.member.email, 'Registro#2026')).toBe(200);
      expect((await lifecycleOf(target.member.id)).connections).toBe(0);
    });

    it('restaurar da 409 si otra persona toma su correo mientras tanto', async () => {
      const { id, email } = target.member;
      await send('delete', USER, owner, id);
      let other = '';

      const res = await whileUncommitted(
        async (tx) => ({ id: other } = await tx.user.create({ data: { name: 'Correo tomado', email } })),
        () => send('post', RESTORE, owner, id),
      );

      await db.user.delete({ where: { id: other } });
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Ya existe un usuario con ese email');
      expect(await lifecycleOf(id)).toMatchObject({ userDeleted: true, membershipDeleted: true, sellerActive: false });
    });

    it('la baja y la restauración quedan en la auditoría, con quién y a quién', async () => {
      const { id, name } = target.member;
      await send('delete', USER, owner, id);
      await send('post', RESTORE, owner, id);

      const res = await request(app).get(AUDIT).query({ limit: 2 }).set('cookie', owner);
      assertMatchesContract(contract, res, 'get', AUDIT);

      const by = { id: alpha.owner.id, name: alpha.owner.name };
      expect(res.body.data).toMatchObject([
        { event: 'user.restored', eventLabel: 'Usuario restaurado', description: `${name} · Administrador`, user: by, channel: 'APP' },
        { event: 'user.removed', eventLabel: 'Usuario dado de baja', description: `${name} · Administrador`, user: by, channel: 'APP' },
      ]);
    });

    it('solo se restaura a quien está dado de baja', async () => {
      expect((await send('post', RESTORE, owner, target.member.id)).status).toBe(404);
    });

    it('rechaza la baja de quien tiene ventas o movimientos, sin cambiar nada', async () => {
      const product = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Producto 355', costPrice: 1, salePrice: 2, currentStock: 1 },
        select: { id: true },
      });
      await db.stockMovement.create({
        data: {
          organizationId: alpha.organization.id,
          productId: product.id,
          type: 'IN',
          quantity: 1,
          previousStock: 0,
          newStock: 1,
          userId: target.member.id,
        },
      });

      const before = await lifecycleOf(target.member.id);

      const res = await send('delete', USER, owner, target.member.id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ status: 409, type: expect.stringContaining('conflict') });
      expect(await lifecycleOf(target.member.id)).toEqual(before);
    });

    it('rechaza la baja de quien está en otra organización, de sí mismo y de otro propietario', async () => {
      expect((await send('delete', USER, owner, shared.id)).status).toBe(409);
      expect((await send('delete', USER, owner, alpha.owner.id)).status).toBe(422);
      expect((await send('delete', USER, owner, coOwner.id)).status).toBe(403);
      const membership = await db.membership.findFirstOrThrow({ where: { userId: shared.id, organizationId: alpha.organization.id } });
      expect(membership.deletedAt).toBeNull();
    });

    it('no da la baja a quien entra a otra organización mientras tanto', async () => {
      const userId = target.member.id;
      const before = await lifecycleOf(userId);

      const res = await whileUncommitted(
        (tx) => tx.membership.create({ data: { userId, organizationId: beta.organization.id, role: 'ADMIN' } }),
        () => send('delete', USER, owner, userId),
      );

      expect(res.status).toBe(409);
      expect(await lifecycleOf(userId)).toEqual(before);
      expect(await me(target.cookie)).toBe(200);
      await db.membership.deleteMany({ where: { userId, organizationId: beta.organization.id } });
    });

    it('no toca personas de otra organización y el administrador recibe 403', async () => {
      expect((await send('delete', USER, betaOwner, target.member.id)).status).toBe(404);
      expect((await send('delete', USER, admin, target.member.id)).status).toBe(403);
      await send('delete', USER, owner, target.member.id);
      expect((await send('post', RESTORE, betaOwner, target.member.id)).status).toBe(404);
      expect((await send('post', RESTORE, admin, target.member.id)).status).toBe(403);
      expect((await lifecycleOf(target.member.id)).membershipDeleted).toBe(true);
    });
  });
});
