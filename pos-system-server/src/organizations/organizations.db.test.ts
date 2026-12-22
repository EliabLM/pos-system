import { randomUUID } from 'node:crypto';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import type { ActorResolver } from '@pos/core/actor';
import { BUSINESS_TYPES, type BusinessType } from '@pos/core/business-config';
import { systemDb } from '@pos/core/db';
import { createApp } from '../app.js';
import { connectAssistant, fakeMetadataTransport, listenFirst } from '../test/assistant.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { createContractRouter } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { errorHandler } from '../shared/infra/http/errorHandler.js';
import { APP_HEADERS, PASSWORD, cookieOf, createTenantFixtures, nextIp, signIn, type Member } from '../test/fixtures.js';
import { createOrganizationRoute } from './organizations.route.js';

const ORGANIZATIONS = '/api/v1/organizations';
const BUSY = 'Estamos atendiendo otros registros. Intenta de nuevo en unos segundos';

describe('crear la organización por HTTP', () => {
  let server: Awaited<ReturnType<typeof listenFirst>>;
  const app = express();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  const run = randomUUID().slice(0, 8);
  let contract: OpenApiDocument;
  let people = 0;

  async function newcomer(): Promise<Member & { cookie: string }> {
    const member = await fixtures.createUser(`nueva-${++people}`);
    return { ...member, cookie: await signIn(app, member.email) };
  }

  let nits = 0;
  const nextNit = () => `${Number.parseInt(run, 16)}${++nits}-1`;
  const input = (extra: object = {}) => ({
    name: `Negocio ${run} ${++nits}`,
    nit: nextNit(),
    businessType: 'shoe_store',
    ...extra,
  });

  async function create(cookie: string, body: object, forwarded: Record<string, string> = { 'x-forwarded-for': nextIp() }) {
    const res = await request(app).post(ORGANIZATIONS).set({ cookie, ...forwarded }).send(body);
    assertMatchesContract(contract, res, 'post', ORGANIZATIONS);
    return res;
  }

  const read = async (cookie: string, path: string) => (await request(app).get(path).set('cookie', cookie)).body;

  beforeAll(async () => {
    server = await listenFirst();
    app.use(createApp({ apiUrl: server.url, fetchClientMetadata: fakeMetadataTransport().fetchClientMetadata }));
    server.serve(app);
    contract = await readContract(app);
  });
  afterAll(async () => {
    const created = await db.organization.findMany({
      where: { name: { contains: run }, slug: { not: { startsWith: 'api-242-' } } },
      select: { id: true },
    });
    const where = { organizationId: { in: created.map(({ id }) => id) } };
    await db.auditLog.deleteMany({ where });
    await db.systemConfig.deleteMany({ where });
    await db.category.deleteMany({ where });
    await db.expenseCategory.deleteMany({ where });
    await db.brand.deleteMany({ where });
    await db.paymentMethod.deleteMany({ where });
    await db.unitMeasure.deleteMany({ where });
    await db.seller.deleteMany({ where });
    await db.membership.deleteMany({ where });
    await db.organization.deleteMany({ where: { id: { in: created.map(({ id }) => id) } } });
    await fixtures.cleanUp();
    await server.close();
  });

  it('quien se registra crea su negocio y queda como propietario, con su vendedor y su giro', async () => {
    const person = await newcomer();
    const name = `Zapatería ${run}`;

    const res = await create(person.cookie, { name, nit: '900.357.001-7', businessType: 'shoe_store', phone: '300 123 4567' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name,
      nit: '900357001-7',
      businessType: 'shoe_store',
      email: person.email,
      phone: '300 123 4567',
      address: null,
    });
    expect(await read(person.cookie, '/api/v1/me')).toMatchObject({
      organization: { id: res.body.id, name },
      role: 'OWNER',
    });
    expect((await read(person.cookie, '/api/v1/sellers')).data).toMatchObject([{ name: person.name }]);
    expect((await read(person.cookie, '/api/v1/business-config')).businessType).toBe('shoe_store');
  });

  describe('siembra de catálogos según el giro', () => {
    const PAYMENT_METHODS = ['Cheque', 'Efectivo', 'Otro', 'Tarjeta', 'Transferencia'];
    const GIROS = {
      shoe_store: {
        categories: [
          'Calzado Hombre', 'Calzado Mujer', 'Calzado Niños', 'Sandalias Deportivas', 'Zapatillas Basketball',
          'Zapatillas Casual', 'Zapatillas Fútbol', 'Zapatillas Running', 'Zapatillas Skateboarding',
          'Zapatillas Training',
        ],
        brands: [
          'Adidas', 'Asics', 'Brooks', 'Converse', 'Crocs', 'Fila', 'Hoka One One', 'Jordan', 'Mizuno', 'New Balance',
          'Nike', 'On Running', 'Puma', 'Reebok', 'Salomon', 'Saucony', 'Skechers', 'Timberland', 'Under Armour', 'Vans',
        ],
        unitMeasures: ['Caja (cj)', 'Par (par)', 'Unidad (un)'],
      },
      liquor_store: {
        categories: [
          'Aguardiente', 'Aperitivos', 'Brandy/Cognac', 'Cerveza Importada', 'Cerveza Nacional', 'Champagne/Espumosos',
          'Ginebra', 'Licores', 'Ron', 'Tequila', 'Vino Blanco', 'Vino Rosado', 'Vino Tinto', 'Vodka', 'Whisky',
        ],
        brands: [
          'Absolut', 'Aguardiente Antioqueño', 'Aguila', 'Bacardi', 'Budweiser', 'Club Colombia', 'Corona', 'Heineken',
          'Jack Daniels', 'Johnnie Walker', 'Jose Cuervo', 'Pilsen', 'Poker', 'Ron Viejo de Caldas', 'Smirnoff',
          'Stella Artois', 'Tres Cordilleras',
        ],
        unitMeasures: [
          'Barril (barril)', 'Botella (bot)', 'Caja (cj)', 'Docena (doc)', 'Lata (lata)', 'Litro (L)',
          'Mililitro (ml)', 'Six-pack (6pk)', 'Twelve-pack (12pk)',
        ],
      },
    } satisfies Record<BusinessType, object>;

    it.each(BUSINESS_TYPES)('%s arranca con sus categorías, marcas, unidades y medios de pago', async (businessType) => {
      const person = await newcomer();

      const res = await create(person.cookie, input({ businessType }));

      expect(res.status).toBe(201);
      const list = async (path: string) =>
        (await read(person.cookie, `/api/v1/${path}?limit=100`)).data as { name: string; abbreviation?: string }[];
      const names = async (path: string) => (await list(path)).map(({ name }) => name).sort();
      const expected = GIROS[businessType];
      expect(await names('categories')).toEqual([...expected.categories].sort());
      expect(await names('brands')).toEqual([...expected.brands].sort());
      expect((await list('unit-measures')).map((unit) => `${unit.name} (${unit.abbreviation})`).sort()).toEqual(
        [...expected.unitMeasures].sort(),
      );
      expect(await names('payment-methods')).toEqual([...PAYMENT_METHODS].sort());
      expect((await read(person.cookie, '/api/v1/business-config')).businessType).toBe(businessType);
    });

    it('arranca con la lista inicial de categorías de gasto, todas activas', async () => {
      const person = await newcomer();

      await create(person.cookie, input());

      const categories = (await read(person.cookie, '/api/v1/expense-categories?limit=100')).data as {
        name: string;
        isActive: boolean;
      }[];
      expect(categories.map(({ name }) => name).sort()).toEqual(
        ['Arriendo', 'Servicios públicos', 'Nómina', 'Transporte', 'Publicidad', 'Mantenimiento', 'Otros'].sort(),
      );
      expect(categories.every(({ isActive }) => isActive)).toBe(true);
    });

    it('no siembra el medio de pago Crédito', async () => {
      const person = await newcomer();

      await create(person.cookie, input());

      const methods = (await read(person.cookie, '/api/v1/payment-methods?limit=100')).data as { type: string }[];
      expect(methods.map(({ type }) => type)).not.toContain('CREDIT');
    });
  });

  async function waitForLock(query: string, expected = 1) {
    await expect
      .poll(
        async () => {
          const [row] = await db.$queryRaw<{ waiting: number }[]>`
            SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE ${query}`;
          return row?.waiting;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThanOrEqual(expected);
  }

  const leftovers = async (person: Member, name: string) => ({
    organizations: await db.organization.count({ where: { name } }),
    memberships: await db.membership.count({ where: { userId: person.id } }),
    sellers: await db.seller.count({ where: { userId: person.id } }),
  });
  const NOTHING = { organizations: 0, memberships: 0, sellers: 0 };
  const NIT_TAKEN = 'Ya existe un negocio registrado con ese NIT';

  describe('NIT repetido', () => {
    it('responde 409 aunque venga con otro formato, y no deja nada', async () => {
      const [first, second] = [await newcomer(), await newcomer()];
      const nit = `${Number.parseInt(run, 16)}.555-3`;
      await create(first.cookie, input({ nit }));
      const body = input({ nit: nit.replaceAll('.', ' ') });

      const res = await create(second.cookie, body);

      expect(res.status).toBe(409);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:conflict', detail: NIT_TAKEN });
      expect(await leftovers(second, body.name)).toEqual(NOTHING);
    });

    it.each(['con nombres distintos', 'con el mismo nombre'])(
      'dos altas a la vez %s: una se crea y la otra recibe 409',
      async (variant) => {
        const [first, second] = [await newcomer(), await newcomer()];
        const base = input();
        const other = variant === 'con el mismo nombre' ? base : { ...base, name: `${base.name} bis` };

        const results = await Promise.all([create(first.cookie, base), create(second.cookie, other)]);

        expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
        expect(results.find(({ status }) => status === 409)?.body.detail).toBe(NIT_TAKEN);
        expect(await db.organization.count({ where: { nit: base.nit } })).toBe(1);
        expect(await db.membership.count({ where: { userId: { in: [first.id, second.id] } } })).toBe(1);
      },
    );

    it('si otra ruta toma el NIT mientras se crea, responde 409 y no deja nada', async () => {
      const person = await newcomer();
      const other = await fixtures.createTenant('toma-nit');
      const body = input();
      let creation: ReturnType<typeof create> | undefined;

      await db.$transaction(
        async (tx) => {
          await tx.organization.update({ where: { id: other.organization.id }, data: { nit: body.nit } });
          creation = create(person.cookie, body);
          await waitForLock('%INSERT INTO%organizations%');
        },
        { timeout: 30_000 },
      );
      const res = await creation!;

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:conflict', detail: NIT_TAKEN });
      expect(await leftovers(person, body.name)).toEqual(NOTHING);
    });

    it('dos negocios con el mismo nombre y NIT distintos, a la vez, se crean los dos', async () => {
      const [first, second] = [await newcomer(), await newcomer()];
      const { name } = input();

      const results = await Promise.all([
        create(first.cookie, input({ name })),
        create(second.cookie, input({ name })),
      ]);

      expect(results.map(({ status }) => status)).toEqual([201, 201]);
    });
  });

  it('si falla la siembra no queda nada, y se puede reintentar', async () => {
    const person = await newcomer();
    const body = input({ name: `Negocio que falla ${run}`, businessType: 'liquor_store' });
    await db.$executeRawUnsafe(`
      CREATE FUNCTION fail_seed_${run}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.name = 'Barril' AND EXISTS (
          SELECT 1 FROM organizations WHERE id = NEW.organization_id AND name = '${body.name}'
        ) THEN RAISE EXCEPTION 'falla de prueba'; END IF;
        RETURN NEW;
      END $$`);
    await db.$executeRawUnsafe(
      `CREATE TRIGGER fail_seed_${run} BEFORE INSERT ON unit_measures FOR EACH ROW EXECUTE FUNCTION fail_seed_${run}()`,
    );
    try {
      const res = await create(person.cookie, body);

      expect(res.status).toBe(500);
      expect(await leftovers(person, body.name)).toEqual(NOTHING);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER fail_seed_${run} ON unit_measures`);
      await db.$executeRawUnsafe(`DROP FUNCTION fail_seed_${run}()`);
    }
    expect((await create(person.cookie, body)).status).toBe(201);
  });

  it('quien fue dado de baja mientras creaba su negocio recibe 403 y no queda nada', async () => {
    const person = await newcomer();
    const body = input();

    const pending = await db.$transaction(
      async (tx) => {
        await tx.user.update({
          where: { id: person.id },
          data: { isDeleted: true, deletedAt: new Date(), isActive: false },
        });
        const response = create(person.cookie, body).then((res) => res);
        await waitForLock('%FROM users%FOR UPDATE%');
        return { response };
      },
      { timeout: 30_000 },
    );
    const res = await pending.response;

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      type: 'urn:pos-agil:problem:forbidden',
      status: 403,
      detail: 'Esta cuenta está dada de baja y no puede crear un negocio',
    });
    expect(await leftovers(person, body.name)).toEqual(NOTHING);
  }, 60_000);

  it.each([{ first: 'crear' }, { first: 'aceptar' }])(
    'crear un negocio y aceptar una invitación a la vez: gana $first y la otra se rechaza',
    async ({ first }) => {
      const tenant = await fixtures.createTenant(`invita-${first}`);
      const person = await newcomer();
      const body = input();
      const invitation = await db.invitation.create({
        data: {
          organizationId: tenant.organization.id,
          inviterId: tenant.owner.id,
          email: person.email,
          role: 'ADMIN',
          storeId: tenant.store.id,
          status: 'pending',
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      const operations: Record<string, () => Promise<request.Response>> = {
        crear: () => create(person.cookie, body),
        aceptar: async () =>
          request(app)
            .post('/api/auth/organization/accept-invitation')
            .set({ ...APP_HEADERS, cookie: person.cookie })
            .send({ invitationId: invitation.id }),
      };
      const order = first === 'crear' ? ['crear', 'aceptar'] : ['aceptar', 'crear'];

      const running: Promise<request.Response>[] = [];
      await db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${person.id}::uuid FOR UPDATE`;
          for (const name of order) {
            running.push((operations[name] as () => Promise<request.Response>)());
            await waitForLock('%FROM users%FOR UPDATE%', running.length);
          }
        },
        { timeout: 40_000 },
      );
      const [winner, loser] = await Promise.all(running);

      expect(winner?.status).toBe(first === 'crear' ? 201 : 200);
      expect(loser?.status).toBe(409);
      expect(loser?.body.detail).toBe(
        first === 'crear'
          ? 'Ya perteneces a una organización. Una cuenta solo puede estar en una organización'
          : 'El usuario ya pertenece a una organización',
      );
      expect(await db.membership.count({ where: { userId: person.id } })).toBe(1);
      expect(await db.organization.count({ where: { name: body.name } })).toBe(first === 'crear' ? 1 : 0);
    },
    60_000,
  );

  it('si el alta de otra persona no suelta el turno, responde 503 pronto y se puede reintentar', async () => {
    const person = await newcomer();
    const body = input();

    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('organizations:create'))`;

        const res = await create(person.cookie, body);

        expect(res.status).toBe(503);
        expect(res.headers['content-type']).toContain('application/problem+json');
        expect(res.body).toMatchObject({
          type: 'urn:pos-agil:problem:unavailable',
          detail: BUSY,
        });
      },
      { timeout: 60_000 },
    );

    expect(await leftovers(person, body.name)).toEqual(NOTHING);
    expect((await create(person.cookie, body)).status).toBe(201);
  }, 20_000);

  it('quien se registra desde la web crea la organización y la Bitácora la registra como Web', async () => {
    const webUrl = 'https://pos.alta.test';
    const web = createApp({ webUrl });
    const person = await fixtures.createUser(`web-${++people}`);
    const signed = await request(web)
      .post('/api/auth/sign-in/email')
      .set({ origin: webUrl, 'x-forwarded-for': nextIp() })
      .send({ email: person.email, password: PASSWORD });
    const body = input();

    const res = await request(web)
      .post(ORGANIZATIONS)
      .set({ cookie: cookieOf(signed), 'x-forwarded-for': nextIp() })
      .send(body);

    expect(res.status).toBe(201);
    const event = await db.auditLog.findFirstOrThrow({
      where: { organizationId: res.body.id, metadata: { path: ['event'], equals: 'organization.created' } },
      select: { metadata: true },
    });
    expect(event.metadata).toMatchObject({ channel: 'WEB' });
  });

  it('con todas las conexiones del pool ocupadas, responde 503 y no 500', async () => {
    const person = await newcomer();
    const body = input();
    const actors = { requireOnboardingUser: async () => ({ userId: person.id, channel: 'APP' as const }) } as unknown as ActorResolver;
    const route = express().use(express.json(), createContractRouter([createOrganizationRoute(actors)]), errorHandler);
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let held = 0;
    const holders = Array.from({ length: 10 }, () =>
      systemDb.$transaction(
        async () => {
          held++;
          await released;
        },
        { maxWait: 30_000, timeout: 30_000 },
      ),
    );
    try {
      await expect.poll(() => held, { timeout: 10_000 }).toBe(10);

      const res = await request(route).post('/organizations').send(body);

      assertMatchesContract(contract, res, 'post', ORGANIZATIONS);
      expect(res.status).toBe(503);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:unavailable', detail: BUSY });
    } finally {
      release();
      await Promise.all(holders);
    }
    expect(await leftovers(person, body.name)).toEqual(NOTHING);
  }, 30_000);

  it('se crea con @pos/api-client', async () => {
    const person = await newcomer();
    const api = createApiClient({ baseUrl: server.url, getCookie: () => person.cookie });
    const body = { name: `Licorera cliente ${run}`, nit: nextNit(), businessType: 'liquor_store' as const };

    const created = await unwrap(api.POST('/api/v1/organizations', { body }));

    expect(created).toMatchObject({ name: body.name, businessType: 'liquor_store' });
  });

  describe('quién puede crearla', () => {
    it('sin sesión responde 401', async () => {
      const res = await create('', input());

      expect(res.status).toBe(401);
    });

    it.each(['owner', 'admin'] as const)('quien ya pertenece a una organización (%s) recibe 403', async (role) => {
      const tenant = await fixtures.createTenant(`miembro-${role}`);
      const cookie = await signIn(app, tenant[role].email);
      const body = input();

      const res = await create(cookie, body);

      expect(res.status).toBe(403);
      expect(await db.organization.count({ where: { name: body.name } })).toBe(0);
      expect(await db.membership.count({ where: { userId: tenant[role].id } })).toBe(1);
    });

    it.each([
      ['suspendida', { status: 'REVOKED' as const }, {}],
      ['en una organización desactivada', {}, { isActive: false }],
    ])('con una membresía %s tampoco crea otra (403)', async (label, membership, organization) => {
      const tenant = await fixtures.createTenant(`bloqueada-${label.slice(0, 2)}`);
      const cookie = await signIn(app, tenant.admin.email);
      await db.membership.updateMany({ where: { userId: tenant.admin.id }, data: membership });
      await db.organization.update({ where: { id: tenant.organization.id }, data: organization });

      const res = await create(cookie, input());

      expect(res.status).toBe(403);
    });

    it('el token de un asistente conectado no sirve: 401', async () => {
      const tenant = await fixtures.createTenant('con-asistente');
      const { provider } = await connectAssistant(server.url, { email: tenant.owner.email, connect: false });
      await db.membership.updateMany({ where: { userId: tenant.owner.id }, data: { deletedAt: new Date() } });
      const body = input();

      const res = await request(app)
        .post(ORGANIZATIONS)
        .set('authorization', `Bearer ${provider.tokens()?.access_token}`)
        .send(body);

      expect(res.status).toBe(401);
      expect(await db.organization.count({ where: { name: body.name } })).toBe(0);
    });

    it('la misma persona enviando dos veces a la vez crea una sola organización', async () => {
      const person = await newcomer();

      const results = await Promise.all([create(person.cookie, input()), create(person.cookie, input())]);

      const statuses = results.map(({ status }) => status).sort();
      expect(statuses[0]).toBe(201);
      expect([403, 409]).toContain(statuses[1]);
      expect(await db.membership.count({ where: { userId: person.id } })).toBe(1);
    });

    it('después de crearla, repetir la petición responde 403', async () => {
      const person = await newcomer();
      const body = input();
      await create(person.cookie, body);

      expect((await create(person.cookie, body)).status).toBe(403);
    });
  });

  it('el propietario nuevo no ve nada de otras organizaciones, ni ellas de la suya', async () => {
    const other = await fixtures.createTenant('vecina');
    const otherCookie = await signIn(app, other.owner.email);
    await db.category.create({ data: { organizationId: other.organization.id, name: `Secreta ${run}` } });
    const person = await newcomer();

    await create(person.cookie, input({ businessType: 'shoe_store' }));

    expect((await read(person.cookie, '/api/v1/stores')).data).toEqual([]);
    const mine = (await read(person.cookie, '/api/v1/categories?limit=100')).data as { name: string }[];
    expect(mine).toHaveLength(10);
    const theirs = (await read(otherCookie, '/api/v1/categories?limit=100')).data as { name: string }[];
    expect(theirs.map(({ name }) => name)).toEqual([`Secreta ${run}`]);
  });

  describe('límite de altas: 10 por hora', () => {
    async function takenNit() {
      const nit = nextNit();
      await create((await newcomer()).cookie, input({ nit }));
      return nit;
    }

    it('por persona, aunque cambie de IP: la undécima responde 429 y las demás personas siguen', async () => {
      const nit = await takenNit();
      const person = await newcomer();
      for (let attempt = 1; attempt <= 10; attempt++) {
        expect((await create(person.cookie, input({ nit }))).status).toBe(409);
      }

      const res = await create(person.cookie, input());

      expect(res.status).toBe(429);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body).toMatchObject({
        type: 'urn:pos-agil:problem:rate-limited',
        detail: 'Hiciste demasiados intentos de registrar un negocio. Intenta de nuevo más tarde',
      });
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(await db.membership.count({ where: { userId: person.id } })).toBe(0);
      expect((await create((await newcomer()).cookie, input())).status).toBe(201);
    });

    it('por IP, aunque cambien la cuenta y las cabeceras que envía el cliente; otra IP sigue', async () => {
      const nit = await takenNit();
      const people = [await newcomer(), await newcomer(), await newcomer()] as const;
      const ip = nextIp();
      const spoofing = () => ({ 'x-forwarded-for': `${nextIp()}, ${ip}`, 'x-real-ip': nextIp() });
      for (let attempt = 0; attempt < 10; attempt++) {
        expect((await create(people[attempt % 2]!.cookie, input({ nit }), spoofing())).status).toBe(409);
      }

      expect((await create(people[2].cookie, input(), spoofing())).status).toBe(429);
      expect((await create(people[2].cookie, input())).status).toBe(201);
    });
  });

  describe('datos inválidos', () => {
    it.each([
      ['sin nombre', { name: ' ' }, 'name'],
      ['sin NIT', { nit: undefined }, 'nit'],
      ['con un NIT en blanco', { nit: ' . . ' }, 'nit'],
      ['sin giro', { businessType: undefined }, 'businessType'],
      ['con un giro que no existe', { businessType: 'pharmacy' }, 'businessType'],
      ['con un correo inválido', { email: 'no-es-correo' }, 'email'],
    ])('%s responde 422 y no crea nada', async (_label, change, field) => {
      const person = await newcomer();

      const res = await create(person.cookie, input(change));

      expect(res.status).toBe(422);
      expect(res.body.errors.map((error: { field: string }) => error.field)).toEqual([field]);
      expect(await db.membership.count({ where: { userId: person.id } })).toBe(0);
    });

    it.each(['userId', 'organizationId', 'role', 'isActive', 'slug'])(
      'un campo que no existe (%s) responde 422 y no crea nada',
      async (field) => {
        const person = await newcomer();

        const res = await create(person.cookie, input({ [field]: 'x' }));

        expect(res.status).toBe(422);
        expect(await db.membership.count({ where: { userId: person.id } })).toBe(0);
      },
    );
  });
});
