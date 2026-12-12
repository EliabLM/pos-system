# Las pruebas de la web sin base cargan el módulo con dobles

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#436, spec #424).
> **Aplica a:** `pos-system-client/test/load-with-mocks.mjs`, `catalog-harness.mjs`, `prisma-sql-mock.mjs` y los `*-access.test.mjs` de `src/actions`.

Las pruebas `node --test` de la web no tienen base ni Next. `loadWithMocks` empaqueta el módulo con esbuild, reemplaza las importaciones que se le indican por código escrito en la prueba y deja el resto real.

## El contrato de una action

`catalog-harness.mjs` finge una base que solo tiene registros de la organización B, y `assertContract` exige lo mismo a cada action que se le pasa:

- sin sesión responde 401 y sin membresía 403, sin tocar la base;
- si es de administración, un administrador recibe 403 sin tocar la base;
- un propietario de A que pide datos de B recibe 404 o una lista vacía, sin escrituras, y toda consulta filtra por su organización.

En los ítems de venta, los pagos y los ítems de compra, el doble busca la organización en el filtro por su venta o su compra, no en el `organizationId` de la fila. El doble anota el SQL crudo con sus valores para comprobar lo mismo; `prisma-sql-mock.mjs` aplana los fragmentos para eso.

## Consecuencias

- El doble compara `id`, `name`, `storeId`, `userId` e `isDeleted`, y la organización. Fuera de eso solo mira el mínimo de stock de un `updateMany`; cualquier otro filtro lo deja pasar: una prueba que dependa de él tiene que comprobarlo en la consulta anotada o correr contra una base real ([0038](./0038-las-pruebas-de-la-api-usan-una-base-real.md)).
