# Plan de Migración a 3 Proyectos

> **Fecha:** 2026-08-09 · **Ajustado:** 2026-12-08 · **Estado:** En progreso
>
> Este plan sigue vigente con los ajustes del 8-dic-2026, resumidos abajo. La
> propuesta [`separacion-api.md`](./separacion-api.md) (#29) quedó rechazada. La
> decisión de arquitectura está en el
> [ADR 0002](../adr/0002-nucleo-unico-con-dos-entradas.md).

> Migración del monolito `pos-system-client` (Next.js 15 + Prisma + server actions) hacia **3 proyectos**: `pos-system-server` (Node + Express + TS, Clean Architecture), `pos-system-app` (React Native + Expo), y `pos-system-client` (Next.js, solo UI que consume la API).

## Ajustes del 8-dic-2026

Son el objetivo. Ya están hechos Node 24 y Prisma 7.10 (#239) y el lockfile único (#240).

| Tema | Decisión |
|------|----------|
| Consumidores | La web, la app móvil (Expo) y un agente asistente por MCP |
| Núcleo | `packages/core`: dominio, casos de uso y adaptadores (Prisma con aislamiento y Better Auth). Express y las server actions son dos entradas; las actions se borran al final ([ADR 0002](../adr/0002-nucleo-unico-con-dos-entradas.md)) |
| API | REST en `/api/v1`, en `api.posagil.com` (TLS en Coolify, `trust proxy` = 1 por Traefik). Ver [Contrato API](#contrato-api-define-una-vez-consumen-todos) |
| Autenticación | Better Auth 1.7.30 en el núcleo, montado también en Express, sobre la misma base. App: `@better-auth/expo` con `expo-secure-store`. Agente: `@better-auth/mcp` (OAuth 2.1), con acceso revocable. Web: su cookie mientras use server actions |
| Plataforma | Node 24 LTS y Prisma 7.10. Revierte el Node 26 de #138: Prisma 6 no tiene soporte desde el 19 de noviembre de 2026 y ninguna versión estable soporta Node 26. Prisma 8, cuando sea estable y Better Auth la soporte. #139 se cierra con este cambio |
| Workspace | Un solo lockfile (el client entra al workspace). La app y `design-tokens` se quedan. `pos-server` se sigue desplegando |
| Aislamiento | RLS activo en producción ([`aislamiento-bd.md`](../deployment/aislamiento-bd.md), #245) |
| Diseño de la app | Sigue el estilo actual de la web; no hay rediseño aprobado |
| Orden | 7 specs en serie, que reemplazan las Fases 2 a 5. Ver [Specs](#specs-de-la-api-reemplazan-las-fases-2-a-5) |

Quedan por decidir al preparar su spec: cómo se autentica la web al pasar a la
API (cookie en `.posagil.com` o a través de su servidor), en el spec 7, y dónde
corre el servidor MCP, en el spec 5.

## Decisiones estratégicas

### D1 — Monorepo con pnpm workspaces (recomendado) vs repos separados

**Recomendado: monorepo.** Los 3 proyectos ya conviven en el workspace padre; un solo lockfile, packages compartidos (`design-tokens`, `api-client`, `dto-types`), y refactors cross-project atomicable en un commit.

Tradeoff: un repo más grande y una sola historia git compartida. Alternativa (repos separados) fuerza versionado manual de packages compartidos y CI por repo.

> Acción requerida: si se acepta el monorepo, el **repo padre debe convertirse en repo git** (hoy no lo es; solo `pos-system-client` lo es). Decisión previa a Fase 0.

### D2 — Migración incremental tipo "strangler fig" (recomendado) vs big-bang

**Decidido: incremental.** El client sigue en producción mientras la lógica pasa módulo por módulo a `packages/core`. Las server actions llaman al núcleo y se borran todas juntas al final (spec 7), no una por módulo.

Tradeoff: coexistencia temporal de server actions y API HTTP, con dos servicios que operar. Alternativa (big-bang): reescribir todo en paralelo y lanzar de golpe, con más riesgo, ventana de caída y sin vuelta atrás parcial.

### D3 — Auth: Better Auth

**Decidido:** Better Auth para la web, la app y el agente. Reemplazó el JWT propio en #19 (la decisión original era mantenerlo y cerrar sus vacíos).

El schema de autenticación se aplicó en la Fase 1; ver [`auth/AUTH_TARGET_SCHEMA.md`](../auth/AUTH_TARGET_SCHEMA.md). Descartados: Keycloak (multi-tenant natural es realm por org, no encaja), Clerk (ya migrado fuera, cloud), Auth0 (cloud, choca con self-hosted + offline mobile).

---

## Inventario inicial (foto de agosto de 2026)

| Capa | Cantidad | Ubicación |
|------|----------|-----------|
| Modelos Prisma | 21 | `pos-system-server/prisma/schema.prisma` (movido del client el 2026-08-20 — Fase 1 paso 1) |
| Server actions | 21 (1:1 con modelos) | `pos-system-client/src/actions/<entity>/` |
| Hooks TanStack Query | 23 | `pos-system-client/src/hooks/use*.ts` |
| Rutas dashboard | 17 | `pos-system-client/src/app/dashboard/<entity>/` |
| Auth lib | 8 archivos | `pos-system-client/src/lib/auth/` (jwt, crypto, session, server, validation, authorization, types, index) |
| Reports lib | 3 archivos | `pos-system-client/src/lib/reports/` (calculations, aggregations, comparisons) |
| Export lib | 3 archivos | `pos-system-client/src/lib/export/` (pdf, excel, chart-to-image) |
| RBAC | 1 | `pos-system-client/src/lib/rbac.ts` |
| Store (Zustand) | 2 slices | `pos-system-client/src/store/slices/` (auth, login) |
| Middleware | 1 | `pos-system-client/src/middleware.ts` (verifica `auth-token` cookie con `jose`) |
| Helpers actions | 1 | `pos-system-client/src/actions/utils.ts` (`prisma` singleton, `checkAdminRole`, `checkOrgId`, `unauthorizedResponse`, `ActionResponse<T>`) |

**Convención actual de actions:** toda action retorna `ActionResponse<T> = { status, message, data }`. Auth via headers inyectados por middleware (`x-user-id`, `x-organization-id`, `x-store-id`).

**Equivalencia 1:1 modelo↔action** = la unidad natural de migración. Cada action se convierte en un módulo del server.

---

## Contrato API (define una vez, consumen todos)

- **Base:** `https://api.posagil.com/api/v1`.
- **Contrato:** OpenAPI 3.1 generado desde Zod, con documentación navegable en `/api/v1/docs` (Scalar) y pruebas de contrato en CI.
- **Errores:** RFC 9457 (`application/problem+json`).
- **Listados:** paginación por cursor.
- **Reintentos:** idempotencia en ventas y abonos.
- **Auth:** Better Auth (ver la tabla de ajustes).
- **Tenant:** sale del actor de la sesión, nunca del body. La base lo exige con RLS (rol `pos_app`).
- **Cliente:** `@pos/api-client` se genera del OpenAPI.

---

## Diagrama del estado final

```
pos-system/  (repo git, monorepo pnpm workspaces, un solo lockfile, Node 24 LTS)
├── packages/
│   ├── core/              # dominio, casos de uso y adaptadores (Prisma, Better Auth)
│   ├── dto-types/         # tipos del contrato
│   ├── design-tokens/     # tokens UI compartidos web + app
│   └── api-client/        # cliente HTTP generado del OpenAPI
├── pos-system-server/     # capa HTTP (Express) + schema, migraciones e imagen migrate
│   ├── prisma/schema.prisma
│   └── src/
├── pos-system-client/     # Next.js, solo UI que consume la API
│   └── src/
│       ├── app/dashboard/<entity>/   # páginas (sin actions)
│       ├── hooks/use*.ts             # TanStack Query → api-client
│       └── store/, lib/              # UI-only
└── pos-system-app/        # React Native + Expo
```

---

## Fases

### Fase 0 — Preparación del workspace

1. Convertir el repo padre en repo git (si D1 = monorepo confirmado).
2. `pnpm-workspace.yaml` en la raíz listando `pos-system-*` y `packages/*`.
3. Scaffolding de `pos-system-server/` (Express + TS + ESLint strict + Vitest + Pino + Helmet + express-rate-limit) y `pos-system-app/` (Expo + expo-router + TS strict), vacíos pero buildables.
4. Crear `packages/dto-types/`, `packages/api-client/`, `packages/design-tokens/` (stubs).
5. CI: lint + typecheck + test por proyecto; `pnpm install --frozen-lockfile`.
6. **Definition of done:** `pnpm -r build` verde en los 3 proyectos vacíos + packages.

### Fase 1 — DB foundation (la base sobre la que se construye todo)

1. Mover `prisma/schema.prisma` del client al server. El client deja de ser dueño del schema.
2. Aplicar los **targets de la skill `postgresql-table-design`**:
   - IDs `cuid` → `UUID` v7 (ver Receta cuid→UUIDv7 abajo; mapeo bridge en `legacy_id_map`).
   - `Float` → `Decimal` en `subtotal`/`total`/`amount` (ver Receta Float→Decimal).
   - Identificadores snake_case vía `@map`.
   - Soft-delete uniqueness → índice único parcial `WHERE deleted_at IS NULL` (reemplazar `@@unique([…, deletedAt])`).
   - `updated_at` trigger `BEFORE UPDATE`.
   - **RLS** habilitado en toda tabla tenant-scoped + `FORCE ROW LEVEL SECURITY` + role non-owner para la API. Cross-tenant superadmin vía role/policy aparte.
   - Índices con `organization_id` como leading column; FK indexes explícitos.
3. Aplicar el **schema auth target** (ver [`auth/AUTH_TARGET_SCHEMA.md`](../auth/AUTH_TARGET_SCHEMA.md)):
   - `users`: pierde `organizationId`, `storeId`, `username`, `firstName`, `lastName`, `password`; gana `name`, `image`, `passwordHash` (nullable), email unique parcial.
   - Nueva `memberships` (user↔org + role + defaultStore + status + invitedBy).
   - Mergear `password_resets` + `email_verifications` → `verifications` (ver Receta R6).
   - Nueva `accounts` skeleton (OAuth/passkey/credential, sin datos todavía).
   - `sessions`: añade `refreshTokenHash`, `rotatedFrom`.
   - `audit_logs`: reestructura `actorUserId`, `targetType`, `targetId`, `storeId`, `correlationId`.
   - `organizations`: añade `slug` único global (ver Receta R7 para slug generation).
   - Migración de datos legacy → nuevo shape (ver Receta R6 paso a paso).
4. Migración de datos existentes (ver Recetas R1, R2, R6, R7).
5. Prisma client genera ahora en `pos-system-server/src/generated/prisma`.
6. **Definition of done:** migración aplica limpia sobre un dump de prod; `prisma migrate deploy` verde; tests de RLS prueban que un tenant no ve filas de otro; schema auth target matchea [`auth/AUTH_TARGET_SCHEMA.md`](../auth/AUTH_TARGET_SCHEMA.md).

### Specs de la API (reemplazan las Fases 2 a 5)

Van en serie: cada uno empieza cuando termina el anterior.

| # | Spec | Alcance |
|---|------|---------|
| 1 | Cimientos (#238) | Node 24 y Prisma 7.10, un solo lockfile, `packages/core`, la API en `api.posagil.com` con su contrato y `GET /api/v1/me`, inicio de sesión en la app y RLS en producción. No mueve reglas de venta, caja ni inventario |
| 2 | Lecturas en la app | Consultas que la app necesita para vender |
| 3 | Turnos | Turnos de caja por la API |
| 4 | Ventas y abonos | Con idempotencia |
| 5 | MCP (#331) | El agente asistente: `/mcp` en la API con OAuth, consultas y escrituras en dos pasos ([ADR 0004](../adr/0004-mcp-tercera-entrada-con-confirmacion-en-dos-pasos.md)). Guía: [Conecta Claude a POS Ágil](../features/asistente/conecta-claude.md) |
| 6 | Resto de módulos | Lo que falte por pasar al núcleo y a la API |
| 7 | La web pasa a la API | Se borran las server actions |

**Definition of done de la migración:** la web, la app y el agente usan las reglas de `packages/core`; la web no tiene server actions ni acceso directo a Prisma; `docs/STATUS.md` y los `AGENTS.md` lo reflejan.

---

## Recetas para los riesgos duros

### R1 — cuid → UUIDv7 (data migration con datos existentes)

Los `cuid` actuales son strings, no UUIDs. No se pueden "convertir" — hay que **generar UUIDv7 nuevos** y mantener un mapeo.

1. Crear tabla `legacy_id_map (entity TEXT, legacy_id TEXT, new_uuid UUID)`.
2. Script de migración: por cada fila, generar UUIDv7, actualizar PK + todas las FKs que la referencian (cascada manual), insertar en `legacy_id_map`.
3. Durante un período de transición, la API acepta UUID nuevo; si llega un cuid legacy (client viejo), lookup en `legacy_id_map` y mapear. Al cerrar la migración, eliminar la tolerancia.
4. Hacer sobre un dump de prod en staging primero; medir tiempo (tablas grandes = ventas).

### R2 — Float → Decimal (redondeo al migrar)

Floats binarios guardan valores como `0.1` de forma imprecisa. Al convertir a `NUMERIC(12,2)`, redondear explícitamente: `ROUND(subtotal::numeric, 2)`. Documentar que valores "se veían bien" pero eran `0.10000000001` se redondean — es el comportamiento correcto, no pérdida.

Ejecutar una pasada de auditoría pre-migración: `SELECT id, subtotal, subtotal::numeric(12,2) AS rounded FROM sale_item WHERE subtotal != subtotal::numeric(12,2)` para dimensionar el impacto.

### R3 — RLS: role non-owner es mandatorio

> Lo aplicado (#26) está en [`aislamiento-bd.md`](../deployment/aislamiento-bd.md): sin `FORCE ROW LEVEL SECURITY` ni rol `pos_admin`.

El superuser y el owner de la tabla bypasean RLS por default. Si la API se conecta como owner, **RLS no hace nada** — silenciosamente inactivo.

1. Crear role `pos_app` non-owner con grants mínimos (SELECT/INSERT/UPDATE/DELETE en tablas de negocio).
2. `ALTER TABLE <cada tabla tenant> FORCE ROW LEVEL SECURITY`.
3. La API se conecta con `pos_app`. Migrations las corre un role separado `pos_migrator` (owner) — fuera del runtime.
4. Queries cross-tenant (reports superadmin): role `pos_admin` con política que permite ver todo si `current_setting('app.is_superadmin')::boolean`.
5. Tests de RLS: dos tenants, query sin filtro explícito, afirmar que cada uno ve solo sus filas.

### R4 — Server actions → HTTP (impacto en el cliente)

Se aplica en el spec 7. Las actions retornan `ActionResponse<T> = { status, message, data }`; la API retorna status HTTP y, en los errores, RFC 9457. El `api-client` traduce los 4xx y 5xx a un error que los hooks de TanStack Query ya manejan. Los hooks conservan `queryKey` e invalidaciones y las páginas no cambian.

### R5 — Orden topológico

Sin efecto desde el 8-dic-2026: manda el orden de los specs.

### R6 — Migración de datos auth legacy → schema target

El schema target (ver [`auth/AUTH_TARGET_SCHEMA.md`](../auth/AUTH_TARGET_SCHEMA.md)) cambia el shape de `users`, `sessions`, `audit_logs` y crea `memberships`, `verifications`, `accounts`. La migración de datos existentes se corre como SQL idempotente sobre un dump de prod en staging antes de tocar prod.

Pasos (correr en una sola transacción):

1. **`users` reshape:**
   - `password` → `passwordHash` (rename).
   - `firstName` + `lastName` → `name` = `trim(firstName || ' ' || lastName)`.
   - Drop `username`, `organizationId`, `storeId` (tras crear `memberships` y copiar referencias).
   - `email` → unique parcial `WHERE deleted_at IS NULL` (drop unique viejo `@@unique([email, deletedAt])` zuerst, crear el índice parcial).
2. **`memberships` (nueva):** poblar a partir de `users` legacy:
   ```sql
   INSERT INTO memberships (id, user_id, organization_id, role, default_store_id, status, accepted_at, created_at, updated_at)
   SELECT gen_random_uuid(), u.id, u.organization_id, u.role::text::membershiprole,
          u.store_id, 'ACTIVE', u.created_at, u.created_at, u.created_at
   FROM users u
   WHERE u.organization_id IS NOT NULL AND u.is_deleted = false;
   ```
   Para users con `organizationId IS NULL` (edge): `status = 'INVITED'`, sin org (caso raro, revisar dump).
3. **`verifications` (nueva):** meergear `password_resets` + `email_verifications`:
   ```sql
   INSERT INTO verifications (id, identifier, value_hash, type, expires_at, used, used_at, ip_address, user_agent, created_at)
   SELECT gen_random_uuid(), (SELECT email FROM users WHERE id = user_id), token, 'PASSWORD_RESET',
          expires_at, used, used_at, ip_address, user_agent, created_at
   FROM password_resets;

   INSERT INTO verifications (id, identifier, value_hash, type, expires_at, used, used_at, ip_address, user_agent, created_at)
   SELECT gen_random_uuid(), email, token, 'EMAIL_VERIFY', expires_at, verified, verified_at, ip_address, user_agent, created_at
   FROM email_verifications;
   ```
   Drop `password_resets` y `email_verifications` al final.
4. **`sessions`:** añadir `refresh_token_hash`, `rotated_from` como nullable; rename `token` → `token_hash`. Datos existentes quedan con `refresh_token_hash = NULL` (sesiones legacy sin refresh rotation; se invalidan al expirar).
5. **`audit_logs` reestructure:** rename `userId` → `actor_user_id` (sin datos loss), `entity` → `target_type`, `entity_id` → `target_id` (con cast a uuid si era cuid-string-compatible). Añadir `store_id`, `correlation_id` como nullable. Reordenar índices.
6. **`organizations` añade `slug`:** ver Receta R7.
7. **`accounts`** se crea vacía (skeleton).
8. **Verificación post-migración:**
   - Mismos users, mismo count de memberships¹org.
   - Tokens de reset/verify migrados con `type` correcto.
   - Audit logs reproducen la misma trazabilidad.

### R7 — `Organization.slug` generation

`Organization.slug` es nuevo y único global. Generación durante la migración de datos existentes:

1. **Slugify** `name` por cada organization: lowercase, trim, reemplazar espacios/acentos/specials por `-`, sin trailing/double `-`.
   - Ejemplo: `"Mi Tienda S.A."` → `"mi-tienda-s-a"`.
2. **Garantizar único:** si ya existe, appendar `-2`, `-3`, etc.
3. **Constraint:** `slug TEXT UNIQUE NOT NULL`. Las nuevas organizaciones se crean con slug generado desde el name al insert (trigger o usecase del server).
4. **Edge cases:**
   - `name` vacío o solo specials → fallback `org-{id_prefix}`.
   - Colisión masiva → batch update con窗口 `DISTINCT ON (slug)` después de generar.

### R8 — JWT HS256 → EdDSA (Ed25519) coexistencia

Sin efecto: Better Auth reemplazó el JWT propio (#19).

---

## Cómo actualizar este plan

- Cada fase o spec completado → mover a **Completado** en `docs/STATUS.md` con fecha + tildarlo acá.
- Cada decisión técnica nueva durante la ejecución → agregar a la Receta correspondiente o crear una nueva.
- Si una fase se divide en sub-tareas, detallarlas acá mismo (no crear docs dispersos).

## Estado del plan

- [x] D1 (monorepo) confirmada
- [x] D2 (strangler fig) confirmada
- [x] D3 (auth) confirmada: Better Auth (#19)
- [x] Fase 0
- [x] Fase 1 (RLS en producción desde el 7-dic-2026, #245)
- [x] Spec 1: Cimientos (#238)
- [x] Spec 2: Lecturas en la app (#289)
- [x] Spec 3: Turnos (#304)
- [x] Spec 4: Ventas y abonos (#317; venta sin stock aprobada, #318)
- [ ] Spec 5: MCP (#331). En `main`: conexión y turno (#332), consultas (#333), escrituras (#334) y guía (#337). Faltan: ventas por aprobar (#335), Asistentes conectados (#336) y producción (#338)
- [ ] Spec 6: Resto de módulos
- [ ] Spec 7: La web pasa a la API y se borran las actions
