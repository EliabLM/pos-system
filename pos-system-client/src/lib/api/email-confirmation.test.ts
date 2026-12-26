import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClientError, createApiClient } from '@pos/api-client';
import { fetchEmailConfirmation, resendEmailConfirmation, retryTimeText } from './email-confirmation';

const status = { email: 'andres.gomez@ejemplo.com', verified: false, sent: true, available: true, needsConfirmation: true };

function apiAnswering(code: number, body: unknown, headers: Record<string, string> = {}) {
  return createApiClient({
    baseUrl: 'http://api.internal',
    fetch: async () =>
      new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json', ...headers } }),
  });
}

const problem = (code: number, detail = 'd') => ({ type: 'x', title: 't', status: code, detail });

test('consultar trae el estado de la confirmación tal como lo dice la API', async () => {
  assert.deepEqual(await fetchEmailConfirmation(apiAnswering(200, status)), status);
});

test('reenviar devuelve el estado cuando el enlace salió', async () => {
  assert.deepEqual(await resendEmailConfirmation(apiAnswering(200, status)), { kind: 'sent', status });
});

test('pasado el límite, reenviar trae los segundos que dice Retry-After', async () => {
  const api = apiAnswering(429, problem(429), { 'retry-after': '2400' });
  assert.deepEqual(await resendEmailConfirmation(api), { kind: 'limit', retryAfterSeconds: 2400 });
});

test('un 429 sin Retry-After legible sigue siendo el límite, sin hora', async () => {
  assert.deepEqual(await resendEmailConfirmation(apiAnswering(429, problem(429))), { kind: 'limit', retryAfterSeconds: null });
  assert.deepEqual(await resendEmailConfirmation(apiAnswering(429, problem(429), { 'retry-after': 'pronto' })), {
    kind: 'limit',
    retryAfterSeconds: null,
  });
});

test('los demás fallos se lanzan con el mensaje de la API', async () => {
  const error = await resendEmailConfirmation(apiAnswering(503, problem(503, 'Los correos de POS no están activos todavía'))).catch(
    (caught: unknown) => caught,
  );
  assert.ok(error instanceof ApiClientError);
  assert.equal(error.status, 503);
  assert.equal(error.message, 'Los correos de POS no están activos todavía');
});

test('la hora para volver a pedir es la de Colombia, en 12 horas', () => {
  const now = new Date('2027-01-12T20:00:00Z');
  assert.equal(retryTimeText(2400, now), '3:40 p. m.');
  assert.equal(retryTimeText(3600, new Date('2027-01-12T13:25:00Z')), '9:25 a. m.');
  assert.equal(retryTimeText(60, new Date('2027-01-12T05:00:00Z')), '12:01 a. m.');
});
