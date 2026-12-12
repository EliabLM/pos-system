# Un solo formato de error en la API, sin detalles de lo inesperado

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #243; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/http/` (`problem.ts`, `errorHandler.ts`) y todas las rutas de `/api/v1`.

La API responde todos sus errores como RFC 9457 (`application/problem+json`), para que un cliente los lea de una sola manera. Un error que ningún caso reconoce se guarda completo en el registro y al cliente solo se le dice que ocurrió un error inesperado: el mensaje original puede traer direcciones internas, consultas o datos de otros.

## Consecuencias

- `/api/auth` queda fuera: conserva el formato de Better Auth, que es el que entienden sus clientes.
- Un dato extra que la app necesita para actuar va como extensión del mismo formato (`errors` por campo en un 422, `shortages` por producto en el 409 de una venta sin stock), no en otro formato.
