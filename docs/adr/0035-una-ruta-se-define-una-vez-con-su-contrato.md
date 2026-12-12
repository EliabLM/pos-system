# Una ruta se define una vez y de ahí sale su contrato

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #243; escrita aquí en la limpieza de comentarios (#429, spec #424).
> **Aplica a:** `pos-system-server/src/contract/`, todo `*.route.ts` de `pos-system-server/src` y `packages/dto-types/`.

`defineRoute()` describe una ruta de `/api/v1`: entrada, respuestas, acceso y errores. Con esa definición se monta en Express y se escribe en el contrato OpenAPI, así que el método y el camino son los mismos en los dos. De ese contrato salen los tipos de `@pos/dto-types`.

**Declarar no valida.** `createContractRouter` usa solo el método, el camino y `access`, y con `access` solo agrega `Cache-Control: no-store`. El límite (`unlimited`) lo aplica `createApp`. La entrada la revisa el handler, y si se olvida, la ruta acepta cualquier cosa aunque el contrato diga otra:

- `params`, `query`, `paginated` y `body` se leen con `validate()`, que responde 422. La excepción es `GET /images/{key}`, que revisa la clave por su cuenta y responde 404.
- `access: 'session'` no exige la sesión: el 401 sale cuando el handler llama a `requireActor()`, o a `requireOnboardingUser()` al crear la organización, cuando todavía no hay actor.
- `idempotent` no exige la clave: se lee con `idempotencyKeyOf()` y la escritura va dentro de `runIdempotent()` ([0003](./0003-idempotencia-de-las-escrituras.md)).
- Un archivo (`upload`) lo lee el propio handler.

Una ruta nueva se agrega en `contract/routes.ts`, nunca directamente en Express: `routes.test.ts` lee las rutas reales y falla si una no está en el contrato. Fuera de esa definición quedan Better Auth, el contrato y su documentación, y MCP y OAuth, que son protocolos propios. El asistente se explica en la descripción del contrato, con la lista real de sus herramientas.

## Qué agrega el contrato solo

Los errores 401, 403, 404, 422, 429 y 500 salen de la definición: si pide sesión, si tiene parámetros o cuerpo, si tiene límite. La ruta declara en `problems` solo los de sus reglas, como un 409.

## Cuidados

- **Cada esquema tiene un nombre único.** El registro guarda uno por nombre, y un segundo reemplazaría al primero en el contrato y en los tipos sin avisar. `buildOpenApi` falla si dos rutas publican definiciones distintas con el mismo nombre. También falla si una ruta tiene parámetros en el camino y no los documenta.
- **Dentro de `v1` una respuesta puede ganar campos.** Por eso el contrato no publica `additionalProperties: false`: quien la lee no debe rechazar los nuevos. En las pruebas es al revés, `assertMatchesContract` cierra los esquemas para que ningún campo salga sin documentar.
- **Los cuerpos JSON rechazan un campo desconocido** con 422 (`strictObject`), aunque el contrato publicado no lo diga por la regla anterior. Así se rechaza, por ejemplo, cambiar la tienda de una caja o enviar el total de una compra.
- **El núcleo puede devolver más de lo que se publica.** Un proveedor trae también sus últimas compras, que usa la web. Esa ruta arma su respuesta campo por campo.
- **El handler de una ruta con sesión resuelve el actor en su primer `await`** (al crear la organización, la persona), y `createContractRouter` lo llama sin esperar nada antes ([0016](./0016-el-actor-abre-el-aislamiento.md)).
- **El orden de las rutas cuenta.** `/pending-sales/count` va antes de `/pending-sales/:id`, que tomaría `count` por un id.
- **`/api/auth` se describe a mano** (`contract/auth.ts`), porque esas rutas las sirve Better Auth. Está solo lo que usa un cliente, y `me.db.test.ts` compara las respuestas reales con esa descripción.

## La documentación

`/api/v1/docs` carga Scalar desde su CDN para no llevar 4,7 MB en la imagen de la API. Va con la versión y su huella (`integrity`) fijas, que **se cambian juntas**. La huella se calcula con `curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A`. Esa página tiene su propia política de contenido: es la única que ejecuta un script de fuera, y solo puede llamar a esta API.
