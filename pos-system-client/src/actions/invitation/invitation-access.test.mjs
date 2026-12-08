import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Invitaciones (#20): solo el propietario invita, a SU organización y con rol ADMIN.
// Better Auth (plugin organization) guarda la invitación; la organización y el
// rol salen del actor, nunca del cliente.
const INV = {
  own: '00000000-0000-4000-8000-0000000000e1',
  other: '00000000-0000-4000-8000-0000000000e2',
};
const STORE = {
  central: '00000000-0000-4000-8000-0000000000c1',
  north: '00000000-0000-4000-8000-0000000000c2',
  inactive: '00000000-0000-4000-8000-0000000000c3',
  deleted: '00000000-0000-4000-8000-0000000000c4',
};
const OWNER_A = { userId: 'admin-a', organizationId: 'org-a', role: 'OWNER', storeId: null };
const ADMIN_A = { userId: 'seller-a', organizationId: 'org-a', role: 'ADMIN', storeId: null };

const state = { actor: null, authCalls: [], reads: [], authError: null };
globalThis.__invTest = state;

const { createInvitation, getPendingInvitations, cancelInvitation } = await loadWithMocks(
  'src/actions/invitation/invitation.actions.ts',
  {
    'next/headers': 'export const headers = async () => new Headers({ cookie: "better-auth.session_token=t" });',
    '@/lib/auth/actor': `
      export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
      export const requireActor = async ({ roles } = {}) => {
        const a = globalThis.__invTest.actor;
        if (!a) throw new ActorError('UNAUTHENTICATED');
        if (roles && !roles.includes(a.role)) throw new ActorError('FORBIDDEN');
        return a;
      };
      export const actorErrorResponse = (e) => e instanceof ActorError ? { status: e.status, message: e.message, data: null } : null;`,
    '@/lib/auth/better-auth': `export const auth = { api: {
      createInvitation: async (args) => {
        const s = globalThis.__invTest; s.authCalls.push(['create', args]);
        if (s.authError) throw s.authError;
        return { id: '${INV.own}', email: args.body.email, role: 'ADMIN', status: 'pending', expiresAt: new Date('2026-12-04T00:00:00Z'), organizationId: args.body.organizationId, storeId: args.body.storeId };
      },
      cancelInvitation: async (args) => { globalThis.__invTest.authCalls.push(['cancel', args]); return { id: args.body.invitationId, status: 'canceled' }; },
    } };`,
    '@/generated/prisma/client': `export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };`,
    '../utils': `export const prisma = {
    auditLog: { create: async () => ({}) },
    membership: { findFirst: async (q) => { globalThis.__invTest.reads.push(q); return globalThis.__invTest.liveMember; } },
    store: { findFirst: async (q) => {
      globalThis.__invTest.reads.push(q);
      return [
        { id: '${STORE.central}', organizationId: 'org-a', isActive: true, isDeleted: false, name: 'Central' },
        { id: '${STORE.north}', organizationId: 'org-b', isActive: true, isDeleted: false, name: 'Norte' },
        { id: '${STORE.inactive}', organizationId: 'org-a', isActive: false, isDeleted: false, name: 'Inactiva' },
        { id: '${STORE.deleted}', organizationId: 'org-a', isActive: true, isDeleted: true, name: 'Borrada' },
      ].find((store) => Object.entries(q.where).every(([key, value]) => store[key] === value)) ?? null;
    } },
    invitation: {
      findMany: async (q) => { globalThis.__invTest.reads.push(q); return []; },
      findFirst: async (q) => { globalThis.__invTest.reads.push(q); return q.where.id === '${INV.own}' && q.where.organizationId === 'org-a' ? { id: q.where.id } : null; },
    } };`,
  },
);

function reset(actor) {
  Object.assign(state, { actor, authCalls: [], reads: [], authError: null, liveMember: { id: 'm-1' } });
}

test('un administrador no puede invitar, listar ni revocar invitaciones (403) y no llega a Better Auth', async () => {
  reset(ADMIN_A);
  assert.equal((await createInvitation({ email: 'nuevo@pos.test', storeId: STORE.central })).status, 403);
  assert.equal((await getPendingInvitations()).status, 403);
  assert.equal((await cancelInvitation(INV.own)).status, 403);
  assert.equal(state.authCalls.length, 0);
  reset(null);
  assert.equal((await createInvitation({ email: 'nuevo@pos.test', storeId: STORE.central })).status, 401);
});

test('invitar sin tienda: 400 sin llegar a Better Auth (#89)', async () => {
  reset(OWNER_A);
  const res = await createInvitation({ email: 'nuevo@pos.test' });
  assert.equal(res.status, 400);
  assert.match(res.message, /tienda/i);
  assert.equal(state.authCalls.length, 0);
});

test('la tienda debe ser de la organización, estar activa y no borrada: 400 sin llegar a Better Auth (#89)', async () => {
  for (const storeId of [STORE.north, 'no-es-uuid']) {
    reset(OWNER_A);
    const res = await createInvitation({ email: 'nuevo@pos.test', storeId });
    assert.equal(res.status, 400, storeId);
    assert.equal(state.authCalls.length, 0, storeId);
  }
  reset(OWNER_A);
  await createInvitation({ email: 'nuevo@pos.test', storeId: STORE.central });
  const { where } = state.reads.find((read) => read.where?.id === STORE.central);
  assert.equal(where.organizationId, 'org-a');
  assert.equal(where.isActive, true);
  assert.equal(where.isDeleted, false);
});

test('invitar con una tienda de la organización pero inactiva o borrada: 400 sin llegar a Better Auth (#93)', async () => {
  for (const storeId of [STORE.inactive, STORE.deleted]) {
    reset(OWNER_A);
    const res = await createInvitation({ email: 'nuevo@pos.test', storeId });
    assert.equal(res.status, 400, storeId);
    assert.match(res.message, /inactiva/);
    assert.equal(state.authCalls.length, 0, storeId);
  }
});

test('el propietario invita a SU organización con rol ADMIN y tienda, aunque el cliente pida otra cosa', async () => {
  reset(OWNER_A);
  const res = await createInvitation({ email: ' Nuevo@POS.test ', role: 'OWNER', organizationId: 'org-b', storeId: STORE.central });
  assert.equal(res.status, 201, res.message);
  assert.deepEqual(res.data, {
    id: INV.own,
    email: 'nuevo@pos.test',
    expiresAt: new Date('2026-12-04T00:00:00Z'),
    store: { id: STORE.central, name: 'Central' },
  });
  const [, args] = state.authCalls[0];
  assert.deepEqual(args.body, { email: 'nuevo@pos.test', role: 'ADMIN', organizationId: 'org-a', storeId: STORE.central });
  assert.ok(args.headers.get('cookie'), 'Better Auth recibe la sesión del propietario');
});

test('correo inválido: 400 sin llamar a Better Auth', async () => {
  reset(OWNER_A);
  assert.equal((await createInvitation({ email: 'no-es-correo', storeId: STORE.central })).status, 400);
  assert.equal(state.authCalls.length, 0);
});

test('el correo ya es miembro de la organización: 409 con mensaje en español', async () => {
  reset(OWNER_A);
  state.authError = Object.assign(new Error('User is already a member of this organization'), {
    body: { code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION' },
  });
  const res = await createInvitation({ email: 'administrador@pos.test', storeId: STORE.central });
  assert.equal(res.status, 409);
  assert.match(res.message, /ya pertenece/);
});

test('invitaciones pendientes: solo las vigentes de la organización del actor, con su tienda', async () => {
  reset(OWNER_A);
  assert.equal((await getPendingInvitations()).status, 200);
  const { where, select } = state.reads[0];
  assert.equal(where.organizationId, 'org-a');
  assert.equal(where.status, 'pending');
  assert.ok(where.expiresAt.gt instanceof Date);
  assert.deepEqual(select.store, { select: { id: true, name: true } });
});

test('revocar: solo una invitación pendiente de su organización; otra = 404 sin tocar Better Auth', async () => {
  reset(OWNER_A);
  assert.equal((await cancelInvitation(INV.other)).status, 404);
  assert.equal((await cancelInvitation('no-uuid')).status, 400);
  assert.equal(state.authCalls.length, 0);
  assert.equal((await cancelInvitation(INV.own)).status, 200);
  assert.deepEqual(state.authCalls[0][1].body, { invitationId: INV.own });
  assert.equal(state.reads.at(-1).where.status, 'pending');
});

test('re-invitar el correo de un administrador eliminado: 409 que dice que existe pero fue eliminado y se puede restaurar', async () => {
  reset(OWNER_A);
  state.liveMember = null; // the plugin found the soft-deleted membership
  state.authError = Object.assign(new Error('User is already a member of this organization'), {
    body: { code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION' },
  });
  const res = await createInvitation({ email: 'Borrado@pos.test', storeId: STORE.central });
  assert.equal(res.status, 409);
  assert.match(res.message, /eliminado/);
  assert.match(res.message, /Restáuralo/);
  const { where } = state.reads.at(-1);
  assert.equal(where.organizationId, 'org-a');
  assert.equal(where.deletedAt, null);
  assert.deepEqual(where.user, { email: 'borrado@pos.test', isDeleted: false });
});
