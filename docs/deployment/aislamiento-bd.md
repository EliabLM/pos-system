# Aislamiento por organización en la base de datos

> **Alcance:** #26 (CC-POS-18). Cómo PostgreSQL impide que una organización lea o
> escriba datos de otra, y cómo se activa y se revierte en producción.
>
> **Fecha:** 2026-12-07 · **Estado:** en el código; en producción solo rige cuando
> las apps conectan como `pos_app` (pasos de abajo).

## Cómo funciona

| Pieza | Qué hace |
|-------|----------|
| Rol `pos_app` | Con él conectan `client` y `server`. Sin DDL, no es dueño, sin `BYPASSRLS`: las políticas `tenant_isolation` le aplican. |
| Rol `pos_migrator` | Dueño del schema. Solo lo usa `migrate` (y el seed de bases descartables). Como dueño, salta RLS. |
| `getActor()` | Guarda la organización de la petición (`packages/core/src/application/tenant-context.ts`). |
| `prisma` (`packages/core/src/adapters/prisma/db.ts`) | Ejecuta cada operación en una transacción con `SET LOCAL app.tenant_id`. En las transacciones interactivas lo fija una vez, al empezar. Sin organización no ve filas. |
| `systemDb` | Ve todas las organizaciones (`app.is_superadmin`). Solo para login, actor, enlace de invitación, onboarding y comprobaciones sobre la identidad global del usuario. La lista de archivos permitidos está en `test/system-db-guard.test.mjs`. |
| FK compuestas | `(organization_id, x_id)` en ventas, ítems, pagos, compras y movimientos de stock. Aplican a todos los roles, también al dueño. |

`users`, `sessions`, `accounts`, `verifications` y `legacy_id_map` no tienen RLS:
son identidad global o infraestructura. Una tabla nueva con datos de una
organización necesita su política `tenant_isolation`; `scripts/db/rls-ci.sql`
falla en CI si falta.

`stock_movements.store_id` queda sin FK (tampoco la tenía): hay historial que
puede apuntar a tiendas borradas.

RLS protege ante una consulta sin filtro o un id ajeno. No protege ante SQL
inyectado, que podría fijar las mismas variables de sesión.

## Despliegue en producción (lo ejecuta ops)

El cambio se activa en dos fases separadas. La primera no cambia ningún rol.

### Fase 1: código y migración, con las conexiones actuales

1. **Preflight (solo lectura).** Con el usuario actual de la base:

   ```bash
   psql "<url actual>" -X -f pos-system-server/scripts/db/tenant-preflight.sql
   ```

   Todos los conteos deben ser `0`. Si alguno no lo es, **parar** y llevar el
   caso al usuario: hay filas que apuntan a otra organización.
2. Respaldo manual de la base (`pg_dump -Fc`).
3. Ejecutar la imagen `migrate:<sha>` (migración `20261207010000_tenant_composite_fks`).
4. Desplegar `server` y `client` con el mismo `<sha>` y comprobar login, una
   venta y un reporte.

Si la migración falla, PostgreSQL la revierte entera. Corregida la causa:
`prisma migrate resolve --rolled-back 20261207010000_tenant_composite_fks` (con
la imagen `migrate` y su `DATABASE_URL`) y repetir.

### Fase 2: cambiar de rol (aquí empieza a regir RLS)

5. Generar dos contraseñas nuevas y guardarlas en Coolify (nunca en el repo).
   Usar solo letras y números para no tener que codificarlas en la URL.
6. Con **superusuario** y en un momento sin ventas (cambia el dueño de las
   tablas):

   ```bash
   export POS_APP_PASSWORD='…' POS_MIGRATOR_PASSWORD='…'
   psql "<url de superusuario>" -X -f pos-system-server/scripts/db/rls-roles.sql
   ```

   Es idempotente; repetirlo con otra contraseña la rota.
7. En Coolify:

   | Recurso | `DATABASE_URL` y `DIRECT_URL` |
   |---------|-------------------------------|
   | `pos-migrate` | `pos_migrator` |
   | `pos-client` | `pos_app` |
   | `pos-server` | `pos_app` |

   Anotar antes las URL actuales: son la vuelta atrás.
8. Reiniciar `server` y `client`. Comprobar `/api/ready`, login, venta,
   anulación, compra, un reporte, una invitación y el alta de un negocio de
   prueba.

No hay variables de entorno nuevas en las apps: cambia el usuario dentro de las
que ya existen. Los respaldos deben seguir usando un superusuario: con
`pos_app`, `pg_dump` falla por RLS y `scripts/backup-database.ts` guardaría las
tablas vacías sin avisar.

## Vuelta atrás

| Situación | Qué hacer |
|-----------|-----------|
| Falla algo tras la fase 2 (listas vacías, errores de permisos o de «row-level security») | Devolver `DATABASE_URL`/`DIRECT_URL` de `client` y `server` a la URL anterior y reiniciar. El superusuario salta RLS. No hace falta tocar la base. |
| Hay que volver a la imagen anterior | **Primero** devolver las URL anteriores y **después** desplegar el `<sha>` anterior. Una imagen anterior a #26 conectada como `pos_app` no ve ninguna fila. |
| La migración | No se revierte. Es aditiva y la imagen anterior funciona con ella (un trigger rellena `organization_id` en ítems y pagos). |

Los roles pueden quedarse creados. Si `pos-migrate` vuelve a correr con el
superusuario, repetir `rls-roles.sql` después para que las tablas nuevas queden
con el dueño y los permisos correctos.

## Probar en local

```bash
# base ya migrada; <owner> es el usuario de POSTGRES_*
POS_APP_PASSWORD=pos_app_local POS_MIGRATOR_PASSWORD=pos_migrator_local \
  psql "<url owner>" -X -f pos-system-server/scripts/db/rls-roles.sql
cd pos-system-client
NODE_ENV=test DATABASE_URL="postgresql://pos_app:pos_app_local@localhost:5432/pos" \
  DIRECT_URL="<url owner>" pnpm test:db
```

El compose local sigue conectando las apps con el usuario de `POSTGRES_*`; CI es
quien corre `test:db` y el E2E P0 con `pos_app`.
