import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Gestión de usuarios (#11): solo el propietario y solo dentro de SU organización.
// Un usuario sin membresía no tiene ningún rol.
const ID = {
  adminA: '00000000-0000-4000-8000-0000000000a0',
  sellerA: '00000000-0000-4000-8000-0000000000a5',
  userB: '00000000-0000-4000-8000-0000000000b0',
  storeA: '00000000-0000-4000-8000-0000000000a1',
  storeB: '00000000-0000-4000-8000-0000000000b1',
  storeInactive: '00000000-0000-4000-8000-0000000000a2',
  storeDeleted: '00000000-0000-4000-8000-0000000000a3',
};
const OWNER_A = { userId: ID.adminA, organizationId: 'org-a', role: 'OWNER', storeId: null };
const ADMIN_A = { userId: ID.sellerA, organizationId: 'org-a', role: 'ADMIN', storeId: ID.storeA };

const state = { actor: null, reads: [], writes: [], updateError: null, deleteError: null, sellerCount: 0 };
globalThis.__userTest = state;

const userRow = (id, org) => ({
  id, name: id, email: `${id}@x.co`, isActive: true, isDeleted: false,
  memberships: [{ role: 'ADMIN', organizationId: org, defaultStoreId: null, organization: { id: org }, defaultStore: null }],
});
const MEMBERS = { [ID.adminA]: 'org-a', [ID.sellerA]: 'org-a', [ID.userB]: 'org-b' };

const write = (model, method, result = () => ({})) => async (args = {}) => {
  state.writes.push({ model, method, data: args.data, where: args.where });
  return result(args);
};
const prisma = {
  user: {
    findFirst: async (args) => {
      state.reads.push({ model: 'user', where: args.where });
      const { id, email, memberships } = args.where;
      if (email) return null;
      const org = memberships?.some?.organizationId;
      return MEMBERS[id] && (!org || MEMBERS[id] === org) ? userRow(id, MEMBERS[id]) : null;
    },
    findMany: async (args) => { state.reads.push({ model: 'user', where: args.where }); return []; },
    findUniqueOrThrow: async ({ where }) => userRow(where.id, MEMBERS[where.id] ?? 'org-a'),
    create: write('user', 'create', ({ data }) => ({ id: 'new-user', ...data })),
    update: async (args) => {
      if (state.updateError) throw state.updateError;
      return write('user', 'update', ({ where }) => userRow(where.id, MEMBERS[where.id]))(args);
    },
    delete: (args) => {
      if (state.deleteError) throw state.deleteError;
      return write('user', 'delete')(args);
    },
  },
  membership: {
    count: async ({ where }) => (MEMBERS[where.userId] && MEMBERS[where.userId] !== where.organizationId.not ? 1 : 0),
    // #89: an admin already assigned to the store must no longer block another one.
    findFirst: async (args) => {
      state.reads.push({ model: 'membership', where: args?.where });
      return args?.where?.defaultStoreId ? { id: 'other-admin-membership' } : null;
    },
    create: write('membership', 'create'),
    updateMany: write('membership', 'updateMany'),
  },
  store: {
    findFirst: async ({ where }) =>
      [
        { id: ID.storeA, organizationId: 'org-a', isActive: true, isDeleted: false, name: 'Central' },
        { id: ID.storeInactive, organizationId: 'org-a', isActive: false, isDeleted: false, name: 'Inactiva' },
        { id: ID.storeDeleted, organizationId: 'org-a', isActive: true, isDeleted: true, name: 'Borrada' },
      ].find((store) => Object.entries(where).every(([key, value]) => store[key] === value)) ?? null,
  },
  // #75/#87: the account-linked seller follows the user's name.
  seller: {
    updateMany: write('seller', 'updateMany'),
    count: async ({ where }) => {
      state.reads.push({ model: 'seller', where });
      return state.sellerCount;
    },
  },
  auditLog: { create: write('auditLog', 'create') },
  account: { upsert: write('account', 'upsert') },
  session: { deleteMany: write('session', 'deleteMany', () => ({ count: 0 })) },
  sale: { count: async () => 0 },
  stockMovement: { count: async () => 0 },
  $transaction: async (arg) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg)),
};
globalThis.__userPrisma = prisma;

const users = await loadWithMocks('src/actions/user/user.actions.ts', {
  '@pos/core/prisma/client': `
    export const Prisma = { PrismaClientKnownRequestError: class extends Error { constructor(code) { super(code); this.code = code; } } };
    globalThis.__userPrismaNs = Prisma;
    export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };
    export const MembershipStatus = { ACTIVE: 'ACTIVE' };`,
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
  '../utils': 'export const prisma = globalThis.__userPrisma;',
  '@pos/core/db': 'export const systemDb = globalThis.__userPrisma;',
  // #336: what it deletes is covered by membership-assistant.db.test.ts.
  '@pos/core/assistant-connections': `
    export const revokeAssistantConnections = async (db, where) =>
      globalThis.__userTest.writes.push({ model: 'assistantConnection', method: 'revoke', where });`,
  bcrypt: 'export default { hash: async () => "hash" };',
});

