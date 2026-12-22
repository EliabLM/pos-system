import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

const state = {};
globalThis.__actorTest = state;

const DB_MOCK = `export const systemDb = {
  user: { findFirst: async q => { globalThis.__actorTest.queries.push(['user', q]); return globalThis.__actorTest.user; } },
  // Queries filtering by an active organization get the active membership;
  // the onboarding check (any non-deleted membership) gets anyMembership.
  membership: { findFirst: async q => {
    const s = globalThis.__actorTest;
    s.queries.push(['membership', q]);
    return q.where.organization ? s.membership : (s.anyMembership !== undefined ? s.anyMembership : s.membership);
  } },
};`;

const AUTH_MOCK = `export const apiSession = { api: { getSession: async ({ headers }) => {
  const s = globalThis.__actorTest;
  if (s.sessionError) throw s.sessionError;
  s.cookie = headers.get('cookie');
  if (!headers.get('cookie')) return null;
  return s.session
    ? { session: { userId: s.session.userId, activeOrganizationId: s.session.activeOrganizationId ?? null, channel: s.session.channel }, user: { id: s.session.userId } }
    : null;
} } };`;

const { getActor, requireActor, requireOnboardingUser, requireSessionUserId, actorErrorResponse, ActorError, blockedMembershipReason } = await loadWithMocks('src/lib/auth/actor.ts', {
  'next/headers': 'export const headers = async () => new Headers(globalThis.__actorTest.token ? { cookie: "pos-api.session_token=" + globalThis.__actorTest.token } : {});',
  './api-session': AUTH_MOCK,
  '../prisma/db.js': DB_MOCK,
});

const { createActorResolver } = await loadWithMocks('../packages/core/src/adapters/auth/actor.ts', {
  '../prisma/db.js': DB_MOCK,
});
const { apiSession: fakeAuth } = await import('data:text/javascript,' + encodeURIComponent(AUTH_MOCK));

function reset() {
  Object.assign(state, {
    token: 'signed-token',
    sessionError: null,
    session: { userId: 'user-a' },
    user: { id: 'user-a' },
    membership: { organizationId: 'org-a', role: 'ADMIN', defaultStoreId: 'store-a' },
    anyMembership: undefined,
    queries: [],
  });
}

async function codeOf(promise) {
  try {
    await promise;
    return 'OK';
  } catch (error) {
    assert.ok(error instanceof ActorError, `ActorError esperado, recibido ${error}`);
    return error.code;
  }
}

test('sin cookie o con sesión cerrada, expirada o revocada en BD: UNAUTHENTICATED sin consultar usuario', async () => {
  reset(); state.token = null;
  assert.equal(await codeOf(getActor()), 'UNAUTHENTICATED');
  reset(); state.session = null;
  assert.equal(await codeOf(getActor()), 'UNAUTHENTICATED');
  assert.equal(state.queries.length, 0);
});

test('un fallo de infraestructura al leer la sesión se propaga (no es "no autenticado")', async () => {
  reset(); state.sessionError = new Error('db down');
  await assert.rejects(getActor(), /db down/);
});

test('#38 error interno al validar la sesión: no es ActorError (los llamadores responden 500); sesión inválida: 401', async () => {
  reset(); state.sessionError = new Error('db down');
  await assert.rejects(getActor(), (error) => !(error instanceof ActorError));
  assert.equal(actorErrorResponse(state.sessionError), null, 'sin mapeo a 401/403: el llamador responde 500');
  reset(); state.token = null;
  assert.equal(actorErrorResponse(await getActor().catch((e) => e)).status, 401);
});

test('usuario inactivo o eliminado: UNAUTHENTICATED', async () => {
  reset(); state.user = null;
  assert.equal(await codeOf(getActor()), 'UNAUTHENTICATED');
  assert.deepEqual(state.queries[0][1].where, { id: 'user-a', isDeleted: false, isActive: true });
});

test('sin membresía activa (o revocada, u org inactiva): FORBIDDEN', async () => {
  reset(); state.membership = null;
  assert.equal(await codeOf(getActor()), 'FORBIDDEN');
  assert.deepEqual(state.queries[1][1].where, {
    userId: 'user-a', deletedAt: null, status: 'ACTIVE', organization: { isDeleted: false, isActive: true },
  });
  reset(); state.membership.role = 'SUPERADMIN';
  assert.equal(await codeOf(getActor()), 'FORBIDDEN');
});

test('actor sale de la sesión y la membresía, nunca de la cookie ni del cliente', async () => {
  reset();
  assert.deepEqual(await getActor(), { userId: 'user-a', organizationId: 'org-a', role: 'ADMIN', storeId: 'store-a', channel: { kind: 'APP' } });
});

test('el canal del actor sale de la sesión que guardó la API, nunca de la petición (#669)', async () => {
  reset(); state.session.channel = 'WEB';
  assert.deepEqual((await getActor()).channel, { kind: 'WEB' });
  reset(); state.session.channel = 'APP';
  assert.deepEqual((await getActor()).channel, { kind: 'APP' });
  reset(); state.session.channel = 'ASSISTANT';
  assert.deepEqual((await getActor()).channel, { kind: 'APP' });
});

test('requireActor aplica roles', async () => {
  reset();
  assert.equal(await codeOf(requireActor({ roles: ['OWNER'] })), 'FORBIDDEN');
  assert.equal(await codeOf(requireActor()), 'OK');
  state.membership.role = 'OWNER';
  assert.equal(await codeOf(requireActor({ roles: ['OWNER'] })), 'OK');
});

