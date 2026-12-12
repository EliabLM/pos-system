# La IP del cliente la resuelve la API, no la cabecera que llega

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #244; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/http/clientIp.ts`, `trust proxy` en `pos-system-server/src/app.ts`, `CLIENT_IP_HEADERS` en `packages/core/src/adapters/auth/options.ts` y todo límite de intentos. La entrada y el registro de la web: `login-form.tsx` y `register-form.tsx`.

Better Auth limita los inicios de sesión con `x-real-ip`, y cualquier cliente puede enviar esa cabecera con el valor que quiera. La API la sobrescribe siempre con la IP que resuelve Express con `trust proxy` = 1 (el último salto de `x-forwarded-for`, el que añade Traefik), y la borra si no hay IP. Así el límite no depende de lo que mande el cliente ni de que el proxy limpie la cabecera.

## Consecuencias

- Un límite nuevo por IP lee `req.ip`, o `x-real-ip` después de ese middleware.
- `trust proxy` nunca es `true`: creería toda la cabecera que envía el cliente. Con otro salto delante de Traefik (un CDN) hay que cambiar el número. Detalle en [auth-better-auth.md](../deployment/auth-better-auth.md).
- Better Auth solo acepta una cabecera con **una** IP. Una cadena (`a, b`) se descarta, y sin IP todos los clientes comparten un contador. En la web, `x-real-ip` la pone Traefik y `x-forwarded-for` es el respaldo.
- El límite de inicio de sesión está activo también fuera de producción. `AUTH_SIGN_IN_MAX_ATTEMPTS` es solo para las pruebas E2E, que entran muchas veces desde una IP. Sube también el del registro, que Better Auth deja en 3 cada 10 segundos y hacía fallar la suite al azar.
- Los contadores de Better Auth y los de `createWindowLimiter` (asistente, alta de organizaciones e imágenes) viven en la memoria del proceso: cada proceso cuenta los suyos.

## La web entra desde el navegador

Ampliado en la limpieza de comentarios (#432, spec #424).

Los formularios de entrada y de registro de la web llaman a `/api/auth` desde el navegador, con `authClient`. El límite de intentos de Better Auth se aplica a las peticiones HTTP: una server action que llamara a `auth.api` se lo saltaría.