function reset(actor) {
  Object.assign(state, { actor, reads: [], writes: [], updateError: null, deleteError: null, sellerCount: 0 });
}

const foreign = { organizationId: 'org-b', orgId: 'org-b', userId: ID.userB };

/** Acciones de administración con un usuario de la organización B como objetivo. */
const adminActions = {
  getUsers: () => users.getUsers(),
  getUsersByRole: () => users.getUsersByRole('ADMIN'),
  updateUser: () => users.updateUser(ID.userB, { name: 'x', ...foreign }),
  updateUserRole: () => users.updateUserRole(ID.userB, 'OWNER'),
  toggleUserStatus: () => users.toggleUserStatus(ID.userB, false),
  softDeleteUser: () => users.softDeleteUser(ID.userB),
  restoreUser: () => users.restoreUser(ID.userB),
  deleteUser: () => users.deleteUser(ID.userB),
};

test('usuario sin membresía (recién registrado): 403 en toda la gestión de usuarios, sin tocar la BD', async () => {
  for (const [name, run] of Object.entries({ ...adminActions, getUserById: () => users.getUserById(ID.userB) })) {
    reset('NO_MEMBERSHIP');
    assert.equal((await run()).status, 403, name);
    assert.deepEqual(state.writes, [], name);
    assert.deepEqual(state.reads, [], name);
  }
});

test('sin sesión: 401', async () => {
  reset(null);
  assert.equal((await users.getUsers()).status, 401);
});

test('ADMIN: 403 en las acciones de administración', async () => {
  for (const [name, run] of Object.entries(adminActions)) {
    reset(ADMIN_A);
    assert.equal((await run()).status, 403, name);
    assert.deepEqual(state.writes, [], name);
  }
});

test('OWNER de A: un usuario de B es inexistente (404) y no se escribe nada', async () => {
  for (const name of ['updateUser', 'updateUserRole', 'toggleUserStatus', 'softDeleteUser', 'restoreUser', 'deleteUser']) {
    reset(OWNER_A);
    assert.equal((await adminActions[name]()).status, 404, name);
    assert.deepEqual(state.writes, [], name);
  }
  reset(OWNER_A);
  assert.equal((await users.getUserById(ID.userB)).status, 404);
});

test('OWNER de A: listados filtrados por su organización', async () => {
  reset(OWNER_A);
  await users.getUsers({ search: 'x' });
  await users.getUsersByRole('ADMIN');
  const lists = state.reads.filter((r) => r.where.memberships);
  assert.equal(lists.length, 2);
  for (const r of lists) assert.equal(r.where.memberships.some.organizationId, 'org-a');
});

test('el propietario ya no crea administradores con contraseña: entran solo por invitación (#20)', () => {
  assert.equal('createUser' in users, false);
});

test('OWNER de A: gestiona usuarios de su organización y no puede quitarse el rol a sí mismo', async () => {
  reset(OWNER_A);
  assert.equal((await users.updateUserRole(ID.sellerA, 'OWNER')).status, 200);
  const update = state.writes.find((w) => w.model === 'membership' && w.method === 'updateMany');
  assert.equal(update.where.organizationId, 'org-a');

  reset(OWNER_A);
  assert.equal((await users.updateUserRole(ID.adminA, 'ADMIN')).status, 400);
  assert.equal((await users.toggleUserStatus(ID.adminA, false)).status, 400);
  assert.equal((await users.softDeleteUser(ID.adminA)).status, 400);
  assert.deepEqual(state.writes, []);
});

test('ADMIN: solo se ve a sí mismo', async () => {
  reset(ADMIN_A);
  assert.equal((await users.getUserById(ID.sellerA)).status, 200);
  assert.equal((await users.getUserById(ID.adminA)).status, 404);
});

test('OWNER: editar la contraseña de un usuario exige la misma política que el registro', async () => {
  for (const weak of ['password1', 'Corta#1', 'sinmayuscula#2026', 'SinEspecial2026']) {
    reset(OWNER_A);
    assert.equal((await users.updateUser(ID.sellerA, { password: weak })).status, 400, `update: ${weak}`);
    assert.deepEqual(state.writes, [], weak);
  }
  reset(OWNER_A);
  assert.equal((await users.updateUser(ID.sellerA, { password: 'Otra#Clave2026' })).status, 200);
  // #69: the password goes to the credential account.
  assert.ok(state.writes.some((w) => w.model === 'account' && w.method === 'upsert'));
});

test('OWNER: al cambiar el nombre del usuario, su vendedor propio lo acompaña', async () => {
  reset(OWNER_A);
  const result = await users.updateUser(ID.sellerA, { name: 'Nombre Nuevo' });
  assert.equal(result.status, 200, result.message);
  const sellerUpdate = state.writes.find((w) => w.model === 'seller' && w.method === 'updateMany');
  assert.deepEqual(
    {
      organizationId: sellerUpdate.where.organizationId,
      userId: sellerUpdate.where.userId,
      isDeleted: sellerUpdate.where.isDeleted,
      name: sellerUpdate.data.name,
    },
    { organizationId: 'org-a', userId: ID.sellerA, isDeleted: false, name: 'Nombre Nuevo' },
  );
});

