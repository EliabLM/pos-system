import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '@pos/api-client';
import { fetchAccess, landingFor, type Access } from './access';

function apiAnswering(status: number, body: unknown) {
  return createApiClient({
    baseUrl: 'http://api.internal',
    fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  });
}

const problem = (status: number) => ({ type: 'x', title: 't', status, detail: 'd' });

test('el acceso sale de /me/access y un 401 es sin sesión', async () => {
  assert.deepEqual(await fetchAccess(apiAnswering(200, { state: 'member', role: 'OWNER' })), { kind: 'member', role: 'OWNER' });
  assert.deepEqual(await fetchAccess(apiAnswering(200, { state: 'onboarding' })), { kind: 'onboarding' });
  assert.deepEqual(
    await fetchAccess(apiAnswering(200, { state: 'blocked', reason: 'membresia-suspendida' })),
    { kind: 'blocked', reason: 'membresia-suspendida' },
  );
  assert.deepEqual(await fetchAccess(apiAnswering(401, problem(401))), { kind: 'unauthenticated' });
});

test('un 429 no es una sesión perdida: la web espera y reintenta', async () => {
  const access = await fetchAccess(apiAnswering(429, problem(429)));
  assert.deepEqual(access, { kind: 'busy' });
  assert.equal(landingFor(access), null);
});

test('otro fallo de la API se lanza y no manda a iniciar sesión', async () => {
  await assert.rejects(fetchAccess(apiAnswering(500, problem(500))));
});

test('cada acceso lleva a su pantalla de hoy', () => {
  const cases: [Access, string | null][] = [
    [{ kind: 'member', role: 'ADMIN' }, '/dashboard'],
    [{ kind: 'onboarding' }, '/onboarding'],
    [{ kind: 'blocked', reason: 'organizacion-desactivada' }, '/auth/login?motivo=organizacion-desactivada'],
    [{ kind: 'unauthenticated' }, '/auth/login'],
  ];
  for (const [access, path] of cases) assert.equal(landingFor(access), path);
});