test('actorErrorResponse: 401/403 tipados; otros errores no se enmascaran', () => {
  assert.equal(actorErrorResponse(new ActorError('UNAUTHENTICATED')).status, 401);
  assert.equal(actorErrorResponse(new ActorError('FORBIDDEN')).status, 403);
  assert.equal(actorErrorResponse(new Error('x')), null);
});

test('usuario sin membresía: no tiene ningún rol (ni OWNER ni ADMIN)', async () => {
  reset(); state.membership = null;
  assert.equal(await codeOf(requireActor()), 'FORBIDDEN');
  assert.equal(await codeOf(requireActor({ roles: ['OWNER'] })), 'FORBIDDEN');
});

test('requireOnboardingUser: solo el usuario con sesión y SIN membresía activa', async () => {
  reset(); state.membership = null;
  assert.deepEqual(await requireOnboardingUser(), { userId: 'user-a', channel: 'APP' });
  reset();
  assert.equal(await codeOf(requireOnboardingUser()), 'FORBIDDEN', 'quien ya tiene organización no crea otra');
  reset(); state.token = null; state.membership = null;
  assert.equal(await codeOf(requireOnboardingUser()), 'UNAUTHENTICATED');
  reset(); state.user = null; state.membership = null;
  assert.equal(await codeOf(requireOnboardingUser()), 'UNAUTHENTICATED');
});

test('requireSessionUserId: id de la sesión, nunca de parámetros', async () => {
  reset();
  assert.equal(await requireSessionUserId(), 'user-a');
  reset(); state.session = null;
  assert.equal(await codeOf(requireSessionUserId()), 'UNAUTHENTICATED');
});

test('organización desactivada con la sesión abierta: no puede crear otra en el onboarding', async () => {
  reset(); state.membership = null; state.anyMembership = { organizationId: 'org-off' };
  assert.equal(await codeOf(getActor()), 'FORBIDDEN');
  assert.equal(await codeOf(requireOnboardingUser()), 'FORBIDDEN');
  const onboardingQuery = state.queries.filter(([model]) => model === 'membership').at(-1)[1];
  assert.deepEqual(onboardingQuery.where, { userId: 'user-a', deletedAt: null });
});

test('organización activa de la sesión: el actor sale de la membresía en ESA organización', async () => {
  reset(); state.session.activeOrganizationId = 'org-a';
  assert.deepEqual(await getActor(), { userId: 'user-a', organizationId: 'org-a', role: 'ADMIN', storeId: 'store-a', channel: { kind: 'APP' } });
  const membershipQuery = state.queries.filter(([model]) => model === 'membership').at(-1)[1];
  assert.deepEqual(membershipQuery.where, {
    userId: 'user-a', organizationId: 'org-a', deletedAt: null, status: 'ACTIVE', organization: { isDeleted: false, isActive: true },
  });
});

test('organización activa sin membresía activa en ella (suspendida, borrada u otra org): FORBIDDEN', async () => {
  reset(); state.session.activeOrganizationId = 'org-b'; state.membership = null;
  assert.equal(await codeOf(getActor()), 'FORBIDDEN');
});

test('motivo del bloqueo: membresía suspendida en organización activa ≠ organización desactivada', async () => {
  reset(); state.membership = null;
  state.anyMembership = { organizationId: 'org-a', status: 'REVOKED', organization: { isActive: true, isDeleted: false } };
  assert.equal(await blockedMembershipReason(), 'membresia-suspendida');
  state.anyMembership = { organizationId: 'org-off', status: 'ACTIVE', organization: { isActive: false, isDeleted: false } };
  assert.equal(await blockedMembershipReason(), 'organizacion-desactivada');
  state.anyMembership = { organizationId: 'org-off', status: 'REVOKED', organization: { isActive: false, isDeleted: false } };
  assert.equal(await blockedMembershipReason(), 'organizacion-desactivada', 'la organización desactivada manda');
});

const callerTenant = () => globalThis.__posTenantScope.getStore()?.tenantId ?? null;

test('#26: tras getActor/requireActor el llamador queda en la organización del actor', async () => {
  reset();
  await getActor();
  assert.equal(callerTenant(), 'org-a');
  await requireActor({ roles: ['ADMIN'] });
  assert.equal(callerTenant(), 'org-a');
});

test('#26: sin actor no queda organización y dos peticiones simultáneas no se mezclan', async () => {
  reset();
  await getActor();
  state.membership = null;
  assert.equal(await codeOf(getActor()), 'FORBIDDEN');
  assert.equal(callerTenant(), null);

  const request = async (organizationId) => {
    await new Promise((resolve) => setImmediate(resolve));
    state.membership = { organizationId, role: 'OWNER', defaultStoreId: null };
    const actor = await getActor();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(callerTenant(), actor.organizationId);
  };
  reset();
  await Promise.all([request('org-a'), request('org-b'), request('org-c')]);
});

test('#241: el núcleo resuelve el actor con las cabeceras que recibe, sin next/headers', async () => {
  reset(); state.token = 'la-de-next';
  const actors = createActorResolver(fakeAuth);
  const actor = await actors.getActor(new Headers({ cookie: 'pos-api.session_token=la-de-la-peticion' }));
  assert.deepEqual(actor, { userId: 'user-a', organizationId: 'org-a', role: 'ADMIN', storeId: 'store-a', channel: { kind: 'APP' } });
  assert.equal(state.cookie, 'pos-api.session_token=la-de-la-peticion');
  assert.equal(callerTenant(), 'org-a');
  await assert.rejects(actors.getActor(new Headers()), { code: 'UNAUTHENTICATED' });
});
