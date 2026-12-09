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
- `getCookie` es para consumidores sin almacén de cookies, como la app móvil. En un navegador se omite.
- Después de cambiar el contrato: `pnpm --filter @pos/server contract:generate` y
  `pnpm -r --filter './packages/*' build`.
