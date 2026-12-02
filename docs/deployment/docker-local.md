# Docker compose local (pruebas del monorepo)

> **Objetivo:** con `docker compose up` levantar localmente los 3 proyectos + una
> Postgres 17, para validar el stack completo antes de avanzar fases de la
> migración o antes de deployar a testing/producción.
>
> **Fecha:** 2026-08-10 · **Estado:** ✅ Probado end-to-end el 2026-08-11 (stack up + seed + suite E2E smoke 17/17) · ✅ Reverificado el 2026-08-20 tras mover el schema Prisma al server (Fase 1 paso 1): migraciones aplicadas por el contenedor `server` desde volumen limpio + smoke 17/17

## Qué levanta

| Servicio  | Imagen/Build              | Host:Container | Notas |
|-----------|---------------------------|----------------|-------|
| `db`      | `postgres:17-alpine`      | 5432:5432      | volumen `pgdata`, healthcheck `pg_isready` |
| `migrate` | build `pos-system-server` (target `migrate`) | — (one-shot) | `prisma migrate deploy` con el rol migrador; `server` y `client` esperan a que termine |
| `server`  | build `pos-system-server` | 3001:3001      | Express; **dueño del schema (Fase 1)** pero **no aplica migraciones**; healthcheck `GET /api/v1/health`, readiness `GET /api/v1/ready` |
| `client`  | build (contexto = raíz)   | 3000:3000      | Next.js **standalone**; espera migraciones y `server` healthy; healthcheck `GET /api/health`, readiness `GET /api/ready` |
| `app`     | build `pos-system-app`    | 8082:8082      | **profile `app`** — solo arranca con `--profile app` |

> **Por qué la app tiene un profile:** Expo en docker solo sirve el bundle **web**.
> Para probar en dispositivo/emulador se corre `pnpm start` fuera de docker. Por
> default `docker compose up` levanta `db + migrate + server + client`; si querés
> también la app web: `docker compose --profile app up`.

## Archivos involucrados

- `docker-compose.yml` (raíz del repo) — stack base.
- `pos-system-client/Dockerfile` — multi-stage Next.js **standalone** (su propio
  `pnpm-lock.yaml`). **Build context = raíz del repo** (necesita
  `pos-system-server/prisma/` para `prisma generate`); la imagen replica el layout
  del monorepo, corre como usuario `node` y no aplica migraciones.
- `pos-system-server/Dockerfile` — multi-stage Express (`tsc` → `node dist/server.js`),
  usuario `node`, sin devDependencies en el runner. El target `migrate` trae el CLI
  de Prisma y corre `prisma migrate deploy` una vez.
- `pos-system-app/Dockerfile` — single-stage Expo `expo start --web`.
- `.env.example` (raíz) — valores para el compose. `cp .env.example .env` y editar.
- `.dockerignore` (raíz, compartido por los contextos del client y del server) —
  excluye `node_modules`, `.next`, `dist`, logs y el cliente Prisma generado del host.
- Detalle de las imágenes de producción: [`docker-produccion.md`](./docker-produccion.md).

## Cómo correrlo

```bash
# 1. Variables (una sola vez)
cp .env.example .env
#    al menos setea CLIENT_AUTH_SECRET con >= 32 chars (secreto de Better Auth):
#    openssl rand -base64 48
#    La versión de Node de las imágenes sale de .nvmrc (única fuente); Docker no
#    puede leer archivos para el FROM, así que se pasa por entorno:
export NODE_VERSION=$(cat .nvmrc)

# 2. Levantar el stack base (db + migrate + server + client)
docker compose up --build

# 3. (Opcional) con la app web también
docker compose --profile app up --build
```

URLs locales:
- Client: http://localhost:3000 · health `http://localhost:3000/api/health` · readiness `http://localhost:3000/api/ready`
- Server: health `http://localhost:3001/api/v1/health` · readiness `http://localhost:3001/api/v1/ready`
- App web: http://localhost:8082
- Postgres: `localhost:5432` (user/db `pos`/`pos` por defecto del `.env.example`)

## Cómo se conecta cada contenedor (network internals)

