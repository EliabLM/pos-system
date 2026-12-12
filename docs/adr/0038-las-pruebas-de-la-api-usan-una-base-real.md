# Las pruebas de la API usan una base real y el contrato publicado

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #242, #243, #332, #355, #357 y #359; escrita aquí en la limpieza de comentarios (#429, spec #424).
> **Aplica a:** `pos-system-server/src/test/`, los `*.db.test.ts` de `pos-system-server/src`, `pos-system-server/vitest.config.ts` y los `*.db.test.ts` de `pos-system-client/src/actions`.

Los `*.db.test.ts` corren la app contra un PostgreSQL descartable y migrado. La app se conecta como `pos_app`, con RLS, igual que en producción. Los datos de prueba se escriben como superusuario, con `DIRECT_URL`.

`assertDisposableDatabase` exige `NODE_ENV=test` y las dos bases en localhost antes de crear una cuenta o un negocio de prueba. Se comprueba al escribir y no al importar, porque `vitest list` también carga los archivos.

## Cuidados al escribir una prueba

- **Cada petición de inicio de sesión sale de su propia IP** (`nextIp()`), porque Better Auth limita los intentos por IP. Lo mismo hacen las altas de organización.
- **`assertMatchesContract` es más estricto que el contrato** en `/api/v1`: un campo sin documentar falla ([0035](./0035-una-ruta-se-define-una-vez-con-su-contrato.md)). En `/api/auth` no, porque el cuerpo es de Better Auth y el contrato describe solo lo que usa un cliente.
- **Una carrera que depende del orden se provoca con un bloqueo, no con una espera fija.** Una transacción de la prueba toma la fila, la prueba mira en `pg_stat_activity` que la petición ya está esperando, y entonces confirma. Si la petición se lanza dentro de esa transacción, su respuesta se devuelve **en un objeto** (`{ response }`): devolver la promesa sola haría que la transacción la esperara, y la petición espera a la transacción.
- **El asistente se prueba con el cliente oficial de MCP**, que habla HTTP: la API escucha en un puerto real. El navegador de esa prueba usa `node:http`, porque el `fetch` de Node manda siempre `sec-fetch-mode: cors` y el servidor de autorización le respondería JSON en lugar de redirigir.

## Las pruebas de base de la web

Corren con `pnpm test:db` en `pos-system-client`, con las mismas dos conexiones. Ampliado en la limpieza de comentarios (#433).

- **El código bajo prueba corre con el rol de la app.** A una función que recibe el cliente de Prisma se le pasa `appDb()`, o el `prisma` de la app dentro de `runAsTenant`. Con `ownerDb()` la prueba no probaría RLS; ese queda para sembrar, comprobar y limpiar. La excepción es `own-seller-backfill.db.test.ts`, que prueba el `INSERT` de una migración.
- **Una carrera que no se provoca con un bloqueo se repite varias rondas** (dos altas con el mismo código), porque en una sola las dos peticiones pueden no cruzarse.
- **Una espera que demuestra un límite tiene que superarlo.** La prueba de ajustes sobre un producto ocupado retiene el bloqueo más de los 5 segundos que Prisma da por defecto a una transacción. Con menos pasaría aunque la action perdiera su `TRANSACTION_OPTIONS`.

- **Sin Next no hay cabeceras.** `test/request-headers.ts` reemplaza `headers()` de `next/headers` y se importa antes que las actions: un módulo ES lee las exportaciones de `next/headers` una sola vez, al cargarlo. Ampliado en la limpieza de comentarios (#436).

## La paridad con la web

Las pruebas de reportes y del dashboard llaman también a las server actions reales de la web y comparan. Solo se reemplaza la sesión, porque ahí no hay Next. De ahí salen dos rarezas:

- `vitest.config.ts` resuelve `@/` hacia el código de la web. El código de la API no usa ese alias.
- Las actions se importan con una ruta variable, para que el typecheck de la API no compile la web. El comentario `@vite-ignore` de esas importaciones está en [#454](https://github.com/EliabLM/pos-system/issues/454).
