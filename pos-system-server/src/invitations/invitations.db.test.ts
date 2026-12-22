import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { APP_HEADERS, createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const INVITATIONS = '/api/v1/invitations';
const INVITATION = '/api/v1/invitations/{id}';
const PREVIEW = '/api/v1/invitations/{id}/preview';
const ACCEPT = '/api/auth/organization/accept-invitation';
const ME = '/api/v1/me';

describe('invitaciones por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;

  const invitationsOf = (email: string) => db.invitation.count({ where: { email } });
  const invite = async (cookie: string, body: object) => {
    const res = await request(app).post(INVITATIONS).set('cookie', cookie).send(body);
    assertMatchesContract(contract, res, 'post', INVITATIONS);
    return res;
  };
  const invited = async (cookie: string, email: string, storeId: string) => {
    const res = await invite(cookie, { email, storeId });
    expect(res.status).toBe(201);
    return res.body as { id: string; email: string };
  };
  const list = async (cookie: string) => {
    const res = await request(app).get(INVITATIONS).set('cookie', cookie);
    assertMatchesContract(contract, res, 'get', INVITATIONS);
    return res;
  };
  const cancel = async (cookie: string, id: string) => {
    const res = await request(app).delete(INVITATION.replace('{id}', id)).set('cookie', cookie);
    assertMatchesContract(contract, res, 'delete', INVITATION);
    return res;
  };
  const auditedAsCancelled = async (email: string) => {
    const ids = (await db.invitation.findMany({ where: { email }, select: { id: true } })).map((row) => row.id);
    const rows = await db.auditLog.findMany({
      where: { targetId: { in: ids }, metadata: { path: ['event'], equals: 'invitation.cancelled' } },
      select: { targetId: true },
    });
    return rows.map((row) => row.targetId).sort();
  };
  const statusOf = async (id: string) => (await db.invitation.findUniqueOrThrow({ where: { id } })).status;
  const idsOf = (res: request.Response) => (res.body.data as { id: string }[]).map((item) => item.id);
  const accept = async (person: Member, invitationId: string) => {
    const cookie = await signIn(app, person.email);
    const res = await request(app)
      .post(ACCEPT)
      .set({ ...APP_HEADERS, cookie })
      .send({ invitationId });
    return { res, cookie };
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
  });
  afterAll(() => fixtures.cleanUp());

  describe('POST /invitations', () => {
    it('invita como administrador de la tienda y quien acepta queda así', async () => {
      const person = await fixtures.createUser('invitado');

      const res = await invite(owner, { email: ` ${person.email.toUpperCase()} `, storeId: alpha.store.id });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        email: person.email,
        role: 'ADMIN',
        store: { id: alpha.store.id, name: alpha.store.name },
        expiresAt: expect.any(String),
        url: `http://localhost:3000/invitacion/${res.body.id}`,
      });
      const days = (Date.parse(res.body.expiresAt) - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(6.9);
      expect(days).toBeLessThanOrEqual(7);

      const accepted = await accept(person, res.body.id);

      expect(accepted.res.status).toBe(200);
      const me = await request(app).get(ME).set('cookie', accepted.cookie);
      expect(me.body).toMatchObject({
        organization: { id: alpha.organization.id },
        role: 'ADMIN',
        store: { id: alpha.store.id },
      });
      await expect(
        db.seller.count({ where: { userId: person.id, organizationId: alpha.organization.id, isActive: true } }),
      ).resolves.toBe(1);
    });

    it('sin tienda, o con un id que no lo es, 422 y no invita', async () => {
      const email = 'sin-tienda-356@pos.test';

      for (const body of [{ email }, { email, storeId: null }, { email, storeId: 'no-es-uuid' }]) {
        const res = await invite(owner, body);

        expect(res.status).toBe(422);
        expect(res.body.errors).toContainEqual(expect.objectContaining({ field: 'storeId' }));
      }
      await expect(invitationsOf(email)).resolves.toBe(0);
    });

    it('con una tienda de otra organización, inactiva o borrada, 422 y no invita', async () => {
      const email = 'tienda-ajena-356@pos.test';
      const unavailable = async (data: { isActive?: boolean; isDeleted?: boolean }, name: string) =>
        (await db.store.create({ data: { organizationId: alpha.organization.id, name, address: 'Calle 2', ...data } })).id;
      const stores = [
        beta.store.id,
        await unavailable({ isActive: false }, 'Cerrada 356'),
        await unavailable({ isDeleted: true }, 'Borrada 356'),
      ];

      for (const storeId of stores) {
        const res = await invite(owner, { email, storeId });

        expect(res.status).toBe(422);
        expect(res.body.detail).toBe('La tienda no existe, está inactiva o no es de tu organización');
      }
      await expect(invitationsOf(email)).resolves.toBe(0);
    });

    it('no acepta rol, organización ni otros campos: siempre administrador de la organización propia', async () => {
      const email = 'otro-rol-356@pos.test';
      const body = { email, storeId: alpha.store.id };

      for (const extra of [{ role: 'OWNER' }, { organizationId: beta.organization.id }, { resend: true }]) {
        expect((await invite(owner, { ...body, ...extra })).status).toBe(422);
      }
      expect((await invite(owner, { ...body, email: 'no-es-correo' })).status).toBe(422);
      await expect(invitationsOf(email)).resolves.toBe(0);
    });

    it('a quien ya está en la organización, 409; si fue dado de baja, dice que se restaure', async () => {
      const body = { storeId: alpha.store.id };

      const active = await invite(owner, { ...body, email: alpha.admin.email });

      expect(active.status).toBe(409);
      expect(active.body.detail).toBe('Ese correo ya pertenece a la organización');

      const removed = await fixtures.createUser('dado-de-baja');
      await db.membership.create({
        data: { userId: removed.id, organizationId: alpha.organization.id, role: 'ADMIN', deletedAt: new Date() },
      });
      await db.user.update({ where: { id: removed.id }, data: { isDeleted: true, deletedAt: new Date() } });

      const deleted = await invite(owner, { ...body, email: removed.email });

      expect(deleted.status).toBe(409);
      expect(deleted.body.detail).toContain('Restáuralo desde Usuarios');
    });

    it('el administrador recibe 403 y sin sesión 401', async () => {
      const body = { email: 'por-administrador-356@pos.test', storeId: alpha.store.id };

      expect((await invite(admin, body)).status).toBe(403);
      expect((await invite('', body)).status).toBe(401);
      await expect(invitationsOf(body.email)).resolves.toBe(0);
    });
  });

  describe('reinvitar', () => {
    it('cancela la pendiente anterior: solo vale la última, con su tienda', async () => {
      const person = await fixtures.createUser('reinvitado');
      const other = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Sucursal 356', address: 'Calle 3' },
      });
      const first = await invited(owner, person.email, alpha.store.id);

      const second = await invited(owner, person.email.toUpperCase(), other.id);

      const mine = (await list(owner)).body.data.filter((item: { email: string }) => item.email === person.email);
      expect(mine).toEqual([expect.objectContaining({ id: second.id, store: { id: other.id, name: other.name } })]);
      expect((await accept(person, first.id)).res.status).toBe(400);
      const accepted = await accept(person, second.id);
      expect(accepted.res.status).toBe(200);
      expect((await request(app).get(ME).set('cookie', accepted.cookie)).body).toMatchObject({
        role: 'ADMIN',
        store: { id: other.id },
      });
    });

    it('la que se cancela al reinvitar queda en la auditoría', async () => {
      const email = 'reinvitado-auditado-402@pos.test';
      const first = await invited(owner, email, alpha.store.id);

      await invited(owner, email, alpha.store.id);

      const res = await request(app).get('/api/v1/audit-logs').query({ event: 'invitation.cancelled', limit: 1 }).set('cookie', owner);
      expect(res.body.data).toMatchObject([
        {
          eventLabel: 'Invitación revocada',
          description: `Administrador · ${alpha.store.name}`,
          user: { id: alpha.owner.id },
          channel: 'APP',
        },
      ]);
      await expect(auditedAsCancelled(email)).resolves.toEqual([first.id]);
    });

    it('aunque dos peticiones lleguen a la vez, queda una sola pendiente', async () => {
      const email = 'a-la-vez-356@pos.test';

      const responses = await Promise.all(
        Array.from({ length: 5 }, () => invite(owner, { email, storeId: alpha.store.id })),
      );

      expect(responses.map((res) => res.status)).toEqual([201, 201, 201, 201, 201]);
      await expect(db.invitation.count({ where: { email, status: 'pending' } })).resolves.toBe(1);
      const cancelled = await db.invitation.findMany({ where: { email, status: 'canceled' }, select: { id: true } });
      expect(cancelled).toHaveLength(4);
      await expect(auditedAsCancelled(email)).resolves.toEqual(cancelled.map((row) => row.id).sort());
    });
  });

  describe('GET /invitations', () => {
    beforeAll(async () => {
      await db.invitation.deleteMany({ where: { organizationId: { in: [alpha.organization.id, beta.organization.id] } } });
    });

    it('lista solo las pendientes y vigentes de la organización, la más reciente primero', async () => {
      const first = await invited(owner, 'primera-356@pos.test', alpha.store.id);
      const expired = await invited(owner, 'vencida-356@pos.test', alpha.store.id);
      await db.invitation.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const person = await fixtures.createUser('ya-acepto');
      await accept(person, (await invited(owner, person.email, alpha.store.id)).id);
      const last = await invited(owner, 'ultima-356@pos.test', alpha.store.id);
      const foreign = await invited(betaOwner, 'de-beta-356@pos.test', beta.store.id);

      const res = await list(owner);

      expect(res.status).toBe(200);
      expect(idsOf(res)).toEqual([last.id, first.id]);
      expect(res.body.data[0]).toEqual({
        id: last.id,
        email: 'ultima-356@pos.test',
        role: 'ADMIN',
        store: { id: alpha.store.id, name: alpha.store.name },
        expiresAt: expect.any(String),
        url: `http://localhost:3000/invitacion/${last.id}`,
      });
      expect(idsOf(await list(betaOwner))).toEqual([foreign.id]);
    });

    it('el administrador recibe 403 y sin sesión 401', async () => {
      expect((await list(admin)).status).toBe(403);
      expect((await list('')).status).toBe(401);
    });
  });

  describe('DELETE /invitations/{id}', () => {
    it('la cancela: sale de las pendientes y ya no se puede aceptar', async () => {
      const person = await fixtures.createUser('cancelado');
      const { id } = await invited(owner, person.email, alpha.store.id);

      const res = await cancel(owner, id);

      expect(res.status).toBe(204);
      expect(idsOf(await list(owner))).not.toContain(id);
      expect((await accept(person, id)).res.status).toBe(400);
      expect((await cancel(owner, id)).status).toBe(404);
    });

    it('la de otra organización no existe (404) y sigue pendiente', async () => {
      const { id } = await invited(betaOwner, 'intocable-356@pos.test', beta.store.id);

      const res = await cancel(owner, id);

      expect(res.status).toBe(404);
      expect(res.body.detail).toBe('Invitación no encontrada');
      await expect(statusOf(id)).resolves.toBe('pending');
    });

    it('el administrador recibe 403, sin sesión 401 y un id que no lo es 422', async () => {
      const { id } = await invited(owner, 'sigue-en-pie-356@pos.test', alpha.store.id);

      expect((await cancel(admin, id)).status).toBe(403);
      expect((await cancel('', id)).status).toBe(401);
      expect((await cancel(owner, 'no-es-uuid')).status).toBe(422);
      await expect(statusOf(id)).resolves.toBe('pending');
    });
  });

  describe('GET /invitations/{id}/preview', () => {
    const preview = async (id: string) => {
      const res = await request(app).get(PREVIEW.replace('{id}', id));
      assertMatchesContract(contract, res, 'get', PREVIEW);
      return res;
    };

    it('sin sesión muestra la organización, el correo y la tienda de una invitación vigente', async () => {
      const { id } = await invited(owner, 'vista-676@pos.test', alpha.store.id);

      const res = await preview(id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id,
        email: 'vista-676@pos.test',
        organizationName: alpha.organization.name,
        storeName: alpha.store.name,
      });
    });

    it('revocada, vencida, ya usada o con un id que no existe, 404 con el mismo aviso', async () => {
      const revoked = await invited(owner, 'revocada-676@pos.test', alpha.store.id);
      await cancel(owner, revoked.id);
      const expired = await invited(owner, 'vencida-676@pos.test', alpha.store.id);
      await db.invitation.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const used = await invited(owner, 'usada-676@pos.test', alpha.store.id);
      await db.invitation.update({ where: { id: used.id }, data: { status: 'accepted' } });

      for (const id of [revoked.id, expired.id, used.id, '0b9a4c2e-6a7f-4d61-9a39-2f1f0c6f4d2a']) {
        const res = await preview(id);
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Esta invitación ya no es válida. Venció, fue revocada o ya se usó');
      }
      expect((await preview('no-es-uuid')).status).toBe(422);
    });

    it('si la tienda ya no está disponible, no la muestra', async () => {
      const store = await db.store.create({
        data: { organizationId: alpha.organization.id, name: 'Tienda cerrada 676', address: 'Calle 9' },
      });
      const { id } = await invited(owner, 'sin-tienda-676@pos.test', store.id);
      await db.store.update({ where: { id: store.id }, data: { isActive: false } });

      expect((await preview(id)).body.storeName).toBeNull();
    });
  });

  describe('aceptar', () => {
    it('quien fue dado de baja mientras aceptaba recibe 409 y no entra a la otra organización', async () => {
      const person = await fixtures.createUser('baja-y-acepta');
      await db.membership.create({ data: { userId: person.id, organizationId: alpha.organization.id, role: 'ADMIN' } });
      const { id } = await invited(betaOwner, person.email, beta.store.id);
      const cookie = await signIn(app, person.email);

      const pending = await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`LOCK TABLE invitations IN ACCESS EXCLUSIVE MODE`;
          const response = request(app)
            .post(ACCEPT)
            .set({ ...APP_HEADERS, cookie })
            .send({ invitationId: id })
            .then((res) => res);
          await vi.waitFor(
            async () => {
              const [row] = await db.$queryRaw<{ waiting: number }[]>`
                SELECT count(*)::int AS waiting FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'`;
              expect(row?.waiting).toBeGreaterThan(0);
            },
            { timeout: 20_000, interval: 50 },
          );
          const removed = await request(app).delete(`/api/v1/users/${person.id}`).set('cookie', owner);
          expect(removed.status).toBe(200);
          return { response };
        },
        { timeout: 30_000 },
      );
      const res = await pending.response;

      expect(res.status).toBe(409);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(res.body).toMatchObject({
        type: 'urn:pos-agil:problem:conflict',
        title: 'Conflicto',
        status: 409,
        detail: 'Esta cuenta está dada de baja. Pide al propietario que la restaure antes de aceptar la invitación',
      });
      expect(res.body.message).toBe(res.body.detail);
      await expect(
        db.membership.count({ where: { userId: person.id, organizationId: beta.organization.id } }),
      ).resolves.toBe(0);
      await expect(statusOf(id)).resolves.toBe('pending');
    });

    it('con dos invitaciones aceptadas a la vez entra a una organización y la otra se rechaza', async () => {
      const person = await fixtures.createUser('acepta-dos');
      const invitations = [
        await invited(owner, person.email, alpha.store.id),
        await invited(betaOwner, person.email, beta.store.id),
      ];
      const cookie = await signIn(app, person.email);

      const running: Promise<request.Response>[] = [];
      await db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${person.id}::uuid FOR UPDATE`;
          for (const { id } of invitations) {
            running.push(
              request(app)
                .post(ACCEPT)
                .set({ ...APP_HEADERS, cookie })
                .send({ invitationId: id })
                .then((res) => res),
            );
            await vi.waitFor(
              async () => {
                const [row] = await db.$queryRaw<{ waiting: number }[]>`
                  SELECT count(*)::int AS waiting FROM pg_stat_activity
                  WHERE datname = current_database() AND wait_event_type = 'Lock'`;
                expect(row?.waiting).toBeGreaterThanOrEqual(running.length);
              },
              { timeout: 20_000, interval: 50 },
            );
          }
        },
        { timeout: 45_000 },
      );
      const results = await Promise.all(running);

      expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
      const won = results.findIndex(({ status }) => status === 200);
      const lost = 1 - won;
      expect(results[lost]?.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(results[lost]?.body.detail).toBe(
        'Ya perteneces a una organización. Una cuenta solo puede estar en una organización',
      );
      const memberships = await db.membership.findMany({ where: { userId: person.id } });
      expect(memberships.map((row) => row.organizationId)).toEqual([[alpha, beta][won]?.organization.id]);
      await expect(statusOf(invitations[won]?.id as string)).resolves.toBe('accepted');
      await expect(statusOf(invitations[lost]?.id as string)).resolves.toBe('pending');
    }, 60_000);

    it.each([
      { gone: 'desactivada', data: { isActive: false } },
      { gone: 'borrada', data: { isDeleted: true, deletedAt: new Date() } },
    ])('con la tienda $gone después de invitar: 409, sin membresía y sigue pendiente', async ({ gone, data }) => {
      const person = await fixtures.createUser(`tienda-${gone}`);
      const store = await db.store.create({
        data: { organizationId: alpha.organization.id, name: `Tienda ${gone} 414`, address: 'Calle 4' },
      });
      const { id } = await invited(owner, person.email, store.id);
      await db.store.update({ where: { id: store.id }, data });

      const { res } = await accept(person, id);

      expect(res.status).toBe(409);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      const detail = 'La tienda de esta invitación ya no está disponible. Pide al propietario una invitación nueva';
      expect(res.body).toMatchObject({
        type: 'urn:pos-agil:problem:conflict',
        title: 'Conflicto',
        status: 409,
        detail,
        message: detail,
      });
      await expect(db.membership.count({ where: { userId: person.id } })).resolves.toBe(0);
      await expect(statusOf(id)).resolves.toBe('pending');
    });
  });

  it('los registros no guardan el id de las invitaciones, que es el secreto del enlace', async () => {
    let logged = '';
    const logging = createApp({ log: { level: 'info', stream: { write: (line: string) => void (logged += line) } } });
    const cookie = await signIn(logging, alpha.owner.email);
    const created = await request(logging)
      .post(INVITATIONS)
      .set('cookie', cookie)
      .send({ email: 'secreta-356@pos.test', storeId: alpha.store.id });
    const { id } = created.body as { id: string };

    await request(logging).get(INVITATIONS).set('cookie', cookie);
    await request(logging).delete(`/API/v1/Invitations/${id}/?x=1`).set('cookie', cookie);

    await expect(statusOf(id)).resolves.toBe('canceled');
    expect(logged).toContain('/Invitations/[oculto]');
    expect(logged).not.toContain(id);
  });

  it('invitar, cancelar y aceptar quedan en la auditoría', async () => {
    const person = await fixtures.createUser('auditado');
    const cancelled = await invited(owner, person.email, alpha.store.id);
    await cancel(owner, cancelled.id);
    const kept = await invited(owner, person.email, alpha.store.id);
    await accept(person, kept.id);

    const rows = await db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetType: 'invitation', targetId: { in: [cancelled.id, kept.id] } },
      orderBy: { createdAt: 'asc' },
      select: { metadata: true, targetId: true, actorUserId: true },
    });

    const events = rows.map(({ metadata, targetId, actorUserId }) => ({
      event: (metadata as { event: string }).event,
      targetId,
      actorUserId,
    }));
    expect(events).toEqual([
      { event: 'invitation.created', targetId: cancelled.id, actorUserId: alpha.owner.id },
      { event: 'invitation.cancelled', targetId: cancelled.id, actorUserId: alpha.owner.id },
      { event: 'invitation.created', targetId: kept.id, actorUserId: alpha.owner.id },
      { event: 'invitation.accepted', targetId: kept.id, actorUserId: person.id },
    ]);
  });
});
