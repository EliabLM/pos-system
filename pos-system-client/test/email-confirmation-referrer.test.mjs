import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

const { confirmEmail } = await loadWithMocks('src/lib/auth/email-confirmation.ts', {});

test('confirmar el correo: la llamada a la API no manda el enlace en el Referer (#811)', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    return new Response('{}', { status: 200 });
  });
  await confirmEmail('abc.def.ghi');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.referrerPolicy, 'no-referrer');
});
