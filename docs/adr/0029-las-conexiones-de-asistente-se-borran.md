# Las conexiones de asistente se borran, no se marcan como revocadas

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #332, #335 y #336; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `assistant.ts`, `assistant-connections.ts` y `json-lists.ts` en `packages/core/src/adapters/auth/`.

Desconectar un asistente borra sus tokens y después el consentimiento. Marcarlos como revocados haría daño de más: si el asistente vuelve a usar un token de refresco revocado, Better Auth lo toma por un robo y borra todos los de esa persona con ese asistente, también los de otra organización.

## Qué es una conexión

- Es un consentimiento del proveedor OAuth de Better Auth, y su `referenceId` es la organización. Si el consentimiento no está, la conexión no existe, aunque quede un token vigente.
- Con varias organizaciones, la persona elige una al conectar. Elegirla cambia la organización activa de la sesión del navegador que abrió la página de la API, y de ahí la toma el consentimiento.
- Lo que corre antes de elegir usa `systemDb`. Cada llamada MCP ya tiene actor y usa el cliente con RLS.
- La lista de Asistentes conectados también usa `systemDb`, porque abarca todas las organizaciones de la persona. Toda consulta nueva ahí filtra por su `userId`: RLS no protege.

## Consecuencias

- El nombre de un asistente es el que él mismo dice. Se muestra junto al dominio de su `client_id`, que es de donde salen de verdad sus datos, también en la auditoría.
- El último uso se guarda como máximo una vez por minuto y conexión: no es la hora exacta.
- Better Auth escribe `null` en las listas que faltan, y Prisma no acepta un `null` simple en una columna `jsonb`. `withJsonListNulls` lo cambia por `Prisma.DbNull`. No se guarda `[]`: un cliente sin alcances recibe los del proveedor, y uno con la lista vacía no es lo mismo. Una lista nueva del proveedor se añade a `JSON_LISTS`.
