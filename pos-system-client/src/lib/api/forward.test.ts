import test from 'node:test';
import assert from 'node:assert/strict';
import { apiInternalUrl, assertApiEnv, clientIpOf, forwardToApi } from './forward';

const API = 'http://server:3001';

function recorder(reply: () => Response = () => new Response(null, { status: 204 })) {
  const calls: Request[] = [];
  const fetch = async (input: Request) => {
    calls.push(input);
    return reply();
  };
  return { calls, fetch };
}

test('reenvía a la API el método, la ruta, la consulta, el cuerpo, la cookie y el origen', async () => {
  const { calls, fetch } = recorder();
  const body = JSON.stringify({ email: 'propietario@pos.test', password: 'clave-inventada-1' });

  await forwardToApi(
    new Request('https://pos.example.test/api/auth/sign-in/email?x=1', {
      method: 'POST',
      headers: {
        cookie: 'pos-api.session_token=valor-inventado',
        origin: 'https://pos.example.test',
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.7',
      },
      body,
    }),
    { apiUrl: API, fetch },
  );

  const [sent] = calls;
  assert.equal(sent.method, 'POST');
  assert.equal(sent.url, 'http://server:3001/api/auth/sign-in/email?x=1');
  assert.equal(await sent.text(), body);
  assert.equal(sent.headers.get('cookie'), 'pos-api.session_token=valor-inventado');
  assert.equal(sent.headers.get('origin'), 'https://pos.example.test');
  assert.equal(sent.redirect, 'manual');
});

test('la IP real es el último salto de X-Forwarded-For: lo que agregue el cliente no cuenta', async () => {
  const { calls, fetch } = recorder();

  await forwardToApi(
    new Request('https://pos.example.test/api/v1/me', {
      headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.7', 'x-real-ip': '198.51.100.2' },
    }),
    { apiUrl: API, fetch },
  );

  assert.equal(calls[0].headers.get('x-forwarded-for'), '203.0.113.7');
  assert.equal(calls[0].headers.get('x-real-ip'), null);
  assert.equal(calls[0].headers.get('host'), null);
});

test('los enlaces de fotos guardados como /api/images llegan a las imágenes de la API', async () => {
  const { calls, fetch } = recorder();
  const key = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b/products/0193a1b2-c3d4-7e5f-8a9b-ffffffffffff.webp';

  await forwardToApi(
    new Request(`https://pos.example.test/api/images/${key}`, { headers: { 'if-none-match': '"abc"' } }),
    { apiUrl: API, fetch },
  );
  await forwardToApi(new Request('https://pos.example.test/api/images-otra/x'), { apiUrl: API, fetch });

  assert.equal(calls[0].url, `http://server:3001/api/v1/images/${key}`);
  assert.equal(calls[0].headers.get('if-none-match'), '"abc"');
  assert.equal(calls[1].url, 'http://server:3001/api/images-otra/x');
});

test('el cuerpo va con su Content-Length: la API lo exige en las subidas de fotos', async () => {
  const { calls, fetch } = recorder();
  const form = new FormData();
  form.append('file', new File([new Uint8Array(100)], 'foto.png', { type: 'image/png' }));
  const encoded = new Response(form);
  const body = await encoded.arrayBuffer();

  await forwardToApi(
    new Request('https://pos.example.test/api/v1/images', {
      method: 'POST',
      headers: { 'content-type': encoded.headers.get('content-type') ?? '' },
      body,
    }),
    { apiUrl: API, fetch },
  );
  await forwardToApi(new Request('https://pos.example.test/api/v1/me'), { apiUrl: API, fetch });

  assert.equal(calls[0].headers.get('content-length'), String(body.byteLength));
  assert.equal(calls[1].headers.get('content-length'), null);
});

test('sin X-Forwarded-For no inventa una IP', () => {
  assert.equal(clientIpOf(new Headers()), null);
  assert.equal(clientIpOf(new Headers({ 'x-forwarded-for': ' 203.0.113.7 ' })), '203.0.113.7');
});

test('devuelve el estado, el cuerpo y todas las cookies de la API, sin seguir redirecciones', async () => {
  const headers = new Headers({ 'content-type': 'application/json', 'content-encoding': 'gzip' });
  headers.append('set-cookie', 'pos-api.session_token=a; Path=/; HttpOnly');
  headers.append('set-cookie', 'pos-api.session_data=b; Path=/; HttpOnly');
  const { fetch } = recorder(() => new Response('{"ok":true}', { status: 200, headers }));

  const res = await forwardToApi(new Request('https://pos.example.test/api/auth/get-session'), { apiUrl: API, fetch });

  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"ok":true}');
  assert.deepEqual(res.headers.getSetCookie(), [
    'pos-api.session_token=a; Path=/; HttpOnly',
    'pos-api.session_data=b; Path=/; HttpOnly',
  ]);
  assert.equal(res.headers.get('content-encoding'), null);
});

test('si la API no responde, contesta 502 en formato RFC 9457 y en español', async () => {
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };

  const res = await forwardToApi(new Request('https://pos.example.test/api/v1/me'), { apiUrl: API, fetch });

  assert.equal(res.status, 502);
  assert.match(res.headers.get('content-type') ?? '', /^application\/problem\+json/);
  assert.deepEqual(await res.json(), {
    type: 'about:blank',
    title: 'Servidor no disponible',
    status: 502,
    detail: 'No se pudo conectar con el servidor. Por favor intente nuevamente',
  });
});

test('sin la dirección de la API, contesta 503 y no llama a nadie', async () => {
  const { calls, fetch } = recorder();

  const res = await forwardToApi(new Request('https://pos.example.test/api/v1/me'), { apiUrl: null, fetch });

  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
});

test('la dirección de la API es obligatoria en producción; en desarrollo hay una por defecto', () => {
  assert.equal(apiInternalUrl({ NODE_ENV: 'production', API_INTERNAL_URL: 'http://server:3001' }), 'http://server:3001');
  assert.equal(apiInternalUrl({ NODE_ENV: 'production' }), null);
  assert.equal(apiInternalUrl({ NODE_ENV: 'development' }), 'http://127.0.0.1:3001');
});

test('la web no arranca en producción sin la dirección de la API; el build no la necesita', () => {
  assert.throws(() => assertApiEnv({ NODE_ENV: 'production' }), /API_INTERNAL_URL es obligatoria en producción/);
  assert.doesNotThrow(() => assertApiEnv({ NODE_ENV: 'production', API_INTERNAL_URL: 'http://server:3001' }));
  assert.doesNotThrow(() => assertApiEnv({ NODE_ENV: 'production', NEXT_PHASE: 'phase-production-build' }));
  assert.doesNotThrow(() => assertApiEnv({ NODE_ENV: 'development' }));
});
