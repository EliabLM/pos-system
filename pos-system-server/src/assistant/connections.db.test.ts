import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import { revokeAssistantConnections } from '@pos/core/assistant-connections';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';
import {
  ASSISTANT_CLIENT_ID,
  ASSISTANT_NAME,
  connectAssistant,
  fakeMetadataTransport,
  listenFirst,
  type TestAssistantProvider,
} from '../test/assistant.js';

const LIST = '/api/v1/assistant-connections';
const ONE = '/api/v1/assistant-connections/{id}';

interface Connection {
  id: string;
  assistant: { name: string; domain: string };
  organization: { id: string; name: string };
  access: 'READ' | 'OPERATE';
  connectedAt: string;
  lastUsedAt: string | null;
}

describe('asistentes conectados (#336)', () => {
  const metadata = fakeMetadataTransport();
  let api: Awaited<ReturnType<typeof listenFirst>>;
  let app: ReturnType<typeof createApp>;
  let fixtures: ReturnType<typeof createTenantFixtures>;
  let contract: OpenApiDocument;
  let alpha: Tenant;
  let beta: Tenant;

  beforeAll(async () => {
    api = await listenFirst();
    app = createApp({ apiUrl: api.url, fetchClientMetadata: metadata.fetchClientMetadata });
    api.serve(app);
    fixtures = createTenantFixtures(app);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('conexiones-alfa');
    beta = await fixtures.createTenant('conexiones-beta');
  });

  afterAll(async () => {
    await fixtures.cleanUp();
    await api.close();
  });

  const connect = async (member: Member, choices: { operate?: boolean; organizationId?: string } = {}) => {
    const { provider } = await connectAssistant(api.url, { email: member.email, connect: false, ...choices });
    return provider;
  };

  const mcpStatus = async (provider: TestAssistantProvider, url = api.url) => {
    const res = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${(await provider.tokens())?.access_token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'prueba', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    });
    return res.status;
  };

  const refresh = async (provider: TestAssistantProvider) =>
    fetch(`${api.url}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '10.99.0.1' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: (await provider.tokens())?.refresh_token ?? '',
        client_id: ASSISTANT_CLIENT_ID,
        resource: `${api.url}/mcp`,
      }),
    });

  const list = async (cookie: string) => {
    const res = await request(app).get(LIST).set('cookie', cookie);
    expect(res.status).toBe(200);
    assertMatchesContract(contract, res, 'get', LIST);
    return (res.body as { data: Connection[] }).data;
  };

  const disconnect = (cookie: string, id: string, key: string = randomUUID()) =>
    request(app).delete(`${LIST}/${id}`).set({ cookie, 'idempotency-key': key });

  it('cada persona ve solo sus asistentes: nombre, dominio, organización, alcance y fecha', async () => {
    const before = Date.now();
    await connect(alpha.owner);
    await connect(alpha.admin, { operate: false });
    await connect(beta.owner);

    const owner = await list(await signIn(app, alpha.owner.email));
    const admin = await list(await signIn(app, alpha.admin.email));

    expect(owner).toEqual([
      {
        id: expect.any(String),
        assistant: { name: ASSISTANT_NAME, domain: 'assistant.example.com' },
        organization: alpha.organization,
        access: 'OPERATE',
        connectedAt: expect.any(String),
        lastUsedAt: null,
      },
    ]);
    expect(Date.parse(owner[0]!.connectedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(admin).toMatchObject([{ organization: alpha.organization, access: 'READ' }]);
    expect(admin[0]!.id).not.toBe(owner[0]!.id);
    expect(await list(await signIn(app, beta.admin.email))).toEqual([]);
  });

  it('el último uso es la última petición del asistente', async () => {
    const provider = await connect(beta.admin);
    const cookie = await signIn(app, beta.admin.email);
    const before = Date.now();

    expect(await mcpStatus(provider)).toBe(200);

    const [connection] = await list(cookie);
    expect(Date.parse(connection!.lastUsedAt!)).toBeGreaterThanOrEqual(before - 1000);
  });

  const withOwnApi = async (
    options: Partial<Parameters<typeof createApp>[0]>,
    work: (url: string, app: ReturnType<typeof createApp>) => Promise<void>,
  ) => {
    const other = await listenFirst();
    const otherApp = createApp({ apiUrl: other.url, fetchClientMetadata: metadata.fetchClientMetadata, ...options });
    other.serve(otherApp);
    try {
      await work(other.url, otherApp);
    } finally {
      await other.close();
    }
  };

  it('si no se puede guardar el último uso, la petición se atiende y el error queda en el log', async () => {
    const tenant = await fixtures.createTenant('conexiones-sin-ultimo-uso');
    const lines: string[] = [];
    await withOwnApi({ log: { level: 'error', stream: { write: (line) => void lines.push(line) } } }, async (url) => {
      const { provider } = await connectAssistant(url, { email: tenant.owner.email, connect: false });
      await fixtures.db.$executeRawUnsafe(`
        CREATE FUNCTION test_refuse_last_use() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'sin último uso'; END $$`);
      await fixtures.db.$executeRawUnsafe(`
        CREATE TRIGGER test_refuse_last_use BEFORE UPDATE OF last_used_at ON oauth_consents
        FOR EACH ROW WHEN (OLD.user_id = '${tenant.owner.id}') EXECUTE FUNCTION test_refuse_last_use()`);
      try {
        expect(await mcpStatus(provider, url)).toBe(200);
      } finally {
        await fixtures.db.$executeRawUnsafe('DROP TRIGGER test_refuse_last_use ON oauth_consents');
        await fixtures.db.$executeRawUnsafe('DROP FUNCTION test_refuse_last_use()');
      }
    });
    expect(lines.join('')).toContain('sin último uso');
  });

  it('una petición rechazada por el límite de la organización no cuenta como uso', async () => {
    const tenant = await fixtures.createTenant('conexiones-limite');
    const assistantLimits = { perIp: 300, perConnection: 300, perOrganization: 1, windowMs: 60 * 1000 };
    await withOwnApi({ assistantLimits }, async (url, otherApp) => {
      const owner = await connectAssistant(url, { email: tenant.owner.email, connect: false });
      const admin = await connectAssistant(url, { email: tenant.admin.email, connect: false });

      expect(await mcpStatus(owner.provider, url)).toBe(200);
      expect(await mcpStatus(admin.provider, url)).toBe(429);

      const res = await request(otherApp).get(LIST).set('cookie', await signIn(otherApp, tenant.admin.email));
      expect((res.body as { data: Connection[] }).data).toMatchObject([{ lastUsedAt: null }]);
    });
  });

  it('al desconectar, la siguiente petición del asistente es 401 y no puede renovar el token', async () => {
    const tenant = await fixtures.createTenant('conexiones-desconectar');
    const provider = await connect(tenant.owner);
    const cookie = await signIn(app, tenant.owner.email);
    const [connection] = await list(cookie);
    expect(await mcpStatus(provider)).toBe(200);

    const res = await disconnect(cookie, connection!.id);

    expect(res.status).toBe(200);
    assertMatchesContract(contract, res, 'delete', ONE);
    expect(res.body).toEqual({ id: connection!.id });
    expect(await mcpStatus(provider)).toBe(401);
    expect((await refresh(provider)).ok).toBe(false);
    expect(await list(cookie)).toEqual([]);
    const rows = await fixtures.db.auditLog.findMany({
      where: { targetId: connection!.id, metadata: { path: ['event'], equals: 'assistant_connection.deleted' } },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorUserId: tenant.owner.id,
      organizationId: tenant.organization.id,
      theme: 'USERS',
      targetType: 'assistant_connection',
      oldValues: { clientId: expect.any(String), access: 'OPERATE', connectedAt: expect.any(String) },
      newValues: null,
      metadata: { event: 'assistant_connection.deleted', channel: 'APP' },
    });

    const again = await connect(tenant.owner);
    expect(await mcpStatus(again)).toBe(200);
    expect((await refresh(provider)).ok).toBe(false);
  });

  it('cambiar la contraseña de un administrador desconecta sus asistentes', async () => {
    const tenant = await fixtures.createTenant('conexiones-clave');
    const provider = await connect(tenant.admin);
    const ownerProvider = await connect(tenant.owner);
    expect(await mcpStatus(provider)).toBe(200);

    const res = await request(app)
      .post(`/api/v1/users/${tenant.admin.id}/password`)
      .set('cookie', await signIn(app, tenant.owner.email))
      .send({ password: 'Otra#Clave2026' });

    expect(res.status).toBe(204);
    expect(await mcpStatus(provider)).toBe(401);
    expect((await refresh(provider)).ok).toBe(false);
    expect(await mcpStatus(ownerProvider)).toBe(200);
  });

  it('reintentar con la misma Idempotency-Key responde lo mismo', async () => {
    const tenant = await fixtures.createTenant('conexiones-reintento');
    await connect(tenant.owner);
    const cookie = await signIn(app, tenant.owner.email);
    const [connection] = await list(cookie);
    const key = randomUUID();

    const first = await disconnect(cookie, connection!.id, key);
    const retry = await disconnect(cookie, connection!.id, key);

    expect([first.status, retry.status]).toEqual([200, 200]);
    expect(retry.body).toEqual(first.body);
    expect(
      await fixtures.db.auditLog.count({
        where: { targetId: connection!.id, metadata: { path: ['event'], equals: 'assistant_connection.deleted' } },
      }),
    ).toBe(1);
  });

  it('nadie desconecta la conexión de otra persona: 404 en formato RFC 9457', async () => {
    const tenant = await fixtures.createTenant('conexiones-ajena');
    const provider = await connect(tenant.admin);
    const [connection] = await list(await signIn(app, tenant.admin.email));

    for (const email of [tenant.owner.email, beta.owner.email]) {
      const res = await disconnect(await signIn(app, email), connection!.id);

      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      assertMatchesContract(contract, res, 'delete', ONE);
      expect(res.body).toMatchObject({ detail: 'No encontramos esa conexión' });
    }
    expect(await mcpStatus(provider)).toBe(200);
  });

  it('sin sesión es 401 y una petición mal formada es 422', async () => {
    const cookie = await signIn(app, alpha.owner.email);
    const anonymousList = await request(app).get(LIST);
    const anonymousDelete = await request(app).delete(`${LIST}/${randomUUID()}`).set('idempotency-key', randomUUID());
    const badId = await disconnect(cookie, 'no-es-un-id');
    const withoutKey = await request(app).delete(`${LIST}/${randomUUID()}`).set('cookie', cookie);

    expect([anonymousList.status, anonymousDelete.status, badId.status, withoutKey.status]).toEqual([401, 401, 422, 422]);
    assertMatchesContract(contract, anonymousList, 'get', LIST);
    assertMatchesContract(contract, badId, 'delete', ONE);
  });

  it('con dos organizaciones ve sus dos conexiones y desconecta cualquiera sin cambiar de organización', async () => {
    const person = await fixtures.createUser('conexiones-dos-organizaciones');
    await fixtures.db.membership.createMany({
      data: [
        { userId: person.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
        { userId: person.id, organizationId: beta.organization.id, role: 'ADMIN', defaultStoreId: beta.store.id },
      ],
    });
    const inAlpha = await connect(person, { organizationId: alpha.organization.id });
    const inBeta = await connect(person, { organizationId: beta.organization.id });
    const cookie = await signIn(app, person.email);

    const connections = await list(cookie);
    expect(connections.map((connection) => connection.organization.name).sort()).toEqual(
      [alpha.organization.name, beta.organization.name].sort(),
    );
    const ofBeta = connections.find((connection) => connection.organization.id === beta.organization.id)!;

    expect((await disconnect(cookie, ofBeta.id)).status).toBe(200);

    expect(await mcpStatus(inBeta)).toBe(401);
    expect(await mcpStatus(inAlpha)).toBe(200);
    expect((await refresh(inAlpha)).ok).toBe(true);
  });

  it('dar de baja la membresía revoca sus conexiones de esa organización, y restaurarla no las revive', async () => {
    const tenant = await fixtures.createTenant('conexiones-baja');
    await fixtures.db.membership.create({
      data: { userId: tenant.admin.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    const removed = await connect(tenant.admin, { organizationId: tenant.organization.id });
    const kept = await connect(tenant.admin, { organizationId: alpha.organization.id });
    const owner = await connect(tenant.owner);

    await fixtures.db.$transaction((tx) =>
      revokeAssistantConnections(tx, { userId: tenant.admin.id, organizationId: tenant.organization.id }),
    );

    expect(await mcpStatus(removed)).toBe(401);
    expect((await refresh(removed)).ok).toBe(false);
    expect(await mcpStatus(kept)).toBe(200);
    expect(await mcpStatus(owner)).toBe(200);
    const left = await list(await signIn(app, tenant.admin.email));
    expect(left.map((connection) => connection.organization.id)).toEqual([alpha.organization.id]);
  });

  it('@pos/api-client lista y desconecta', async () => {
    const tenant = await fixtures.createTenant('conexiones-cliente');
    await connect(tenant.owner);
    const cookie = await signIn(app, tenant.owner.email);
    const client = createApiClient({ baseUrl: api.url, getCookie: () => cookie });

    const { data } = await unwrap(client.GET('/api/v1/assistant-connections'));
    await unwrap(
      client.DELETE('/api/v1/assistant-connections/{id}', {
        params: { path: { id: data[0]!.id }, header: { 'Idempotency-Key': randomUUID() } },
      }),
    );

    expect((await unwrap(client.GET('/api/v1/assistant-connections'))).data).toEqual([]);
  });
});
