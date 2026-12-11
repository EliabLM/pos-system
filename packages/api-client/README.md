# @pos/api-client

Cliente de `pos-system-server` para la web y la app móvil. Las rutas, los parámetros y las respuestas
salen del contrato OpenAPI (tipos de `@pos/dto-types`, con `openapi-fetch`): no hay llamadas escritas a mano.

```ts
import { createApiClient, unwrap } from '@pos/api-client';

// baseUrl es el origen de la API, sin /api/v1: las rutas ya lo llevan.
const api = createApiClient({ baseUrl: 'https://api.posagil.com', getCookie: () => authClient.getCookie() });

const me = await unwrap(api.GET('/api/v1/me'));
```

- `unwrap()` devuelve los datos o lanza `ApiClientError` (`status` y `problem`, RFC 9457). Los errores de
  `/api/auth` y los de un proxy llegan con la misma forma, así que se manejan en un solo lugar.
- Una escritura lleva `Idempotency-Key` (ADR 0003): crea la clave con `newIdempotencyKey()` al empezar el
  intento y envía la misma en cada reintento (`params: { header: { 'Idempotency-Key': key } }`).
- Excepciones sin esa clave (ADR 0003): subir una imagen y las escrituras de productos, catálogos y
  configuración del negocio.
- `getCookie` es para consumidores sin almacén de cookies, como la app móvil. En un navegador se omite.
- Después de cambiar el contrato: `pnpm --filter @pos/server contract:generate` y
  `pnpm -r --filter './packages/*' build`.

## Subir la imagen de un producto

`uploadImage(api, archivo, nombre?)` llama a `POST /api/v1/images` (solo el propietario) y devuelve
`{ key, url }`. La subida no asocia nada: la `key` va en `imageKey` al crear o editar el producto.

```ts
import { ApiClientError, unwrap, uploadImage } from '@pos/api-client';

// Navegador o Node: un Blob o un File. El nombre es el tercer argumento.
const { key } = await uploadImage(api, file, 'foto.jpg');
await unwrap(api.PATCH('/api/v1/products/{id}', { params: { path: { id } }, body: { imageKey: key } }));

// React Native (cámara o galería): su FormData lee `{ uri, name, type }`; el nombre va ahí.
await uploadImage(api, { uri: asset.uri, name: 'foto.jpg', type: 'image/jpeg' });
```

**Multipart.** Es la única ruta que no manda JSON: el cuerpo es un `FormData` con un solo campo, `file`.
`uploadImage()` lo arma; no hay que poner `Content-Type` (el runtime añade el límite del multipart). El contrato
OpenAPI tipa el campo como `string` binario, así que llamar a `api.POST('/api/v1/images', …)` a mano obliga a
forzar el tipo: usa la función.

La imagen puede ser JPG, PNG o WebP, de 5 MB (`MAX_IMAGE_UPLOAD_MB` en el servidor) y 24 megapíxeles como
máximo. Los rechazos llegan como `ApiClientError`:

| `status` | Motivo |
|----------|--------|
| 401, 403 | Sin sesión, o no es el propietario |
| 413 | El archivo supera el límite de tamaño |
| 415 | No es JPG, PNG ni WebP |
| 422 | Más de 24 megapíxeles, o no se puede procesar |
| 429 | Más de 60 subidas por hora en la organización (la respuesta trae `Retry-After`) |
| 503 | El servidor no tiene almacenamiento de imágenes |

Si la respuesta no llega, volver a subir es seguro: crea otra clave. La imagen que quedó sin producto no se
borra sola: la quita el [barrido de imágenes](../../docs/deployment/imagenes-producto.md#barrido-de-imágenes-sin-producto-ops),
que Ops corre a mano.
