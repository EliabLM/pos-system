import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Gestión de usuarios (#11): solo el propietario y solo dentro de SU organización.
// Las reglas viven en `@pos/core/users` (#355) y se prueban contra PostgreSQL en
// pos-system-server/src/users/users.db.test.ts y en los *.db.test.ts de aquí.
// Esta prueba cubre la frontera de la web: actor, validación y traducción de errores.
const ID = {
  ownerA: '00000000-0000-4000-8000-0000000000a0',
  adminA: '00000000-0000-4000-8000-0000000000a5',
  userB: '00000000-0000-4000-8000-0000000000b0',
};
const OWNER_A = { userId: ID.ownerA, organizationId: 'org-a', role: 'OWNER', storeId: null };
const ADMIN_A = { userId: ID.adminA, organizationId: 'org-a', role: 'ADMIN', storeId: null };

const state = { actor: null, calls: [], fail: null };
globalThis.__userTest = state;

const users = await loadWithMocks('src/actions/user/user.actions.ts', {
  '@pos/core/prisma/client': `
    export const Prisma = { PrismaClientKnownRequestError: class extends Error { constructor(code) { super(code); this.code = code; } } };
    export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };`,
  '@/lib/auth/actor': `
    export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
    export const requireActor = async (options = {}) => {
      const actor = globalThis.__userTest.actor;
      if (!actor) throw new ActorError('UNAUTHENTICATED');
      if (actor === 'NO_MEMBERSHIP') throw new ActorError('FORBIDDEN');
      if (options.roles && !options.roles.includes(actor.role)) throw new ActorError('FORBIDDEN');
      return actor;
    };
    export const actorErrorResponse = (error) => error instanceof ActorError ? { status: error.status, message: error.message, data: null } : null;`,
  '../utils': 'export const prisma = { tenant: true };',
  '@pos/core/users': `
    import { RuleError } from '@pos/core/errors';
    const call = (name) => async (db, actor, ...args) => {
      const state = globalThis.__userTest;
      state.calls.push({ name, actor, args });
      if (state.fail) throw new RuleError(state.fail.kind, state.fail.message);
      return name === 'findMembers' ? [] : { id: args[0] };
    };
    export const USER_NOT_FOUND_MESSAGE = 'Usuario no encontrado';
    export const findMembers = call('findMembers');
    export const getMember = call('getMember');
    export const updateMember = call('updateMember');
    export const setMemberActive = call('setMemberActive');
    export const removeMember = call('removeMember');`,
});

function reset(actor, fail = null) {
  Object.assign(state, { actor, calls: [], fail });
}

const foreign = { organizationId: 'org-b', orgId: 'org-b', userId: ID.userB };

/** Acciones de administración. */
const adminActions = {
  getUsers: () => users.getUsers(),
  updateUser: () => users.updateUser(ID.userB, { name: 'x', ...foreign }),
  toggleUserStatus: () => users.toggleUserStatus(ID.userB, false),
  softDeleteUser: () => users.softDeleteUser(ID.userB),
};

test('sin sesión 401 y sin membresía 403 en toda la gestión de usuarios, sin llegar al núcleo', async () => {
  for (const [actor, status] of [[null, 401], ['NO_MEMBERSHIP', 403]]) {
    for (const [name, run] of Object.entries({ ...adminActions, getUserById: () => users.getUserById(ID.userB) })) {
      reset(actor);
      assert.equal((await run()).status, status, name);
      assert.deepEqual(state.calls, [], name);
    }
  }
});

test('ADMIN: 403 en las acciones de administración, sin llegar al núcleo', async () => {
  for (const [name, run] of Object.entries(adminActions)) {
    reset(ADMIN_A);
    assert.equal((await run()).status, 403, name);
    assert.deepEqual(state.calls, [], name);
  }
});

test('el núcleo recibe el actor de la sesión y solo los campos permitidos', async () => {
  reset(OWNER_A);
  assert.equal((await adminActions.updateUser()).status, 200);
  const [update] = state.calls;
  assert.equal(update.actor, OWNER_A);
  assert.deepEqual(update.args, [ID.userB, { name: 'x' }]);
});

test('una regla del núcleo se traduce a su estado: lo inválido es 400 en la web', async () => {
  for (const [kind, status] of [['NOT_FOUND', 404], ['FORBIDDEN', 403], ['CONFLICT', 409], ['INVALID', 400]]) {
    reset(OWNER_A, { kind, message: 'regla' });
    for (const [name, run] of Object.entries(adminActions)) {
      const result = await run();
      assert.deepEqual(result, { status, message: 'regla', data: null }, `${name} ${kind}`);
    }
  }
});

test('el propietario ya no crea administradores con contraseña: entran solo por invitación (#20)', () => {
  assert.equal('createUser' in users, false);
});

test('ADMIN: puede leerse a sí mismo; el núcleo decide quién más', async () => {
  reset(ADMIN_A);
  assert.equal((await users.getUserById(ID.adminA)).status, 200);
  assert.equal(state.calls[0].name, 'getMember');
});

test('editar la contraseña exige la misma política que el registro antes de llegar al núcleo', async () => {
  for (const weak of ['password1', 'Corta#1', 'sinmayuscula#2026', 'SinEspecial2026']) {
    reset(OWNER_A);
    assert.equal((await users.updateUser(ID.adminA, { password: weak })).status, 400, `update: ${weak}`);
    assert.deepEqual(state.calls, [], weak);
  }
  reset(OWNER_A);
  assert.equal((await users.updateUser(ID.adminA, { password: 'Otra#Clave2026' })).status, 200);
});

test('un id inválido es 400 sin llegar al núcleo', async () => {
  reset(OWNER_A);
  for (const run of [
    () => users.getUserById('x'),
    () => users.updateUser('x', { name: 'y' }),
    () => users.toggleUserStatus('x', true),
    () => users.softDeleteUser('x'),
  ]) {
    assert.equal((await run()).status, 400);
  }
  assert.deepEqual(state.calls, []);
});
