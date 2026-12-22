import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

const INVITATION = '00000000-0000-4000-8000-0000000000e1';
const OWNER_A = { userId: 'admin-a', organizationId: 'org-a', role: 'OWNER', storeId: null };
const ADMIN_A = { userId: 'seller-a', organizationId: 'org-a', role: 'ADMIN', storeId: null };

const state = { actor: null, calls: [], fail: null };
globalThis.__invTest = state;

const { getPendingInvitations } = await loadWithMocks(
  'src/actions/invitation/invitation.actions.ts',
  {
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
  getPendingInvitations: () => getPendingInvitations(),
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

test('una regla del núcleo llega con su mensaje y el estado de la web', async () => {
  for (const [kind, status] of [['INVALID', 400], ['NOT_FOUND', 404], ['CONFLICT', 409]]) {
    for (const [name, run] of Object.entries(actions)) {
      reset(OWNER_A, { kind, message: `regla ${kind}` });
      assert.deepEqual(await run(), { status, message: `regla ${kind}`, data: null }, name);
    }
  }
});
