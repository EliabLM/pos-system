import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '@pos/api-client';
import { discardUploadedProductImage, uploadProductImageFile } from './upload-client';

const KEY = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b/products/0193a1b2-c3d4-7e5f-8a9b-ffffffffffff.webp';

function clientWith(reply: (request: Request) => Response) {
  const calls: Request[] = [];
  const api = createApiClient({
    baseUrl: 'https://pos.example.test',
    fetch: async (request) => {
      calls.push(request);
      return reply(request);
    },
  });
  return { api, calls };
}

const problem = (status: number, detail: string) =>
  new Response(JSON.stringify({ type: 'about:blank', title: detail, status, detail }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });

test('sube la foto por la API y devuelve el enlace que guarda el producto', async () => {
  const { api, calls } = clientWith(
    () => Response.json({ key: KEY, url: `https://api.example.test/api/v1/images/${KEY}` }, { status: 201 }),
  );

  const url = await uploadProductImageFile(new File([new Uint8Array([1, 2, 3])], 'foto.png', { type: 'image/png' }), api);

  assert.equal(url, `/api/images/${KEY}`);
  assert.equal(calls[0].method, 'POST');
  assert.equal(new URL(calls[0].url).pathname, '/api/v1/images');
  assert.match(calls[0].headers.get('content-type') ?? '', /^multipart\/form-data/);
});

test('si la API rechaza la subida, el aviso es el de la API', async () => {
  const { api } = clientWith(() => problem(403, 'Acción no autorizada'));

  await assert.rejects(
    uploadProductImageFile(new File([new Uint8Array([1])], 'foto.png', { type: 'image/png' }), api),
    { message: 'Acción no autorizada' },
  );
});

test('sin respuesta de la API, el aviso es el de siempre', async () => {
  const api = createApiClient({
    baseUrl: 'https://pos.example.test',
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });

  await assert.rejects(
    uploadProductImageFile(new File([new Uint8Array([1])], 'foto.png', { type: 'image/png' }), api),
    { message: 'No se pudo subir la imagen' },
  );
});

test('descartar pide a la API borrar la clave de la foto recién subida', async () => {
  const { api, calls } = clientWith(() => new Response(null, { status: 204 }));

  await discardUploadedProductImage(`/api/images/${KEY}`, api);

  assert.equal(calls[0].method, 'DELETE');
  assert.equal(new URL(calls[0].url).pathname, `/api/v1/images/${KEY}`);
});

test('descartar nunca lanza: una foto que no se pudo borrar no estorba al aviso del error', async () => {
  const { api, calls } = clientWith(() => problem(500, 'Error interno del servidor'));

  await discardUploadedProductImage(`/api/images/${KEY}`, api);
  await discardUploadedProductImage('https://otro.example/foto.png', api);

  assert.equal(calls.length, 1);
});
