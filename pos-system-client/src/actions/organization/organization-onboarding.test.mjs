import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Onboarding (#11): solo el usuario con sesión y SIN membresía crea SU
// organización y queda como OWNER. Identidad y rol salen de la sesión.
const state = { session: null, memberInTx: false, writes: [], catalog: [], nitLookups: [], existingByNit: null, createError: null };
globalThis.__orgTest = state;

const prisma = {
  organization: {
    findFirst: async (q) => { state.nitLookups.push(q); return state.existingByNit; },
    create: async ({ data }) => { if (state.createError) throw state.createError; state.writes.push({ model: 'organization', data }); return { id: 'org-new', ...data }; },
  },
  membership: {
    findFirst: async () => (state.memberInTx ? { id: 'm-1' } : null),
    create: async ({ data }) => { state.writes.push({ model: 'membership', data }); return { id: 'm-new', ...data }; },
  },
  user: { findUniqueOrThrow: async ({ where }) => ({ id: where.id, name: 'Ana Creadora' }) },
  seller: { create: async ({ data }) => { state.writes.push({ model: 'seller', data }); return { id: 'seller-new', ...data }; } },
  category: { createMany: async ({ data }) => { state.catalog.push({ model: 'category', data }); return { count: data.length }; } },
  brand: { createMany: async ({ data }) => { state.catalog.push({ model: 'brand', data }); return { count: data.length }; } },
  paymentMethod: { createMany: async ({ data }) => { state.catalog.push({ model: 'paymentMethod', data }); return { count: data.length }; } },
  unitMeasure: { createMany: async ({ data }) => { state.catalog.push({ model: 'unitMeasure', data }); return { count: data.length }; } },
  session: { updateMany: async (q) => { state.writes.push({ model: 'session', ...q }); return { count: 1 }; } },
  systemConfig: { create: async ({ data }) => { state.writes.push({ model: 'systemConfig', data }); return { id: 'cfg-new', ...data }; } },
  $queryRaw: async () => [],
  $transaction: async (fn) => fn(prisma),
};
globalThis.__orgPrisma = prisma;

const { createOrganization } = await loadWithMocks('src/actions/organization/organization.action.ts', {
  '@pos/core/prisma/client': `
    export const Prisma = { PrismaClientKnownRequestError: class extends Error { constructor(m, o) { super(m); this.code = o.code; this.meta = o.meta; } } };
    globalThis.__PrismaKnownError = Prisma.PrismaClientKnownRequestError;
    export const MembershipRole = { OWNER: 'OWNER', ADMIN: 'ADMIN' };
    export const MembershipStatus = { ACTIVE: 'ACTIVE' };`,
  '@/lib/auth/actor': `
    export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
    export const requireOnboardingUser = async () => {
      const s = globalThis.__orgTest.session;
      if (!s) throw new ActorError('UNAUTHENTICATED');
      if (s.hasMembership) throw new ActorError('FORBIDDEN');
      return { userId: s.userId };
    };
    export const actorErrorResponse = (error) => error instanceof ActorError ? { status: error.status, message: error.message, data: null } : null;`,
  '../utils': 'export const prisma = globalThis.__orgPrisma;',
  '@pos/core/db': 'export const systemDb = globalThis.__orgPrisma;',
});

function reset(session) {
  Object.assign(state, { session, memberInTx: false, writes: [], catalog: [], nitLookups: [], existingByNit: null, createError: null });
}

// Payload hostil: campos de tenancy/identidad que el servidor debe ignorar.
const orgInput = () => ({
  name: 'Mi Tienda', email: 'ana@example.com', nit: '900123', phone: null, address: 'Calle 1',
  city: 'Cartagena', department: 'Bolívar', taxId: null,
  id: 'org-b', organizationId: 'org-b', userId: 'admin-b', isActive: false, isDeleted: true, slug: 'x',
});

test('onboarding: el usuario sin membresía crea su organización y queda como OWNER', async () => {
  reset({ userId: 'user-new' });
  const result = await createOrganization(orgInput(), 'shoe_store');
  assert.equal(result.status, 201);
  const org = state.writes.find((w) => w.model === 'organization');
  assert.equal(org.data.isActive, true);
  for (const key of ['id', 'organizationId', 'userId', 'isDeleted', 'slug']) assert.ok(!(key in org.data), `${key} no llega a Prisma`);
  const membership = state.writes.find((w) => w.model === 'membership');
  assert.deepEqual(
    { userId: membership.data.userId, organizationId: membership.data.organizationId, role: membership.data.role, status: membership.data.status },
    { userId: 'user-new', organizationId: 'org-new', role: 'OWNER', status: 'ACTIVE' },
  );
  // #75: the owner gets its own seller, named after the user.
  const ownSeller = state.writes.find((w) => w.model === 'seller');
  assert.deepEqual(
    { organizationId: ownSeller.data.organizationId, userId: ownSeller.data.userId, name: ownSeller.data.name },
    { organizationId: 'org-new', userId: 'user-new', name: 'Ana Creadora' },
  );
  // La organización nueva queda activa en las sesiones del usuario (#20).
  const session = state.writes.find((w) => w.model === 'session');
  assert.deepEqual(
    { where: session?.where, data: session?.data },
    { where: { userId: 'user-new' }, data: { activeOrganizationId: 'org-new' } },
  );
  // Catálogo inicial (categorías, métodos de pago, marcas, unidades) en la organización nueva.
  assert.deepEqual(state.catalog.map((c) => c.model), ['category', 'paymentMethod', 'brand', 'unitMeasure']);
  // Tipo de negocio (#14): se guarda junto con la organización, no con una acción pública.
  const businessType = state.writes.find((w) => w.model === 'systemConfig');
  assert.deepEqual(
    { organizationId: businessType?.data.organizationId, key: businessType?.data.key, value: businessType?.data.value },
    { organizationId: 'org-new', key: 'business_type', value: 'shoe_store' },
  );
  for (const { data } of state.catalog) assert.ok(data.length > 0 && data.every((row) => row.organizationId === 'org-new'));
});

test('onboarding: quien ya pertenece a una organización no crea otra (403)', async () => {
  reset({ userId: 'seller-a', hasMembership: true });
  const result = await createOrganization(orgInput(), null);
  assert.equal(result.status, 403);
  assert.deepEqual(state.writes, []);
});

test('onboarding: sin sesión (401) no se crea nada', async () => {
  reset(null);
  const result = await createOrganization(orgInput(), null);
  assert.equal(result.status, 401);
  assert.deepEqual(state.writes, []);
});

test('onboarding: envío simultáneo (ya tiene membresía dentro de la tx) → 409 sin escribir', async () => {
  reset({ userId: 'user-new' });
  state.memberInTx = true;
  const result = await createOrganization(orgInput(), null);
  assert.equal(result.status, 409);
  assert.deepEqual(state.writes, []);
});

test('onboarding: datos inválidos → 400', async () => {
  reset({ userId: 'user-new' });
  assert.equal((await createOrganization({ ...orgInput(), name: '' }, null)).status, 400);
  assert.equal((await createOrganization(orgInput(), 'casino')).status, 400);
  assert.deepEqual(state.writes, []);
});

test('onboarding: un tipo de negocio desconocido responde 400 sin crear nada; sin tipo, no guarda configuración', async () => {
  reset({ userId: 'user-new' });
  const invalid = await createOrganization(orgInput(), 'pharmacy');
  assert.equal(invalid.status, 400);
  assert.deepEqual(state.writes, []);

  reset({ userId: 'user-new' });
  const none = await createOrganization(orgInput(), null);
  assert.equal(none.status, 201);
  assert.equal(state.writes.some((w) => w.model === 'systemConfig'), false);
});

// CC-POS-24 — NIT único por negocio.
const NIT_MESSAGE = 'Ya existe un negocio registrado con ese NIT';

test('NIT: el servidor lo guarda normalizado y busca duplicados con esa forma', async () => {
  reset({ userId: 'user-new' });
  const result = await createOrganization({ ...orgInput(), nit: ' 900.123.456-7 ' }, null);
  assert.equal(result.status, 201);
  assert.equal(state.writes.find((w) => w.model === 'organization').data.nit, '900123456-7');
  assert.equal(state.nitLookups[0].where.nit, '900123456-7');
  assert.equal(state.nitLookups[0].where.isDeleted, false);
  assert.equal(state.nitLookups[0].where.deletedAt, null);
});

test('NIT: dos negocios con 900.123.456-7 y 900123456-7 → el segundo recibe 409', async () => {
  reset({ userId: 'user-new' });
  state.existingByNit = { id: 'org-first' };
  const result = await createOrganization({ ...orgInput(), nit: '900123456-7' }, null);
  assert.equal(result.status, 409);
  assert.equal(result.message, NIT_MESSAGE);
  assert.deepEqual(state.writes, []);
});

test('NIT: si el índice único gana la carrera (P2002) también responde 409 con el mensaje', async () => {
  const KnownError = globalThis.__PrismaKnownError;
  // The shape of Prisma 7 with the driver adapter (#239): index name or fields.
  const adapterMeta = (constraint) => ({ modelName: 'Organization', driverAdapterError: { cause: { constraint } } });
  for (const meta of [adapterMeta({ index: 'organizations_nit_key' }), adapterMeta({ fields: ['nit'] })]) {
    reset({ userId: 'user-new' });
    state.createError = new KnownError('Unique constraint failed', { code: 'P2002', meta });
    const result = await createOrganization({ ...orgInput(), nit: '900.123.456-7' }, null);
    assert.equal(result.status, 409);
    assert.equal(result.message, NIT_MESSAGE);
  }
});

test('NIT vacío: no busca duplicados y se guarda como null', async () => {
  reset({ userId: 'user-new' });
  const result = await createOrganization({ ...orgInput(), nit: '  ' }, null);
  assert.equal(result.status, 201);
  assert.equal(state.writes.find((w) => w.model === 'organization').data.nit, null);
  assert.deepEqual(state.nitLookups, []);
});