test('OWNER: dos administradores pueden compartir tienda; ya no hay 409 de "un administrador por tienda" (#89)', async () => {
  reset(OWNER_A);
  // The mocked membership.findFirst returns an existing ADMIN of that store.
  const result = await users.updateUser(ID.sellerA, { storeId: ID.storeA });
  assert.equal(result.status, 200, result.message);
  const update = state.writes.find((w) => w.model === 'membership' && w.method === 'updateMany');
  assert.equal(update.data.defaultStoreId, ID.storeA);
  assert.equal(
    state.reads.some((r) => r.model === 'membership' && r.where?.defaultStoreId),
    false,
    'ya no se consulta si la tienda tiene otro administrador',
  );
});

test('OWNER: no puede asignar una tienda inactiva o borrada: 400 con el mensaje de la invitación (#93)', async () => {
  for (const storeId of [ID.storeInactive, ID.storeDeleted]) {
    reset(OWNER_A);
    const result = await users.updateUser(ID.sellerA, { storeId });
    assert.equal(result.status, 400, storeId);
    assert.match(result.message, /inactiva|no es de tu organización/);
    assert.equal(
      state.writes.some((w) => w.model === 'membership'),
      false,
      `${storeId}: no se asigna la tienda`,
    );
  }
});

test('OWNER: restaurar un usuario cuyo email ya se reutilizó → 409 (no 500)', async () => {
  reset(OWNER_A);
  state.updateError = new globalThis.__userPrismaNs.PrismaClientKnownRequestError('P2002');
  assert.equal((await users.restoreUser(ID.sellerA)).status, 409);
});

test('baja de membresía: desactiva el vendedor ligado en esa organización, sin borrarlo (#90)', async () => {
  reset(OWNER_A);
  const result = await users.softDeleteUser(ID.sellerA);
  assert.equal(result.status, 200, result.message);

  const sellerWrite = state.writes.find((w) => w.model === 'seller' && w.method === 'updateMany');
  assert.ok(sellerWrite, 'la baja toca el vendedor ligado');
  assert.deepEqual(sellerWrite.where, {
    organizationId: 'org-a',
    userId: ID.sellerA,
    isDeleted: false,
  });
  assert.deepEqual(sellerWrite.data, { isActive: false }, 'se desactiva, no se borra');

  const membershipWrite = state.writes.find((w) => w.model === 'membership' && w.method === 'updateMany');
  assert.equal(membershipWrite.where.organizationId, 'org-a');
  assert.ok(membershipWrite.data.deletedAt instanceof Date, 'membresía dada de baja');
});

test('restaurar membresía: reactiva el mismo vendedor ligado y no crea otro (#90)', async () => {
  reset(OWNER_A);
  const result = await users.restoreUser(ID.sellerA);
  assert.equal(result.status, 200, result.message);

  const sellerWrite = state.writes.find((w) => w.model === 'seller' && w.method === 'updateMany');
  assert.ok(sellerWrite, 'la restauración reactiva el vendedor ligado');
  assert.deepEqual(sellerWrite.where, {
    organizationId: 'org-a',
    userId: ID.sellerA,
    isDeleted: false,
  });
  assert.deepEqual(sellerWrite.data, { isActive: true });
  assert.equal(
    state.writes.some((w) => w.model === 'seller' && w.method === 'create'),
    false,
    'no se crea un vendedor nuevo',
  );
});

test('borrado duro: el vendedor ligado da un mensaje explícito, no el 409 genérico (#90)', async () => {
  reset(OWNER_A);
  state.sellerCount = 1;
  const result = await users.deleteUser(ID.sellerA);
  assert.equal(result.status, 409);
  assert.match(result.message, /vendedor ligado/);
  assert.equal(state.writes.some((w) => w.model === 'user' && w.method === 'delete'), false);
});

test('borrado duro: sin vendedor ligado elimina el usuario (#90)', async () => {
  reset(OWNER_A);
  const result = await users.deleteUser(ID.sellerA);
  assert.equal(result.status, 200, result.message);
  const writes = state.writes.map((w) => `${w.model}.${w.method}`);
  assert.ok(writes.includes('user.delete'));
  // #336: its assistant connections go first; their tokens would block the delete.
  assert.ok(writes.indexOf('assistantConnection.revoke') >= 0);
  assert.ok(writes.indexOf('assistantConnection.revoke') < writes.indexOf('user.delete'));
});

test('borrado: un vendedor creado en medio de la operación se explica (#90, #239)', async () => {
  reset(OWNER_A);
  state.deleteError = Object.assign(new globalThis.__userPrismaNs.PrismaClientKnownRequestError('P2003'), {
    meta: { modelName: 'User', driverAdapterError: { cause: { constraint: { index: 'sellers_user_id_fkey' } } } },
  });
  const result = await users.deleteUser(ID.sellerA);
  assert.equal(result.status, 409);
  assert.match(result.message, /vendedor/);
});
