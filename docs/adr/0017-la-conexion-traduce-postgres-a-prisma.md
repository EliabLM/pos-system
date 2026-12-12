# La conexión del núcleo traduce entre PostgreSQL y Prisma

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #239; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `pg-pool-config.ts`, `prisma-client.ts`, `violated-constraint.ts` y `unique-violation.ts` en `packages/core/src/adapters/prisma/`, y `pos-system-server/prisma.config.ts`.

Prisma 7 se conecta con `node-postgres`, que no entiende los parámetros de conexión de Prisma ni tiene sus mismos valores por defecto. Todo cliente se crea con `createPrismaClient()` (la app, el seed, los scripts y las pruebas), que los ajusta en un solo lugar:

- **La sesión va en UTC** (`-c TimeZone=UTC`). El adaptador envía y lee las fechas sin zona; con otra zona en la sesión, todos los `timestamptz` se correrían.
- **Esperar una conexión tiene un límite** (`pool_timeout`, 10 segundos). `node-postgres` espera para siempre.
- `connection_limit`, `pool_timeout` y `schema` se leen de la URL y se traducen. Sin `connection_limit` el pool es de 10.
- `allowExitOnIdle` deja terminar un script o una prueba con conexiones inactivas.

## Consecuencias

- El índice o las columnas de un `P2002` o `P2003` vienen dentro del error del adaptador, no en `meta.target` ni `field_name`. Se leen con `violatedConstraint()`.
- El rechazo de un trigger sobre un turno en cierre se reconoce por su texto (`isShiftInClosingError`). Cambiar ese mensaje en una migración obliga a cambiar `SHIFT_IN_CLOSING_MESSAGE`.
- Los comandos de Prisma leen `pos-system-server/prisma.config.ts` (#429). Prisma 7 ya no carga el `.env`, así que lo hace ese archivo, y las variables que ya están definidas ganan. Las migraciones usan `DIRECT_URL`, sin pooler, si está definida. Sin ninguna URL la configuración sigue siendo válida, porque `prisma generate` no necesita base. `SHADOW_DATABASE_URL` es solo para `migrate diff` y `migrate dev`.
