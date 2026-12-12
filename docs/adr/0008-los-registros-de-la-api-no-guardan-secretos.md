# Los registros de la API no guardan secretos

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #242 y #356; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/http/logUrl.ts` y la configuración de `pino-http` en `pos-system-server/src/app.ts`.

Cada petición queda en el registro, y quien lo lee no debe poder entrar como otra persona. Las credenciales (`cookie`, `authorization` y `set-cookie`) salen como `[Redacted]`. También se oculta el id de una invitación en la URL: no hay servicio de correo, el propietario comparte un enlace que lleva ese id, así que el id es el secreto.

## Consecuencias

- Una ruta nueva con un secreto en la URL se añade a `SECRET_SEGMENT`. Los ids normales se siguen viendo: sirven para investigar un problema.
