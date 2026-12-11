import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from '../../../test/load-with-mocks.mjs';

// Onboarding (#11): solo el usuario con sesión y SIN membresía crea SU
// organización. La action pone la identidad de la sesión y valida; el alta es
// del núcleo (#357), probada contra PostgreSQL en pos-system-server
// (organizations.db.test.ts).
const state = { session: null, calls: [], failure: null };
globalThis.__orgTest = state;

const { createOrganization } = await loadWithMocks('src/actions/organization/organization.action.ts', {
  '@/lib/auth/actor': `
    export class ActorError extends Error { constructor(code) { super(code); this.code = code; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; } }
    export const requireOnboardingUser = async () => {
      const s = globalThis.__orgTest.session;
      if (!s) throw new ActorError('UNAUTHENTICATED');
      if (s.hasMembership) throw new ActorError('FORBIDDEN');
      return { userId: s.userId };
    };
    export const actorErrorResponse = (error) => error instanceof ActorError ? { status: error.status, message: error.message, data: null } : null;`,
  '@pos/core/organizations': `
    import { RuleError } from '@pos/core/errors';
    export const createOrganization = async (userId, input) => {
      const state = globalThis.__orgTest;
      state.calls.push({ userId, input });
      if (state.failure?.rule) throw new RuleError('CONFLICT', state.failure.rule);
      if (state.failure) throw new Error('boom');
      return { id: 'org-new', name: input.name };
    };`,
});

function reset(session, failure = null) {
  Object.assign(state, { session, calls: [], failure });
}

// Payload hostil: campos de tenancy/identidad que el servidor debe ignorar.
const orgInput = () => ({
  name: ' Mi Tienda ', email: 'ana@example.com', nit: '900.123.456-7', phone: null, address: 'Calle 1',
  city: 'Cartagena', department: 'Bolívar', taxId: null,
  id: 'org-b', organizationId: 'org-b', userId: 'admin-b', isActive: false, isDeleted: true, slug: 'x',
});

test('onboarding: crea con el usuario de la sesión y solo los datos del negocio', async () => {
  reset({ userId: 'user-new' });
  const result = await createOrganization(orgInput(), 'shoe_store');
  assert.deepEqual(result, {
    status: 201,
    message: 'Organización creada exitosamente',
    data: { id: 'org-new', name: 'Mi Tienda' },
  });
  assert.deepEqual(state.calls, [
    {
      userId: 'user-new',
      input: {
        name: 'Mi Tienda', email: 'ana@example.com', nit: '900.123.456-7', phone: null, address: 'Calle 1',
        city: 'Cartagena', department: 'Bolívar', taxId: null, businessType: 'shoe_store',
      },
    },
  ]);
});

test('onboarding: quien ya pertenece a una organización no crea otra (403)', async () => {
  reset({ userId: 'seller-a', hasMembership: true });
  const result = await createOrganization(orgInput(), null);
  assert.equal(result.status, 403);
  assert.deepEqual(state.calls, []);
});

test('onboarding: sin sesión (401) no se crea nada', async () => {
  reset(null);
  const result = await createOrganization(orgInput(), null);
  assert.equal(result.status, 401);
  assert.deepEqual(state.calls, []);
});

test('onboarding: datos inválidos → 400', async () => {
  reset({ userId: 'user-new' });
  assert.equal((await createOrganization({ ...orgInput(), name: '' }, null)).status, 400);
  assert.equal((await createOrganization(orgInput(), 'pharmacy')).status, 400);
  assert.deepEqual(state.calls, []);
});

test('onboarding: una regla del núcleo (NIT repetido) responde 409 con su mensaje', async () => {
  reset({ userId: 'user-new' }, { rule: 'Ya existe un negocio registrado con ese NIT' });
  const result = await createOrganization(orgInput(), 'shoe_store');
  assert.deepEqual(result, { status: 409, message: 'Ya existe un negocio registrado con ese NIT', data: null });
});

test('onboarding: un fallo inesperado responde 500 sin detalles', async (t) => {
  t.mock.method(console, 'error', () => {});
  reset({ userId: 'user-new' }, {});
  const result = await createOrganization(orgInput(), 'shoe_store');
  assert.deepEqual(result, { status: 500, message: 'Error interno del servidor', data: null });
});