- Tanto el `client` como el `server` resuelven la DB por el nombre de servicio `db`
  dentro de la red del compose (`postgresql://pos:pos@db:5432/pos`).
- El `client` no usa pooler externo → `DATABASE_URL == DIRECT_URL` ambas a `db:5432`
  sin `?pgbouncer`. Prisma lo acepta (pooler solo es necesario con PgBouncer real).
- Cuando Fase 2 exponga la API, el `client` llamará a `server` por `http://server:3001`
  (interno) o por `http://localhost:3001` desde tu navegador. El server expone
  `/api/v1/*`.

## Limitaciones conocidas

- **`prisma migrate deploy` corre en el servicio `migrate`, no en la app:** el
  one-shot aplica las migraciones de `pos-system-server/prisma/migrations/` contra
  la `db` local; `server` y `client` esperan a que termine. Si la DB ya estaba en
  un estado distinto (volumen persistente de una corrida anterior con otro schema)
  `prisma migrate deploy` puede fallar con drift. Solución:
  `docker compose down -v` para borrar el volumen y volver a levantar limpio. Para
  migrar a mano: `docker compose run --rm migrate`.
- **App móvil en docker = web only.** Expo/device testing va fuera de docker.
- **El server aún no usa Prisma en runtime:** `/api/v1/ready` comprueba la base con
  un pool `pg` de una conexión (`SELECT 1`, ver `src/shared/infra/db/pg.ts`). Los
  módulos de dominio con Prisma llegan en Fase 2. `JWT_SECRET` sigue opcional en
  `env.ts`; `DATABASE_URL`/`DIRECT_URL` las inyecta el compose para la readiness y
  para el `migrate deploy`.

## Fixes aplicados en la prueba end-to-end (2026-08-11)

1. **Migración de auth faltante.** La migración Clerk→JWT custom se aplicó en su
   momento directo a la DB (estilo `db push`) sin generar archivos de migración,
   así que `prisma migrate deploy` dejaba la DB local en la era Clerk (`users`
   con `clerkId`, sin `password`, y sin `sessions`/`email_verifications`/
   `password_resets`/`audit_logs`). Se generó
   `prisma/migrations/20260811000000_migrate_auth_clerk_to_custom_jwt/` vía
   `prisma migrate diff --from-migrations --to-schema-datamodel` (la vía
   no-interactiva; `migrate dev` requiere TTY).
   - ⚠️ **Al conectar Vercel+Supabase:** la DB de Supabase ya tiene el schema
     nuevo (aplicado por `db push`), y esta migración incluye
     `ADD COLUMN "password" TEXT NOT NULL` sin default — fallaría sobre datos
     existentes. Antes del primer `migrate deploy` contra Supabase, marcarla
     como aplicada: `prisma migrate resolve --applied 20260811000000_migrate_auth_clerk_to_custom_jwt`.
2. **Login form sin asociación label↔input.** Los `id` hardcodeados pisaban el
   `id` que genera `FormControl` (shadcn), y en el password el `FormControl`
   envolvía un `<div>` en vez del `<Input>`. Corregido en
   `src/app/auth/login/login-form.tsx`. El mismo patrón (`<FormControl><div>`)
   sigue pendiente en `register-form.tsx`, `create-organization.tsx` y
   `user-form-sheet.tsx` — corregirlo al escribir los specs P1 de esas suites.

## Verificación post-up

```bash
# Estado de los servicios
docker compose ps

# Logs del client (debería terminar con `Ready in ...`)
docker compose logs client

# Health y readiness del server (ready = 503 si la DB no responde)
curl -s http://localhost:3001/api/v1/health
curl -s http://localhost:3001/api/v1/ready

# Health y readiness del client
curl -s http://localhost:3000/api/health
curl -s http://localhost:3000/api/ready

# Conexión a la DB desde el host
docker compose exec db psql -U pos -d pos -c '\dt'   # deberías ver las tablas del schema
```

## Limpiar el stack

```bash
docker compose down          # apaga servicios
docker compose down -v        # apaga + borra el volumen pgdata (DB reinicia vacía la próxima vez)
```