# La API tiene su propia cookie y solo confía en la app

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #242, #244 y #248; escrita aquí en la limpieza de comentarios (#429, spec #424).
> **Aplica a:** `pos-system-server/src/auth/auth.ts`, `pos-system-server/src/app.ts`, y `pos-system-app/src/features/session/session.ts`, que repite el prefijo de la cookie y el esquema.

La web y la API comparten la base de datos y el secreto de Better Auth, pero la cookie de la API lleva otro prefijo (`pos-api`). Así `/api/v1` acepta solo una sesión abierta en la propia API. Como las sesiones viven en la base, borrar una desde la web la cierra también aquí.

## Consecuencias

- El prefijo y el esquema `possystemapp://` están escritos en la API y en la app. **Se cambian juntos.**
- Una sesión de la API se audita con el canal de la app, porque solo la app inicia sesión aquí. La web tiene su propia entrada hasta que pase a la API ([0002](./0002-nucleo-unico-con-dos-entradas.md)). La excepción son las páginas para conectar un asistente, que inician sesión en la API desde un navegador ([0037](./0037-un-asistente-se-conecta-sin-registro-previo.md)): esa sesión también queda con el canal de la app.
- **La API no abre CORS a ningún origen, a propósito:** no envía `Access-Control-Allow-Origin`. Ningún navegador consume la API desde otro origen: la app es nativa y la documentación sale del mismo origen.
- Los orígenes de confianza son la URL de la API y el esquema de la app, más los de `BETTER_AUTH_TRUSTED_ORIGINS`, que Better Auth lee si está definida. Con `NODE_ENV=development`, el plugin de Expo agrega `exp://`, el de Expo Go. En producción no debe estar, y `production-origin.test.ts` lo comprueba.
- Better Auth no revisa el origen cuando corre en pruebas, y lee `NODE_ENV` al importarse. Por eso las dos pruebas de origen cambian esa variable antes de importar la app.
