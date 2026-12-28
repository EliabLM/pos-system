# Aislamiento por organización en la base de datos

> **Alcance:** #26 (CC-POS-18). Cómo PostgreSQL impide que una organización lea o
> escriba datos de otra, y cómo se verifica y se revierte en producción.
>
> **Fecha:** 2026-12-07 · **Actualizado:** 2026-12-08 (#253) · **Estado:** activo
> en producción.

## Estado en producción

RLS rige en producción **desde el 7-dic-2026**. La web (`pos-client`) y la API
(`pos-server`) conectan como `pos_app`, sin `SUPERUSER` ni `BYPASSRLS`.

Ops lo verificó el 8-dic-2026 (#245): con la organización de pruebas no se ve
ninguna fila de otra en las 22 tablas con `organization_id` que había entonces.
Desde #305 son 23, con `idempotency_keys`; desde #326, 26, con `pending_sales`, `pending_sale_items` y `pending_sale_payments`.

## Cómo funciona

| Pieza | Qué hace |
|-------|----------|
| Rol `pos_app` | Con él conectan `client` y `server`. Sin DDL, no es dueño, sin `BYPASSRLS`: las políticas `tenant_isolation` le aplican. |
| Rol `pos_migrator` | Dueño del schema. Solo lo usa `migrate` (y el seed de bases descartables). Como dueño, salta RLS. |
| `getActor()` | Guarda la organización de la petición (`packages/core/src/application/tenant-context.ts`). |
| `prisma` (`packages/core/src/adapters/prisma/db.ts`) | Ejecuta cada operación en una transacción con `SET LOCAL app.tenant_id`. En las transacciones interactivas lo fija una vez, al empezar. Sin organización no ve filas. |
| `systemDb` | Ve todas las organizaciones (`app.is_superadmin`). Solo para login, actor, enlace de invitación, onboarding y comprobaciones sobre la identidad global del usuario. La lista de archivos permitidos está en `test/system-db-guard.test.mjs`. |
| FK compuestas | `(organization_id, x_id)` en ventas, ítems, pagos, compras, movimientos de stock y gastos. Aplican a todos los roles, también al dueño. |

`users`, `sessions`, `accounts`, `verifications`, `legacy_id_map` y `email_quotas` (el contador de correos al día, #817, sin datos de ninguna organización) no tienen RLS:
son identidad global o infraestructura. Una tabla nueva con datos de una
organización necesita su política `tenant_isolation`; `scripts/db/rls-ci.sql`
falla en CI si falta.

`stock_movements.store_id` queda sin FK (tampoco la tenía): hay historial que
puede apuntar a tiendas borradas.

RLS protege ante una consulta sin filtro o un id ajeno. No protege ante SQL
inyectado, que podría fijar las mismas variables de sesión.

## Cómo verificarlo (lo ejecuta Ops)

1. En Coolify, el usuario de `DATABASE_URL` y `DIRECT_URL` de `pos-server` es
   `pos_app` (`pos-client` ya no tiene variables de la base desde #680).
2. El rol no puede saltarse las políticas. Las dos columnas deben dar `f`:

   ```sql
   SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'pos_app';
   ```

3. Con la organización de pruebas no se ven filas ajenas. Guardar esta consulta
   de solo lectura como `verificar-rls.sql`:

   ```sql
   \set ON_ERROR_STOP on
   BEGIN READ ONLY;
   SET LOCAL ROLE :"rol";
   SELECT set_config('app.tenant_id', :'org', true);

   SELECT t.relname AS tabla,
          (xpath('/row/propias/text()', t.x))[1]::text::bigint AS propias,
          (xpath('/row/ajenas/text()', t.x))[1]::text::bigint AS ajenas
   FROM (
     SELECT c.relname, query_to_xml(format(
              'SELECT count(*) FILTER (WHERE organization_id = %1$L) AS propias,
                      count(*) FILTER (WHERE organization_id IS DISTINCT FROM %1$L) AS ajenas
                 FROM public.%2$I', :'org', c.relname), false, true, '') AS x
     FROM pg_class c
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
   ) AS t
   ORDER BY t.relname;
   ROLLBACK;
   ```

   Correrla con superusuario como `pos_app`:

   ```bash
   psql "<url de superusuario>" -X -v rol=pos_app -v org='<id de la organización de pruebas>' \
     -f verificar-rls.sql
   ```

   **Esperado:** 23 tablas, `ajenas = 0` en todas y `propias > 0` en las que el
   negocio de pruebas tiene datos. El número de tablas sube cuando se agrega una
   con `organization_id`.

   Para saber que el cero significa algo, repetirla con `-v rol=<superusuario>`:
   ahí `ajenas` debe ser mayor que 0 en las tablas donde otras organizaciones
   tienen datos.

## Vuelta atrás

Si tras un cambio aparecen listas vacías o errores de "row-level security":

1. Tener un respaldo reciente de la base, hecho con superusuario
   (`pg_dump -Fc`). Si no lo hay, hacerlo antes de seguir.
2. Con superusuario:

   ```sql
   ALTER ROLE pos_app BYPASSRLS;
   ```

3. Reiniciar `server` y `client`.

No cambian las URL de conexión ni los datos. Mientras dure, la base deja de
separar las organizaciones: quedan los filtros de la aplicación y las FK
compuestas. Corregida la causa, volver con `ALTER ROLE pos_app NOBYPASSRLS`,
reiniciar `server` y `client`, y repetir la verificación.

- `rls-roles.sql` vuelve a poner `NOBYPASSRLS`: si se corre durante la vuelta
  atrás, RLS queda activo otra vez.
- `BYPASSRLS` no arregla un "permission denied". Eso son permisos que faltan:
  se corrige corriendo `rls-roles.sql` con las contraseñas actuales.
- La migración `20261207010000_tenant_composite_fks` no se revierte. Es aditiva.

## Activarlo en una base nueva

Producción ya está activa. Estos pasos son para reconstruirla o montar otra.

1. **Preflight (solo lectura)**, si la base ya tiene datos:

   ```bash
   psql "<url actual>" -X -f pos-system-server/scripts/db/tenant-preflight.sql
   ```

   Todos los conteos deben ser `0`. Si alguno no lo es, **parar** y llevar el
   caso al usuario: hay filas que apuntan a otra organización.

   Con la migración `20261228140000` ya aplicada, `tenant-preflight-saldo-inicial.sql`
   revisa igual los abonos de un saldo inicial (#930), que el script anterior no
   ve porque une por la venta.
2. Respaldo manual de la base (`pg_dump -Fc`).
3. Ejecutar la imagen `migrate:<sha>`. Si una migración falla, PostgreSQL la
   revierte entera; corregida la causa,
   `prisma migrate resolve --rolled-back <migración>` (con la imagen `migrate` y
   su `DATABASE_URL`) y repetir.
4. Generar dos contraseñas nuevas y guardarlas en Coolify (nunca en el repo).
   Usar solo letras y números para no tener que codificarlas en la URL.
5. Con **superusuario** y en un momento sin ventas (cambia el dueño de las
   tablas):

   ```bash
   export POS_APP_PASSWORD='…' POS_MIGRATOR_PASSWORD='…'
   psql "<url de superusuario>" -X -f pos-system-server/scripts/db/rls-roles.sql
   ```

   Es idempotente; repetirlo con otra contraseña la rota.
6. En Coolify:

   | Recurso | `DATABASE_URL` y `DIRECT_URL` |
   |---------|-------------------------------|
   | `pos-migrate` | `pos_migrator` |
   | `pos-client` | `pos_app` |
   | `pos-server` | `pos_app` |

7. Desplegar en el [orden de siempre](./estrategia-despliegue.md#orden-del-despliegue-migrador-api-y-web)
   y comprobar `/api/ready`, login, venta, anulación, compra, un reporte, una
   invitación y el alta de un negocio de prueba.

Los respaldos usan siempre un superusuario: con `pos_app`, `pg_dump` falla por
RLS y `scripts/backup-database.ts` termina con error sin dejar respaldo. Si
`pos-migrate` corre alguna vez con el superusuario, repetir `rls-roles.sql`
después para que las tablas nuevas queden con el dueño y los permisos correctos.

## Probar en local

```bash
# base ya migrada; <owner> es el usuario de POSTGRES_*
POS_APP_PASSWORD=pos_app_local POS_MIGRATOR_PASSWORD=pos_migrator_local \
  psql "<url owner>" -X -f pos-system-server/scripts/db/rls-roles.sql
cd pos-system-server
NODE_ENV=test DATABASE_URL="postgresql://pos_app:pos_app_local@localhost:5432/pos" \
  DIRECT_URL="<url owner>" pnpm test:db
```

El compose local sigue conectando las apps con el usuario de `POSTGRES_*`; CI es
quien corre `test:db` (de la API) y el E2E P0 con `pos_app`.
