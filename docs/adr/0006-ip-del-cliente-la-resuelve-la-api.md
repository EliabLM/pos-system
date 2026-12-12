# La IP del cliente la resuelve la API, no la cabecera que llega

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #244; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/http/clientIp.ts`, `trust proxy` en `pos-system-server/src/app.ts` y todo límite por IP de la API.

Better Auth limita los inicios de sesión con `x-real-ip`, y cualquier cliente puede enviar esa cabecera con el valor que quiera. La API la sobrescribe siempre con la IP que resuelve Express con `trust proxy` = 1 (el último salto de `x-forwarded-for`, el que añade Traefik), y la borra si no hay IP. Así el límite no depende de lo que mande el cliente ni de que el proxy limpie la cabecera.

## Consecuencias

- Un límite nuevo por IP lee `req.ip`, o `x-real-ip` después de ese middleware.
- `trust proxy` nunca es `true`: creería toda la cabecera que envía el cliente. Con otro salto delante de Traefik (un CDN) hay que cambiar el número. Detalle en [auth-better-auth.md](../deployment/auth-better-auth.md).
