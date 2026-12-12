# Un solo formato de error en la API, sin detalles de lo inesperado

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #243; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/http/` (`problem.ts`, `errorHandler.ts`), `packages/core/src/domain/errors.ts` y todas las rutas de `/api/v1`.

Las rutas de `/api/v1` responden sus errores como RFC 9457 (`application/problem+json`), para que un cliente los lea de una sola manera. Un error que ningún caso reconoce se guarda completo en el registro y al cliente solo se le dice que ocurrió un error inesperado: el mensaje original puede traer direcciones internas, consultas o datos de otros.

## Consecuencias

- `/api/auth` queda fuera: conserva el formato de Better Auth, que es el que entienden sus clientes. La excepción es el 409 de aceptar una invitación, que es un problema RFC 9457 con el `message` de Better Auth añadido ([0025](./0025-al-negocio-se-entra-por-invitacion.md)).
- `/mcp` responde con errores de JSON-RPC, y las páginas para conectar un asistente, con un aviso en HTML. En `/api/v1` la excepción es el 503 de `/ready`, que es `{ "status": "unavailable" }`.
- Un dato extra que la app necesita para actuar va como extensión del mismo formato (`errors` por campo en un 422, `shortages` por producto en el 409 de una venta sin stock), no en otro formato.
- Cuando una regla de negocio dice que no, el núcleo lanza `RuleError` con su clase y un mensaje en español para la persona, y cada entrada lo convierte en su respuesta: la API en un problema, las server actions en un `ActionResponse`. El estado de cada clase está en `RULE_ERROR_STATUS`; en la web, las acciones de organización y de asistentes lo usan tal cual, y las demás responden 400 en lugar de 422 (`ruleErrorResponse` en `transaction-errors.ts`; productos hace el mismo cambio por su cuenta). `UNAVAILABLE` (503) significa que la misma petición puede funcionar en un momento.
- Crear una venta sin stock suficiente también es un 400 en la web, no el 409 de la API, con la lista en `stockShortages` (#230). `createSaleForActor` atiende `InsufficientStockError` antes que `RuleError`, del que hereda.
