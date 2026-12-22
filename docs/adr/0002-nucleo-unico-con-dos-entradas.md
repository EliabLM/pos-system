# Núcleo único con dos entradas (Express, y las server actions hasta #680) y borrado de las actions al final

> **Fecha:** 2026-12-08 · **Estado:** Aceptada. En marcha desde el spec #238: la API ya funciona sobre el núcleo; falta que la web pase a usarla y borrar las actions.
> **Aplica a:** todo el repo: las reglas de negocio van en `packages/core`, y `pos-system-server` es su única entrada; la web y la app hablan con la API.

## Contexto

Al tomar la decisión, toda la lógica de negocio vivía en las server actions de `pos-system-client`, que solo sirven a la web, y `pos-system-server` solo respondía health. Además de la web, POS iba a tener dos consumidores: una app móvil (Expo) y un agente asistente conectado por MCP. Los tres necesitan las mismas reglas de venta, caja, inventario, permisos y aislamiento por organización, y la web tiene que seguir vendiendo mientras se construye la API.

## Decisión

- La lógica pasa a un núcleo único, `packages/core`, con Clean Architecture: dominio, casos de uso y adaptadores (Prisma con aislamiento por organización y Better Auth).
- Express (`pos-system-server`) y las server actions son dos entradas que llaman al mismo núcleo. Ninguna regla de negocio se escribe en una entrada ni se duplica. Una escritura de la web todavía no ha pasado al núcleo: los clientes ([0031](./0031-los-valores-unicos-los-decide-el-indice.md)). La edición de una venta (`updateSale`) se borró (#665).
- `pos-system-server` es la capa HTTP de la API REST (`/api/v1`) y conserva el schema, las migraciones y la imagen `migrate`.
- Las server actions se borraron al final, cuando la API estuvo completa, integrada con la app móvil y la web pasó a usarla (#666, #680). La web no tiene `'use server'`, ni Prisma de servidor, ni `DATABASE_URL`, `DIRECT_URL`, `S3_*` ni `UPLOADS_DIR`; de `@pos/core` solo importa tipos, enums y funciones puras, y su imagen no genera Prisma. La prueba guardián de la web ([0057](./0057-las-pruebas-guardian-leen-el-codigo-de-la-web.md)) lo impide.

## Opciones consideradas

- **Dos copias de la lógica** (reescribirla en Express y dejar la de las actions hasta migrar la web): descartada. Cada arreglo habría que hacerlo dos veces y las dos copias terminarían comportándose distinto en stock, caja o permisos.
- **La API en route handlers de Next**, con la web siguiendo en server actions (propuesta de [`separacion-api.md`](../planning/separacion-api.md), #29): descartada. Ahorraba un servicio, pero dejaba la lógica amarrada a Next y la API atada al despliegue de la web, y el paso a Express quedaba aplazado.

## Consecuencias

- Antes del primer endpoint hay que unificar los lockfiles y sacar al núcleo el acceso a datos, la autenticación y la identidad del usuario (actor). El actor deja de leer `next/headers` y recibe las cabeceras como parámetro.
- Cada módulo que pasa al núcleo cambia también las server actions que lo usan, así que se prueba en las dos entradas.
- Durante la transición se operan dos servicios (web y API) sobre la misma base de datos, con más memoria y más conexiones en el mismo servidor.
- Borrar las actions fue el último paso de la migración. Desde entonces la web depende de que la API esté arriba (su readiness la consulta) y se despliega después de ella.
- Con una sola entrada, una regla de negocio se escribe una vez y se prueba en la API.
