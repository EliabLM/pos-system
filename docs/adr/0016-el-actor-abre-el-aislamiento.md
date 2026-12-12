# La organización de cada consulta sale del actor

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #26, #45, #253 y #332; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `packages/core/src/application/`, `db.ts` y `tenant-db.ts` en `packages/core/src/adapters/prisma/`, y toda entrada que resuelve un actor.

PostgreSQL filtra cada fila por `app.tenant_id` (RLS, [aislamiento-bd.md](../deployment/aislamiento-bd.md)). Ese valor no lo pasa nadie como parámetro: `getActor()` lo deja en un `AsyncLocalStorage` y el cliente de Prisma lo lee en cada operación. La identidad sale solo de la sesión o del token, nunca de parámetros, de otras cabeceras ni del estado del cliente.

## Cuidados que el código no explica

- **`openTenantScope()` va antes del primer `await`.** `enterWith` solo alcanza a quien llama si corre de forma síncrona. Por eso el actor recibe las cabeceras como promesa: si la entrada las esperara antes, sus consultas quedarían sin organización y no verían filas.
- **Sin organización no hay filas.** Es lo que se quiere cuando algo falla. No se arregla usando `systemDb`.
- **`systemDb` ve todas las organizaciones.** Es para lo que corre antes de conocer la organización o la cruza. Los archivos que pueden usarlo están en `pos-system-client/test/system-db-guard.test.mjs`.
- **`SET LOCAL` vive en una transacción.** Una consulta suelta va en un lote con el ajuste. Una transacción interactiva lo fija una vez y corre sobre el cliente base: con el cliente extendido, cada consulta abriría su propio lote fuera de ella. Por eso `$transaction` está reemplazado y no acepta una lista de consultas.
- **`runAsTenant` espera dentro del alcance.** Una consulta de Prisma empieza cuando se espera. Si se devolviera sin `await`, correría sin organización.
- **El alcance se comparte por `globalThis`, el cliente de Prisma no.** Next empaqueta route handlers y server actions en capas, cada una con su copia de los módulos. Todas necesitan el mismo alcance. El cliente, en cambio, devuelve `Decimal` y errores que no pasan `instanceof` en otra capa; solo se comparte en desarrollo, para no abrir un pool en cada recarga.

## Quién es actor

- La organización activa de la sesión, o la membresía más antigua si no hay ninguna activa, con la membresía `ACTIVE`. Un usuario sin membresía no tiene rol: `requireOnboardingUser` es solo para crear la organización, y una membresía suspendida o en una organización desactivada también lo impide.
- `requireSessionUserId` no trae organización. Nunca autoriza datos de una.
- El actor de un asistente se arma con la persona y la organización del token, con exactamente esa organización. El rol y la tienda se leen de la membresía en cada llamada, así que un cambio aplica en la siguiente.
- El cierre forzado vuelve a leer que la persona siga siendo propietaria: el rol pudo cambiar desde que se resolvió el actor.
