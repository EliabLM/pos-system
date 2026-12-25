import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClientError, createApiClient } from '@pos/api-client';
import { apiErrorMessage, saveErrorMessage } from './errors';
import { IdempotencyKeys } from './idempotency';
import { fetchCurrentUser, userFromMe, waitForCurrentUser } from './current-user';

const ME = {
  user: { id: 'u-1', name: 'Dueña Inventada', email: 'duena@pos.test' },
  organization: { id: 'o-1', name: 'Negocio Inventado' },
  role: 'ADMIN' as const,
  store: { id: 's-1', name: 'Tienda Centro' },
  features: { paymentReceipts: false },
};

const problem = (status: number, detail: string) =>
  new ApiClientError({ type: 'urn:pos-agil:problem:x', title: detail, status, detail });

test('el aviso de un error de la API es su detalle en español (RFC 9457), como el mensaje de las actions', () => {
  assert.equal(apiErrorMessage(problem(409, 'Ya existe una categoría con ese nombre')), 'Ya existe una categoría con ese nombre');
  assert.equal(apiErrorMessage(problem(403, 'Acción no autorizada')), 'Acción no autorizada');
});

test('un fallo que no es de la API da el aviso genérico de hoy', () => {
  assert.equal(apiErrorMessage(new TypeError('Failed to fetch')), 'Ha ocurrido un error inesperado, intente nuevamente o consulte con soporte.');
  assert.equal(apiErrorMessage(undefined), 'Ha ocurrido un error inesperado, intente nuevamente o consulte con soporte.');
});

test('al guardar, el aviso es el motivo de la API cuando lo da', () => {
  assert.equal(
    saveErrorMessage(problem(409, 'Ya existe un cliente con ese documento'), 'Ha ocurrido un error creando el cliente'),
    'Ya existe un cliente con ese documento'
  );
});

test('al guardar, el aviso de un error interno de la API es el que ella redacta', () => {
  assert.equal(saveErrorMessage(problem(500, 'Ocurrió un error inesperado'), 'Ha ocurrido un error creando la marca'), 'Ocurrió un error inesperado');
});

test('al guardar, un mensaje en español de un Error propio de la app se muestra', () => {
  assert.equal(saveErrorMessage(new Error('Usuario no tiene organización asignada'), 'Ha ocurrido un error creando la marca'), 'Usuario no tiene organización asignada');
});

test('al guardar sin motivo de la API sale el texto de crear o el de actualizar', () => {
  assert.equal(saveErrorMessage(problem(400, '   '), 'Ha ocurrido un error creando el cliente'), 'Ha ocurrido un error creando el cliente');
  assert.equal(saveErrorMessage(problem(400, ''), 'Ha ocurrido un error actualizando el cliente'), 'Ha ocurrido un error actualizando el cliente');
});

test('al guardar, un error de red nunca muestra su detalle técnico', () => {
  const fallback = 'Ha ocurrido un error actualizando la marca';
  assert.equal(saveErrorMessage(new TypeError('Failed to fetch'), fallback), fallback);
  assert.equal(saveErrorMessage(new DOMException('The operation was aborted', 'AbortError'), fallback), fallback);
  assert.equal(saveErrorMessage(undefined, fallback), fallback);
  assert.equal(saveErrorMessage(problem(500, ''), fallback), fallback);
});

test('la clave de idempotencia se repite al reintentar lo mismo y cambia con otra operación o tras el éxito', () => {
  const keys = new IdempotencyKeys();
  const first = keys.keyFor({ amount: 1000 });

  assert.equal(keys.keyFor({ amount: 1000 }), first, 'un reintento de lo mismo reusa la clave');
  const other = keys.keyFor({ amount: 2000 });
  assert.notEqual(other, first);
  keys.settle();
  assert.notEqual(keys.keyFor({ amount: 2000 }), other, 'tras el éxito, la siguiente operación es otra');
  assert.match(first, /^[0-9a-f-]{36}$/);
});

test('el usuario de la sesión sale de /me', () => {
  assert.deepEqual(userFromMe(ME), {
    id: 'u-1',
    name: 'Dueña Inventada',
    email: 'duena@pos.test',
    role: 'ADMIN',
    organizationId: 'o-1',
    storeId: 's-1',
    organization: { id: 'o-1', name: 'Negocio Inventado' },
    store: { id: 's-1', name: 'Tienda Centro' },
    paymentReceipts: false,
  });
  assert.equal(userFromMe({ ...ME, role: 'OWNER', store: null }).storeId, null);
  assert.equal(userFromMe({ ...ME, role: 'OWNER', features: { paymentReceipts: true } }).paymentReceipts, true);
});

function apiAnswering(status: number, body: unknown) {
  const calls: Request[] = [];
  const api = createApiClient({
    baseUrl: 'https://pos.example.test',
    fetch: async (request) => {
      calls.push(request);
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
  return { api, calls };
}

test('fetchCurrentUser: 200 trae el usuario; 401 es sin sesión; 403 es sin organización', async () => {
  const ok = apiAnswering(200, ME);
  assert.deepEqual(await fetchCurrentUser(ok.api), { status: 'ok', user: userFromMe(ME) });
  assert.equal(new URL(ok.calls[0].url).pathname, '/api/v1/me');

  const anonymous = apiAnswering(401, { type: 'x', title: 'No autenticado', status: 401, detail: 'No autenticado' });
  assert.deepEqual(await fetchCurrentUser(anonymous.api), { status: 'unauthenticated' });

  const forbidden = apiAnswering(403, { type: 'x', title: 'Acción no autorizada', status: 403, detail: 'Acción no autorizada' });
  assert.deepEqual(await fetchCurrentUser(forbidden.api), { status: 'no-organization' });
});

test('fetchCurrentUser: otro error de la API se lanza para que la pantalla avise', async () => {
  const broken = apiAnswering(500, { type: 'x', title: 'Error', status: 500, detail: 'Error interno del servidor' });
  await assert.rejects(fetchCurrentUser(broken.api), ApiClientError);
});

test('un 429 en /me no es una sesión perdida: se avisa y se reintenta hasta que responde', async () => {
  const answers = [429, 429, 200];
  const api = createApiClient({
    baseUrl: 'https://pos.example.test',
    fetch: async () => {
      const status = answers.shift() ?? 200;
      const body = status === 200 ? ME : { type: 'x', title: 'Espera', status, detail: 'Espera un momento antes de volver a intentar' };
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
  const waits: number[] = [];
  let notices = 0;

  const current = await waitForCurrentUser(api, {
    sleep: async (ms) => void waits.push(ms),
    onBusy: () => void notices++,
    delays: [10, 20, 30],
  });

  assert.deepEqual(current, { status: 'ok', user: userFromMe(ME) });
  assert.deepEqual(waits, [10, 20]);
  assert.equal(notices, 2);
});

test('si el 429 no cede tras los reintentos la pantalla recibe busy, no unauthenticated', async () => {
  const api = apiAnswering(429, { type: 'x', title: 'Espera', status: 429, detail: 'Espera' }).api;
  const current = await waitForCurrentUser(api, { sleep: async () => undefined, delays: [1, 1] });
  assert.deepEqual(current, { status: 'busy' });
});
