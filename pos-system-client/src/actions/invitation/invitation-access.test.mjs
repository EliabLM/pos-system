import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Invitaciones (#20): solo el propietario invita, a SU organización y con rol ADMIN.
// Las reglas viven en `@pos/core/invitations` (#356) y se prueban contra
// PostgreSQL en pos-system-server/src/invitations/invitations.db.test.ts.
// Esta prueba cubre la frontera de la web: actor, validación y traducción de errores.
const INVITATION = '00000000-0000-4000-8000-0000000000e1';
const STORE = '00000000-0000-4000-8000-0000000000c1';
const OWNER_A = { userId: 'admin-a', organizationId: 'org-a', role: 'OWNER', storeId: null };
const ADMIN_A = { userId: 'seller-a', organizationId: 'org-a', role: 'ADMIN', storeId: null };

const state = { actor: null, calls: [], fail: null };
globalThis.__invTest = state;

const { createInvitation, getPendingInvitations, cancelInvitation } = await loadWithMocks(
  'src/actions/invitation/invitation.actions.ts',
  {
    'next/headers': 'export const headers = async () => new Headers({ cookie: "better-auth.session_token=t" });',
    '@pos/core/prisma/client': `export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };
      export const Prisma = { PrismaClientKnownRequestError: class extends Error {} };`,
    '@/lib/auth/actor': `
      export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
      export const requireActor = async ({ roles } = {}) => {
        const a = globalThis.__invTest.actor;
        if (!a) throw new ActorError('UNAUTHENTICATED');
        if (roles && !roles.includes(a.role)) throw new ActorError('FORBIDDEN');
        return a;
      };
      export const actorErrorResponse = (e) => e instanceof ActorError ? { status: e.status, message: e.message, data: null } : null;`,
    '@/lib/auth/better-auth': 'export const auth = { web: true };',
    '../utils': 'export const prisma = { tenant: true };',
    '@pos/core/invitations': `
      import { RuleError } from '@pos/core/errors';
      const call = (name) => async (db, actor, ...args) => {
        const state = globalThis.__invTest;
        state.calls.push({ name, actor, args });
        if (state.fail) throw new RuleError(state.fail.kind, state.fail.message);
        return name === 'find' ? [] : { id: '${INVITATION}' };
      };
      export const createInvitation = call('create');
      export const findPendingInvitations = call('find');
      export const cancelInvitation = call('cancel');`,
  },
);

function reset(actor, fail = null) {
  Object.assign(state, { actor, calls: [], fail });
}

const actions = {
  createInvitation: () => createInvitation({ email: 'nuevo@pos.test', storeId: STORE }),
  getPendingInvitations: () => getPendingInvitations(),
  cancelInvitation: () => cancelInvitation(INVITATION),
};

test('sin sesión 401 y administrador 403 en las invitaciones, sin llegar al núcleo', async () => {
  for (const [actor, status] of [[null, 401], [ADMIN_A, 403]]) {
    for (const [name, run] of Object.entries(actions)) {
      reset(actor);
      assert.equal((await run()).status, status, name);
      assert.deepEqual(state.calls, [], name);
    }
  }
});

test('invitar sin tienda, con una que no es un id o con un correo inválido: 400 sin llegar al núcleo', async () => {
  for (const input of [
    { email: 'nuevo@pos.test' },
    { email: 'nuevo@pos.test', storeId: 'no-es-uuid' },
    { email: 'no-es-correo', storeId: STORE },
  ]) {
    reset(OWNER_A);
    assert.equal((await createInvitation(input)).status, 400, JSON.stringify(input));
    assert.deepEqual(state.calls, []);
  }
});

test('invitar entrega al núcleo solo correo y tienda, con la sesión del propietario', async () => {
  reset(OWNER_A);
  const res = await createInvitation({ email: ' Nuevo@POS.test ', role: 'OWNER', organizationId: 'org-b', storeId: STORE });
  assert.equal(res.status, 201, res.message);
  assert.deepEqual(res.data, { id: INVITATION });
  const [{ actor, args }] = state.calls;
  assert.equal(actor, OWNER_A);
  const [session, input] = args;
  assert.deepEqual(input, { email: 'nuevo@pos.test', storeId: STORE });
  assert.deepEqual(session.auth, { web: true });
  assert.ok(session.headers.get('cookie'), 'Better Auth recibe la sesión del propietario');
});

test('revocar: un id inválido es 400 sin llegar al núcleo; uno válido llega tal cual', async () => {
  reset(OWNER_A);
  assert.equal((await cancelInvitation('no-uuid')).status, 400);
  assert.deepEqual(state.calls, []);
  assert.equal((await cancelInvitation(INVITATION)).status, 200);
  assert.equal(state.calls[0].args[1], INVITATION);
});

test('una regla del núcleo llega con su mensaje y el estado de la web', async () => {
  for (const [kind, status] of [['INVALID', 400], ['NOT_FOUND', 404], ['CONFLICT', 409]]) {
    for (const [name, run] of Object.entries(actions)) {
      reset(OWNER_A, { kind, message: `regla ${kind}` });
      assert.deepEqual(await run(), { status, message: `regla ${kind}`, data: null }, name);
    }
  }
});
