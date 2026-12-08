# @pos/server

Node.js 24 LTS + Express 5 + TypeScript API for the POS system, built on Clean Architecture + SOLID.

See `../docs/planning/migracion-3-proyectos.md` for the migration plan and `../.opencode/skills/node-clean-architecture/` + `node-best-practices/` for the enforced conventions.

## Commands

```bash
pnpm dev          # tsx watch — hot reload
pnpm build        # tsc → dist/
pnpm start        # node dist/server.js
pnpm lint         # ESLint (flat config, strict TS)
pnpm typecheck    # tsc --noEmit
pnpm test         # vitest run, without a database
pnpm test:db      # supertest against a real PostgreSQL (*.db.test.ts)
pnpm test:watch   # vitest watch
```

The server imports `@pos/core` from its `dist/`: after editing the core, run
`pnpm --filter @pos/core build`.

`test:db` needs a migrated throwaway database on localhost with the roles of
`scripts/db/rls-roles.sql`: `NODE_ENV=test`, `DATABASE_URL` with `pos_app` (RLS
applies, as in production), `DIRECT_URL` with the superuser (fixtures) and
`BETTER_AUTH_SECRET`. CI runs it after the seed.

## HTTP

| Route | What |
|-------|------|
| `/api/auth/*` | Better Auth (sign-in, sign-out, session), with the Expo plugin. Mounted before the JSON parser. Keeps Better Auth's own error format. |
| `GET /api/v1/me` | `{ user, organization, role, store }` of the session. |
| `GET /api/v1/health`, `/ready` | Liveness and readiness. |

- **Credential:** the session cookie the API itself issued (`pos-api.session_token`),
  which `@better-auth/expo` stores and sends. The web's cookie has another name and
  is rejected. Sessions live in the same table: deleting one from the web closes it
  here too. The app must call `expoClient({ cookiePrefix: 'pos-api', scheme: 'possystemapp' })`.
- **Errors:** RFC 9457 (`application/problem+json`) with `type`, `title`, `status`,
  `detail` and, on 422, `errors: [{ field, message }]`. Validate input with
  `validate(schema, input)` (`shared/infra/http/validate.ts`).

## Layout (HTTP layer only: rules live in `@pos/core`)

```
src/
├── app.ts                       # Express instance (importable by supertest, no port binding)
├── server.ts                    # boots on PORT, graceful shutdown
├── config/env.ts                # Zod-validated env (fail-fast at boot)
├── shared/
│   ├── domain/errors.ts         # DomainError hierarchy → mapped by errorHandler
│   ├── infra/db/pg.ts           # lazy pg pool for readiness (`SELECT 1`)
│   └── infra/http/              # errorHandler, problem (RFC 9457), validate (Zod)
├── auth/auth.ts                 # Better Auth of the API (createAuth + expo)
├── me/me.route.ts               # GET /api/v1/me
├── health/health.route.ts       # /api/v1/health (liveness), /api/v1/ready (SELECT 1)
├── test/fixtures.ts             # tenants for the *.db.test.ts suite
└── app.test.ts                  # supertest wiring tests
```

## Migrations and containers

The server owns `prisma/schema.prisma` + `prisma/migrations/`, but **does not apply
migrations at startup**. The container image has a `migrate` target that runs
`prisma migrate deploy` as a one-shot service (see `../docker-compose.yml` and
`../docs/deployment/docker-produccion.md`). The runtime image ships no devDependencies
and runs as the non-root `node` user.
